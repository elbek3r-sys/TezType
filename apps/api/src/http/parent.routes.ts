/**
 * Ota-ona paneli (hujjat 7.2): tasdiqlash, bola hisobini yaratish, o‘yin vaqti, natijalar,
 * ommaviy arenaga ruxsat va kunlik limit.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { tx } from '../db/pool.js';
import { getUser, isParentOf, publicUser } from '../domain/repo.js';
import { createUser } from './auth.routes.js';
import { HttpError, parse, requireUser, requireUuid } from './common.js';
import { userStats } from './me.routes.js';

const Consent = z.object({ token: z.string().min(10).max(100) });
const NewChild = z.object({ ageGroup: z.enum(['kids', 'teen']), password: z.string().min(8).max(128), nickname: z.string().max(20).optional() });
const Settings = z.object({
  publicArenaAllowed: z.boolean().optional(),
  dailyLimitMinutes: z.number().int().min(5).max(600).nullable().optional(),
});

export function parentRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/parent/consent', async (req) => {
    const p = await requireUser(ctx, req, ['parent']);
    const b = parse(Consent, req.body);
    const childId = await tx(ctx.db, async (c) => {
      const r = await c.query<{ child_id: string; expires_at: Date; used_at: Date | null }>(
        'SELECT child_id, expires_at, used_at FROM consent_requests WHERE token = $1 FOR UPDATE',
        [b.token],
      );
      const row = r.rows[0];
      if (!row || row.used_at || row.expires_at.getTime() < ctx.clock.now()) throw new HttpError(404, 'invalid_token', 'Havola yaroqsiz yoki muddati oʻtgan.');
      await c.query('UPDATE consent_requests SET used_at = now() WHERE token = $1', [b.token]);
      await c.query(`UPDATE users SET status = 'active' WHERE id = $1 AND status = 'pending_parent'`, [row.child_id]);
      await c.query('INSERT INTO parent_links (parent_id, child_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [p.id, row.child_id]);
      return row.child_id;
    });
    const child = await getUser(ctx.db, childId);
    return { child: publicUser(child!), publicArenaAllowed: child!.public_arena_allowed };
  });

  /** Ota-ona bola hisobini o‘zi yaratadi (darhol tasdiqlangan). Ommaviy arena standart bo‘yicha yopiq. */
  app.post('/parent/children', async (req, reply) => {
    const p = await requireUser(ctx, req, ['parent']);
    const b = parse(NewChild, req.body);
    if (b.ageGroup === 'teen' && !b.nickname) throw new HttpError(400, 'nickname_required', 'Taxallus kiriting.');
    const child = await createUser(ctx, {
      ...(b.nickname ? { nickname: b.nickname } : {}),
      password: b.password,
      ageGroup: b.ageGroup,
      role: 'student',
      status: 'active',
    });
    await ctx.db.query('INSERT INTO parent_links (parent_id, child_id) VALUES ($1,$2)', [p.id, child.id]);
    reply.code(201);
    return { child: publicUser(child) };
  });

  app.get('/parent/children', async (req) => {
    const p = await requireUser(ctx, req, ['parent']);
    const r = await ctx.db.query<{ id: string; nickname: string; age_group: string; public_arena_allowed: boolean; daily_limit_minutes: number | null }>(
      `SELECT u.id, u.nickname, u.age_group, u.public_arena_allowed, u.daily_limit_minutes
         FROM parent_links l JOIN users u ON u.id = l.child_id WHERE l.parent_id = $1 ORDER BY u.created_at`,
      [p.id],
    );
    const day = new Date(ctx.clock.now()).toISOString().slice(0, 10);
    const played = r.rows.length ? await ctx.redis.mget(...r.rows.map((c) => ctx.keys.play(c.id, day))) : [];
    return {
      children: r.rows.map((c, i) => ({
        id: c.id,
        nickname: c.nickname,
        ageGroup: c.age_group,
        publicArenaAllowed: c.public_arena_allowed,
        dailyLimitMinutes: c.daily_limit_minutes,
        playedTodayMinutes: Math.round(Number(played[i] ?? 0) / 60),
      })),
    };
  });

  app.get<{ Params: { id: string } }>('/parent/children/:id', async (req) => {
    const p = await requireUser(ctx, req, ['parent']);
    if (!(await isParentOf(ctx.db, p.id, requireUuid(req.params.id, 'Bola')))) throw new HttpError(404, 'not_found', 'Bola topilmadi.');
    const recent = await ctx.db.query(
      `SELECT m.id, m.arena, m.started_at, m.ended_at, mp.result, mp.net_wpm, mp.accuracy
         FROM match_players mp JOIN matches m ON m.id = mp.match_id
        WHERE mp.user_id = $1 AND m.status = 'ended' ORDER BY m.started_at DESC LIMIT 10`,
      [req.params.id],
    );
    const minutes = await ctx.db.query(
      `SELECT to_char(date_trunc('day', m.started_at), 'YYYY-MM-DD') AS day,
              round(sum(extract(epoch FROM (m.ended_at - m.started_at))) / 60)::int AS minutes
         FROM match_players mp JOIN matches m ON m.id = mp.match_id
        WHERE mp.user_id = $1 AND m.status = 'ended' AND m.started_at > now() - interval '7 days' GROUP BY 1 ORDER BY 1`,
      [req.params.id],
    );
    return { recentMatches: recent.rows, playMinutesByDay: minutes.rows, stats: await userStats(ctx, req.params.id) };
  });

  app.patch<{ Params: { id: string } }>('/parent/children/:id', async (req) => {
    const p = await requireUser(ctx, req, ['parent']);
    if (!(await isParentOf(ctx.db, p.id, requireUuid(req.params.id, 'Bola')))) throw new HttpError(404, 'not_found', 'Bola topilmadi.');
    const b = parse(Settings, req.body);
    const r = await ctx.db.query<{ public_arena_allowed: boolean; daily_limit_minutes: number | null }>(
      `UPDATE users SET public_arena_allowed = COALESCE($2, public_arena_allowed),
              daily_limit_minutes = CASE WHEN $3::boolean THEN $4 ELSE daily_limit_minutes END
        WHERE id = $1 RETURNING public_arena_allowed, daily_limit_minutes`,
      [req.params.id, b.publicArenaAllowed ?? null, b.dailyLimitMinutes !== undefined, b.dailyLimitMinutes ?? null],
    );
    // Ruxsat qaytarib olinsa — bola navbatda bo‘lsa darhol chiqariladi (juftlik paytida ham qayta tekshiriladi).
    if (b.publicArenaAllowed === false && (await ctx.mm.leave(req.params.id))) {
      await ctx.bus.toUser(req.params.id, { type: 'QUEUE_STATUS', status: 'left' });
      ctx.log.info({ evt: 'kids.consent_revoked_dequeued', childId: req.params.id }, 'child removed from public queue');
    }
    return { publicArenaAllowed: r.rows[0]!.public_arena_allowed, dailyLimitMinutes: r.rows[0]!.daily_limit_minutes };
  });
}
