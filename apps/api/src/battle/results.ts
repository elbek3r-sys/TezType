/**
 * Jang natijasini saqlash (hujjat 8.3 «BATTLE_END — natija, reyting va statistika hisoblanadi»).
 *
 * Bitta tranzaksiyada:
 *  - matches / match_players yakuniy qiymatlari, replay uchun inputs;
 *  - typing_events (barcha core hodisalari);
 *  - key_stats (KEY_CHECK hodisalaridan: qaysi tugma bosildi/xato);
 *  - Ommaviy Arena: `applyRatedMatch` (Glicko-2, MB, sifat tekshiruvi, past sifatli g‘alabada +8 cheklov);
 *    Bot Arena: `applyBotMatch` (reytingsiz, faqat statistika va himoya hisoblagichi);
 *  - anti-cheat: shubhali o‘yinchi → anticheat_flags + users.flagged (umumiy hovuzdan chiqariladi);
 *  - kelishilgan janglar: bir xil juftlik 7 kunda 2+ marta sifatsiz (5:0) → ikkalasi tekshiruvga;
 *  - tangalar va «Birinchi g‘alaba» yutug‘i.
 */
import type { BattleResult, KeyCheckEvent } from '@teztype/core';
import { applyBotMatch, applyRatedMatch, leagueOf, mbOf, type RatedMatchReport } from '@teztype/matchmaking';
import type { RatingChange } from '@teztype/protocol';
import { analyzeKeystrokes, type AntiCheatVerdict } from '../anticheat/analyzer.js';
import type { AppContext } from '../context.js';
import { tx } from '../db/pool.js';
import { getSkillRecord, saveSkillRecord, seasonOf } from '../domain/repo.js';
import type { BattleHost } from './host.js';

export interface PlayerOutcome {
  rating?: RatingChange;
  underReview: boolean;
  verdict: AntiCheatVerdict;
}

export class ResultService {
  constructor(private readonly ctx: AppContext) {}

  async persist(h: BattleHost): Promise<Map<string, PlayerOutcome>> {
    const { ctx } = this;
    const result = h.state!.result!;
    const spec = h.spec;
    const season = seasonOf(ctx.clock.now());
    const out = new Map<string, PlayerOutcome>();

    const verdicts = new Map<string, AntiCheatVerdict>();
    for (const s of h.humans()) {
      const v = analyzeKeystrokes(h.logs[s.playerId]!);
      // Jonli (jang paytidagi) sabablar ham qo‘shiladi: masalan, rad etilgan paste-burst tahlilda ko‘rinmaydi.
      const live = h.live[s.playerId] ?? [];
      const reasons = [...new Set([...v.reasons, ...live])];
      verdicts.set(s.playerId, { ...v, reasons, suspicious: reasons.length > 0, score: Math.max(v.score, live.length ? 0.5 : 0) });
    }
    const suspicious = [...verdicts].filter(([, v]) => v.suspicious).map(([pid]) => pid);

    let duplicate = false;
    await tx(ctx.db, async (c) => {
      // Idempotentlik (19-bosqich, FX-01): jang faqat bir marta yakunlanadi. Qator qulflanadi —
      // ikki owner / qayta urinish bir vaqtda kelsa ham ikkinchisi 'ended' ni ko‘radi va hech narsa yozmaydi.
      const cur = await c.query<{ status: string }>(`SELECT status FROM matches WHERE id = $1 FOR UPDATE`, [spec.matchId]);
      if (cur.rows[0]?.status === 'ended') {
        duplicate = true;
        return;
      }
      // ── reyting ──
      let report: RatedMatchReport | null = null;
      const humans = h.humans();
      if (spec.arena === 'public' && spec.rated && humans.length === 2) {
        const [a, b] = humans as [typeof humans[0], typeof humans[0]];
        const recA = await getSkillRecord(c, a.userId!, season);
        const recB = await getSkillRecord(c, b.userId!, season);
        const r = applyRatedMatch(recA, recB, result, { suspiciousPlayerIds: suspicious });
        report = r.report;
        await saveSkillRecord(c, r.a, season, mbOf(r.a));
        await saveSkillRecord(c, r.b, season, mbOf(r.b));
        // FX-12: audit yozuvi. PK (match_id, user_id) — ikkinchi yakunlash bo‘lsa butun tranzaksiya qaytadi.
        for (const rep of r.report.players) {
          const side = humans.find((s) => s.playerId === rep.playerId)!;
          await c.query(
            `INSERT INTO rating_audit (match_id, user_id, season, mb_before, mb_after, rating_before, rating_after, rd_before, rd_after, capped)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [spec.matchId, side.userId, season, rep.mbBefore, rep.mbAfter, rep.ratingBefore, rep.ratingAfter, rep.rdBefore, rep.rdAfter, rep.capped],
          );
        }
        // Kalibratsiya/reyting o‘zgarishlari — strukturalangan log va metrika (parametrlarni haqiqiy janglar bo‘yicha qayta ko‘rish uchun).
        if (r.report.poor) ctx.metrics.ratingEvents.inc({ kind: 'poor_match' });
        for (const rep of r.report.players) {
          ctx.metrics.ratingDelta.observe({ result: rep.score === 1 ? 'win' : rep.score === 0 ? 'loss' : 'draw' }, rep.mbAfter - rep.mbBefore);
          if (rep.capped) ctx.metrics.ratingEvents.inc({ kind: 'capped' });
          if (rep.protected) ctx.metrics.ratingEvents.inc({ kind: 'protected' });
          if (rep.recalibrationTriggered) ctx.metrics.ratingEvents.inc({ kind: 'recalibration' });
        }
        ctx.log.info(
          {
            evt: 'rating.update',
            matchId: spec.matchId,
            poor: r.report.poor,
            aliveMargin: r.report.aliveMargin,
            players: r.report.players.map((p) => ({
              id: p.playerId, score: p.score, expected: round3(p.expected), mbBefore: round1(p.mbBefore), mbAfter: round1(p.mbAfter),
              rdBefore: round1(p.rdBefore), rdAfter: round1(p.rdAfter), lowQuality: p.lowQualityReasons, capped: p.capped,
              protected: p.protected, recalibration: p.recalibrationTriggered,
            })),
          },
          'rating updated',
        );
        for (const rep of r.report.players) {
          const rec = rep.playerId === r.a.playerId ? r.a : r.b;
          out.set(rep.playerId, {
            rating: {
              mbBefore: round1(rep.mbBefore),
              mbAfter: round1(rep.mbAfter),
              ratingBefore: round1(rep.ratingBefore),
              ratingAfter: round1(rep.ratingAfter),
              league: leagueOf(rep.mbAfter, rec.league).name,
              capped: rep.capped,
            },
            underReview: suspicious.includes(rep.playerId),
            verdict: verdicts.get(rep.playerId)!,
          });
        }
      } else if (spec.arena === 'bot') {
        const human = humans[0]!;
        const bot = h.opponentOf(human.playerId);
        const rec = await getSkillRecord(c, human.userId!, season);
        const sum = result.players.find((p) => p.playerId === human.playerId)!;
        const score = result.winnerId === null ? 0.5 : result.winnerId === human.playerId ? 1 : 0;
        const next = applyBotMatch(rec, bot.botLevel!, { netWpm: sum.netWpm, accuracy: sum.accuracy }, score);
        await saveSkillRecord(c, next, season, mbOf(next));
      }
      for (const s of humans) {
        if (!out.has(s.userId!)) out.set(s.userId!, { underReview: suspicious.includes(s.playerId), verdict: verdicts.get(s.playerId)! });
      }

      // ── matches ──
      const winner = result.winnerId ? spec.sides.find((s) => s.playerId === result.winnerId) : undefined;
      const quality = report
        ? { poor: report.poor, aliveMargin: report.aliveMargin, lowQuality: report.players.map((p) => ({ playerId: p.playerId, reasons: p.lowQualityReasons, capped: p.capped, recalibration: p.recalibrationTriggered })) }
        : { poor: Math.abs(result.players[0].aliveWords - result.players[1].aliveWords) >= 5 };
      await c.query(
        `UPDATE matches SET status = 'ended', ended_at = to_timestamp($2 / 1000.0), winner_id = $3, winner_player = $4,
                end_reason = $5, time_limit_ms = $6, quality = $7, inputs = $8, live_flags = $9 WHERE id = $1`,
        [
          spec.matchId,
          spec.epochWall + result.endedAtMs,
          winner?.userId ?? null,
          result.winnerId,
          result.reason,
          h.state!.rules.timeLimitMs,
          JSON.stringify(quality),
          JSON.stringify(h.inputs),
          Object.keys(h.live).length ? JSON.stringify(h.live) : null,
        ],
      );
      if (quality.poor) ctx.log.warn({ matchId: spec.matchId, quality }, 'poor-quality match');

      // ── match_players ──
      for (let slot = 0; slot < 2; slot++) {
        const side = spec.sides[slot]!;
        const sum = result.players.find((p) => p.playerId === side.playerId)!;
        const rc = side.userId ? out.get(side.userId)?.rating : undefined;
        await c.query(
          `UPDATE match_players SET result = $3, net_wpm = $4, gross_wpm = $5, accuracy = $6, alive_words = $7, keystrokes = $8,
                  rating_change = $9, mb_before = $10, mb_after = $11, ping_ms = $12
            WHERE match_id = $1 AND slot = $2`,
          [
            spec.matchId,
            slot,
            resultFor(result, side.playerId),
            sum.netWpm,
            sum.grossWpm,
            sum.accuracy,
            sum.aliveWords,
            sum.keystrokes,
            rc ? round1(rc.ratingAfter - rc.ratingBefore) : null,
            rc?.mbBefore ?? null,
            rc?.mbAfter ?? null,
            side.userId ? h.medianPing(side.playerId) : null,
          ],
        );
      }

      // ── typing_events ──
      const ev = h.events;
      for (let i = 0; i < ev.length; i += 1000) {
        const part = ev.slice(i, i + 1000);
        await c.query(
          `INSERT INTO typing_events (match_id, seq, player_id, type, t_ms, payload)
           SELECT $1, * FROM unnest($2::int[], $3::text[], $4::text[], $5::int[], $6::jsonb[])
           ON CONFLICT (match_id, seq) DO NOTHING`,
          [
            spec.matchId,
            part.map((e) => e.seq),
            part.map((e) => ('playerId' in e ? e.playerId : 'ownerId' in e ? e.ownerId : null)),
            part.map((e) => e.type),
            part.map((e) => Math.round(e.t)),
            part.map((e) => JSON.stringify(e)),
          ],
        );
      }

      // ── key_stats ──
      for (const s of humans) {
        const agg = new Map<string, { pressed: number; errors: number }>();
        for (const e of ev) {
          if (e.type !== 'KEY_CHECK' || (e as KeyCheckEvent).playerId !== s.playerId) continue;
          const k = (e as KeyCheckEvent).expected;
          const a = agg.get(k) ?? { pressed: 0, errors: 0 };
          a.pressed++;
          if (!(e as KeyCheckEvent).ok) a.errors++;
          agg.set(k, a);
        }
        if (agg.size === 0) continue;
        await c.query(
          `INSERT INTO key_stats (user_id, key, pressed, errors)
           SELECT $1, * FROM unnest($2::text[], $3::bigint[], $4::bigint[])
           ON CONFLICT (user_id, key) DO UPDATE SET pressed = key_stats.pressed + EXCLUDED.pressed, errors = key_stats.errors + EXCLUDED.errors`,
          [s.userId, [...agg.keys()], [...agg.values()].map((a) => a.pressed), [...agg.values()].map((a) => a.errors)],
        );
      }

      // ── anti-cheat ──
      for (const s of humans) {
        const v = verdicts.get(s.playerId)!;
        if (!v.suspicious) continue;
        await c.query(
          `INSERT INTO anticheat_flags (user_id, match_id, reasons, score, features) VALUES ($1,$2,$3,$4,$5)`,
          [s.userId, spec.matchId, v.reasons, v.score, JSON.stringify(v.features)],
        );
        // AC-F4 (bolalar) va AC-F6 (reytingsiz janglar): yumshoq flag — 72 soat faqat Ommaviy arena yopiq,
        // `users.flagged` qo'yilmaydi. Qolgan holatlarda — oldingidek qattiq flag.
        // FX-11: `anticheat_hard_flag` o‘chirilsa (ommaviy noto‘g‘ri flag hodisasi) — hamma uchun faqat yumshoq.
        if (s.ageGroup === 'kids' || !spec.rated || !ctx.flags.get('anticheat_hard_flag')) {
          await c.query(
            `UPDATE users SET review_until = GREATEST(coalesce(review_until, now()), now() + interval '72 hours') WHERE id = $1`,
            [s.userId],
          );
        } else {
          await c.query(`UPDATE users SET flagged = true, flagged_at = now() WHERE id = $1`, [s.userId]);
        }
        for (const reason of v.reasons) ctx.metrics.anticheatFlags.inc({ reason });
        ctx.log.warn({ evt: 'anticheat.flag', userId: s.userId, matchId: spec.matchId, reasons: v.reasons, score: v.score, features: v.features }, 'anti-cheat flag');
      }

      // ── kelishilgan janglar (13.3, 13.4) ──
      if (report?.poor && humans.length === 2) {
        const r = await c.query<{ n: string }>(
          `SELECT count(*) AS n FROM matches m
             JOIN match_players a ON a.match_id = m.id AND a.user_id = $1
             JOIN match_players b ON b.match_id = m.id AND b.user_id = $2
            WHERE m.arena = 'public' AND m.status = 'ended' AND (m.quality->>'poor')::boolean
              AND m.ended_at > now() - interval '7 days'`,
          [humans[0]!.userId, humans[1]!.userId],
        );
        if (Number(r.rows[0]!.n) >= 2) {
          for (const s of humans) {
            await c.query(`INSERT INTO anticheat_flags (user_id, match_id, reasons, score, features) VALUES ($1,$2,$3,$4,$5)`, [
              s.userId,
              spec.matchId,
              ['collusion_suspected'],
              0.3,
              JSON.stringify({ pairPoorMatches7d: Number(r.rows[0]!.n), opponent: h.opponentOf(s.playerId).userId }),
            ]);
            ctx.metrics.anticheatFlags.inc({ reason: 'collusion_suspected' });
          }
        }
      }

      // ── tanga va yutuqlar (kosmetika uchun, pay-to-win yo‘q) ──
      for (const s of humans) {
        const won = result.winnerId === s.playerId;
        await c.query(`UPDATE characters SET coins = coins + $2 WHERE user_id = $1`, [s.userId, won ? 10 : 3]);
        if (won) {
          await c.query(`INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, 'first_win') ON CONFLICT DO NOTHING`, [s.userId]);
        }
      }
    });

    if (duplicate) {
      ctx.log.warn({ evt: 'battle.finalize.duplicate', matchId: spec.matchId }, 'match already finalized; skipped');
      return out;
    }

    // Kunlik o‘yin vaqti (ota-ona limiti uchun).
    const day = new Date(ctx.clock.now()).toISOString().slice(0, 10);
    const sec = Math.ceil(result.durationMs / 1000);
    for (const s of h.humans()) {
      const k = ctx.keys.play(s.userId!, day);
      await ctx.redis.multi().incrby(k, sec).expire(k, 2 * 86400).exec();
    }
    return out;
  }
}

function resultFor(r: BattleResult, playerId: string): 'win' | 'loss' | 'draw' | 'tech_loss' {
  if (r.winnerId === null) return r.reason === 'double_disconnect' ? 'tech_loss' : 'draw';
  if (r.winnerId === playerId) return 'win';
  return r.reason === 'disconnect' ? 'tech_loss' : 'loss';
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}
