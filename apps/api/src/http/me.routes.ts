/** Profil, personaj, jon so‘zlari, darslar, statistika, reyting jadvali. */
import { randomInt } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { toDisplay } from '@teztype/core';
import { generateBalancedDeck, getDefaultLexicon, validateLifeWords } from '@teztype/dictionary';
import { leagueOf, mbOf } from '@teztype/matchmaking';
import { DEFAULT_ANTICHEAT } from '../anticheat/analyzer.js';
import type { AppContext } from '../context.js';
import { tx } from '../db/pool.js';
import { nicknameProblem } from '../domain/nickname.js';
import { ensureCharacter, getActiveLifeWords, getSkillRecord, publicUser, seasonOf } from '../domain/repo.js';
import { HttpError, parse, requireUser } from './common.js';

const CharacterBody = z.object({
  name: z.string().max(20).optional(),
  appearance: z.record(z.string().max(32), z.union([z.string().max(64), z.number(), z.boolean()])).optional(),
});
const LifeWordsBody = z.object({ words: z.array(z.string().max(40)).length(5) });
const LessonResultBody = z.object({
  wpm: z.number().min(0).max(1000),
  accuracy: z.number().min(0).max(100),
  durationMs: z.number().int().min(1000).max(3_600_000),
});

export function meRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/me', async (req) => {
    const u = await requireUser(ctx, req);
    const ch = await ctx.db.query('SELECT name, appearance, coins, level FROM characters WHERE user_id = $1', [u.id]);
    const rec = await getSkillRecord(ctx.db, u.id, seasonOf(ctx.clock.now()));
    const words = await getActiveLifeWords(ctx.db, u.id);
    return {
      user: publicUser(u),
      character: ch.rows[0] ?? null,
      lifeWords: words.map((w) => w.display),
      publicArenaAllowed: u.age_group !== 'kids' || u.public_arena_allowed,
      flagged: u.flagged,
      restrictedUntil: u.restricted_until,
      rating: { mb: Math.round(mbOf(rec)), league: leagueOf(mbOf(rec), rec.league).name, games: rec.gamesPlayed, ratedGames: rec.ratedGames },
    };
  });

  app.patch('/me/character', async (req) => {
    const u = await requireUser(ctx, req);
    const b = parse(CharacterBody, req.body);
    if (b.name !== undefined) {
      // Bolalarga erkin nom yo‘q — personaj nomi taxallus bilan bir xil qoladi.
      if (u.age_group === 'kids') throw new HttpError(403, 'kids_fixed_name', 'Bolalar uchun personaj nomi avtomatik.');
      const p = nicknameProblem(b.name, u.age_group);
      if (p) throw new HttpError(422, 'bad_name', p);
    }
    await ensureCharacter(ctx.db, u.id, u.nickname);
    const r = await ctx.db.query(
      `UPDATE characters SET name = COALESCE($2, name), appearance = COALESCE($3, appearance) WHERE user_id = $1 RETURNING name, appearance, coins, level`,
      [u.id, b.name ?? null, b.appearance ? JSON.stringify(b.appearance) : null],
    );
    return r.rows[0];
  });

  app.get('/me/life-words', async (req) => {
    const u = await requireUser(ctx, req);
    const words = await getActiveLifeWords(ctx.db, u.id);
    return { words: words.map((w) => ({ position: w.position, word: w.word, display: w.display })) };
  });

  /** Jon so‘zlarini saqlash: `@teztype/dictionary` qoidalari (uzunlik 5–10, jami 30–40, lug‘at, filtr, bolalarga tayyor ro‘yxat). */
  app.put('/me/life-words', async (req, reply) => {
    const u = await requireUser(ctx, req);
    const b = parse(LifeWordsBody, req.body);
    const v = validateLifeWords(b.words, { ageGroup: u.age_group, lexicon: getDefaultLexicon() });
    if (!v.ok) {
      reply.code(422);
      return { error: 'invalid_life_words', message: 'Jon soʻzlari qoidalarga mos emas.', issues: v.issues };
    }
    const charId = await ensureCharacter(ctx.db, u.id, u.nickname);
    await tx(ctx.db, async (c) => {
      await c.query(`UPDATE life_words SET status = 'archived' WHERE character_id = $1 AND status = 'active'`, [charId]);
      for (let i = 0; i < 5; i++) {
        await c.query(`INSERT INTO life_words (character_id, word, display, position) VALUES ($1,$2,$3,$4)`, [charId, v.words[i], toDisplay(v.words[i]!), i + 1]);
      }
    });
    return { words: v.words.map((w, i) => ({ position: i + 1, word: w, display: toDisplay(w) })), total: v.total };
  });

  app.get('/me/life-words/suggest', async (req) => {
    const u = await requireUser(ctx, req);
    const deck = generateBalancedDeck(`suggest:${u.id}:${randomInt(1e9)}`, { ageGroup: u.age_group, lexicon: getDefaultLexicon() });
    return { words: deck.words, display: deck.display, total: deck.total };
  });

  /** Shaxsiy statistika (hujjat 9): kunlik WPM/aniqlik, xato issiqlik xaritasi, eng yaxshi natijalar. */
  app.get('/me/stats', async (req) => {
    const u = await requireUser(ctx, req);
    return userStats(ctx, u.id);
  });

  app.get('/lessons', async (req) => {
    const u = await requireUser(ctx, req);
    const r = await ctx.db.query(
      `SELECT l.id, l.stage, l.title, l.exercise, l.pass_condition, p.stars, p.best_wpm, p.accuracy
         FROM lessons l LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.user_id = $1 ORDER BY l.stage`,
      [u.id],
    );
    return { lessons: r.rows };
  });

  /** Dars natijasi. 250+ WPM — anti-cheat chegarasi, saqlanmaydi. */
  app.post<{ Params: { id: string } }>('/me/lessons/:id/result', async (req) => {
    const u = await requireUser(ctx, req);
    const b = parse(LessonResultBody, req.body);
    if (b.wpm >= DEFAULT_ANTICHEAT.maxHumanWpm) throw new HttpError(422, 'implausible_result', 'Natija tekshiruvdan oʻtmadi.');
    const l = await ctx.db.query<{ pass_condition: { minAccuracy: number; minWpm?: number } }>('SELECT pass_condition FROM lessons WHERE id = $1', [Number(req.params.id)]);
    const pass = l.rows[0]?.pass_condition;
    if (!pass) throw new HttpError(404, 'not_found', 'Dars topilmadi.');
    const minWpm = pass.minWpm ?? 0;
    let stars = 0;
    if (b.accuracy >= pass.minAccuracy && b.wpm >= minWpm) stars = 1;
    if (stars && b.accuracy >= Math.min(99, pass.minAccuracy + 2) && b.wpm >= minWpm * 1.25) stars = 2;
    if (stars && b.accuracy >= 98 && b.wpm >= Math.max(minWpm * 1.5, 10)) stars = 3;
    const r = await ctx.db.query(
      `INSERT INTO lesson_progress (user_id, lesson_id, stars, best_wpm, accuracy) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (user_id, lesson_id) DO UPDATE SET stars = GREATEST(lesson_progress.stars, EXCLUDED.stars),
         best_wpm = GREATEST(lesson_progress.best_wpm, EXCLUDED.best_wpm), accuracy = GREATEST(lesson_progress.accuracy, EXCLUDED.accuracy),
         attempts = lesson_progress.attempts + 1, updated_at = now()
       RETURNING stars, best_wpm, accuracy, attempts`,
      [u.id, Number(req.params.id), stars, b.wpm, b.accuracy],
    );
    return { passed: stars > 0, starsThisRun: stars, progress: r.rows[0] };
  });

  app.get('/me/assignments', async (req) => {
    const u = await requireUser(ctx, req);
    const r = await ctx.db.query(
      `SELECT a.id, a.room_id, r.name AS room_name, a.kind, a.lesson_id, a.title, a.due_at, p.stars
         FROM assignments a JOIN room_members m ON m.room_id = a.room_id AND m.user_id = $1
         JOIN rooms r ON r.id = a.room_id
         LEFT JOIN lesson_progress p ON p.lesson_id = a.lesson_id AND p.user_id = $1
        ORDER BY a.created_at DESC LIMIT 50`,
      [u.id],
    );
    return { assignments: r.rows };
  });

  /** Mavsumiy jadval: umumiy yoki yosh guruhi bo‘yicha. Belgilangan hisoblar ko‘rsatilmaydi. */
  app.get<{ Querystring: { ageGroup?: string; limit?: string } }>('/leaderboard', async (req) => {
    await requireUser(ctx, req);
    const age = ['kids', 'teen', 'pro'].includes(req.query.ageGroup ?? '') ? req.query.ageGroup : null;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50) || 50));
    const r = await ctx.db.query(
      `SELECT u.nickname, u.age_group, r.mb, r.league, r.rated_games FROM ratings r JOIN users u ON u.id = r.user_id
        WHERE r.season = $1 AND NOT u.flagged AND (u.review_until IS NULL OR u.review_until <= now()) AND r.rated_games > 0 AND ($2::age_group IS NULL OR u.age_group = $2)
        ORDER BY r.mb DESC LIMIT $3`,
      [seasonOf(ctx.clock.now()), age, limit],
    );
    return { season: seasonOf(ctx.clock.now()), rows: r.rows.map((x, i) => ({ rank: i + 1, ...x, mb: Math.round(x.mb) })) };
  });
}

export async function userStats(ctx: AppContext, userId: string) {
  const [daily, keys, best, totals, lessons] = await Promise.all([
    ctx.db.query(
      `SELECT to_char(date_trunc('day', m.started_at), 'YYYY-MM-DD') AS day, round(avg(mp.net_wpm)::numeric, 1) AS net_wpm,
              round(avg(mp.accuracy)::numeric, 1) AS accuracy, count(*)::int AS battles
         FROM match_players mp JOIN matches m ON m.id = mp.match_id
        WHERE mp.user_id = $1 AND m.status = 'ended' AND m.started_at > now() - interval '30 days'
        GROUP BY 1 ORDER BY 1`,
      [userId],
    ),
    ctx.db.query(
      `SELECT key, pressed, errors, round((errors::numeric / NULLIF(pressed, 0)) * 100, 1) AS error_rate
         FROM key_stats WHERE user_id = $1 ORDER BY errors DESC, pressed DESC LIMIT 40`,
      [userId],
    ),
    ctx.db.query(`SELECT max(net_wpm) AS best_net_wpm, max(accuracy) AS best_accuracy FROM match_players WHERE user_id = $1`, [userId]),
    ctx.db.query(
      `SELECT count(*) FILTER (WHERE result = 'win')::int AS wins, count(*) FILTER (WHERE result IN ('loss', 'tech_loss'))::int AS losses,
              count(*) FILTER (WHERE result = 'draw')::int AS draws FROM match_players WHERE user_id = $1 AND result IS NOT NULL`,
      [userId],
    ),
    ctx.db.query(`SELECT lesson_id, stars, best_wpm, accuracy FROM lesson_progress WHERE user_id = $1 ORDER BY lesson_id`, [userId]),
  ]);
  return { daily: daily.rows, keyHeatmap: keys.rows, best: best.rows[0], totals: totals.rows[0], lessons: lessons.rows };
}
