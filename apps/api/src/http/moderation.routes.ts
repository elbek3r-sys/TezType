/**
 * Shikoyatlar, takroriy buzuvchilarni cheklash va moderator (admin) ko‘rigi.
 *  - Shikoyat faqat sababdan iborat (erkin matn yo‘q — bolalar xavfsizligi).
 *  - 7 kunda 3+ turli foydalanuvchidan shikoyat → avtomatik 24 soatlik cheklov (ommaviy arena, emotsiya, xona yaratish yopiladi).
 *  - 30 kunda 3+ tasdiqlangan shikoyat → 7 kunlik cheklov.
 *  - Anti-cheat belgilari: moderator tasdiqlasa 30 kun cheklov; rad etsa hisob umumiy hovuzga qaytadi.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { EMOTES } from '@teztype/protocol';
import type { AppContext } from '../context.js';
import { HttpError, parse, rateLimit, requireUser, requireUuid } from './common.js';

const ReportBody = z.object({
  targetId: z.string().uuid(),
  matchId: z.string().max(64).optional(),
  reason: z.enum(['offensive_nickname', 'offensive_word', 'cheating', 'unsportsmanlike', 'other']),
});
const Review = z.object({ status: z.enum(['upheld', 'dismissed']) });

export const AUTO_RESTRICT = { distinctReporters: 3, windowDays: 7, hours: 24 };
export const UPHELD_RESTRICT = { count: 3, windowDays: 30, days: 7 };

export function moderationRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/emotes', async () => ({ emotes: Object.entries(EMOTES).map(([id, text]) => ({ id, text })) }));

  app.post('/reports', async (req, reply) => {
    const u = await requireUser(ctx, req);
    await rateLimit(ctx, ctx.rules.report, u.id, reply);
    const b = parse(ReportBody, req.body);
    if (b.targetId === u.id) throw new HttpError(400, 'bad_request', 'Oʻzingizga shikoyat qilib boʻlmaydi.');
    // Faqat birga o‘ynagan (jang) yoki bir xonadagi o‘yinchiga shikoyat qilish mumkin.
    const rel = b.matchId
      ? await ctx.db.query(`SELECT 1 FROM match_players a JOIN match_players b ON a.match_id = b.match_id WHERE a.match_id = $1 AND a.user_id = $2 AND b.user_id = $3`, [b.matchId, u.id, b.targetId])
      : await ctx.db.query(`SELECT 1 FROM room_members a JOIN room_members b ON a.room_id = b.room_id WHERE a.user_id = $1 AND b.user_id = $2 LIMIT 1`, [u.id, b.targetId]);
    if (!rel.rowCount) throw new HttpError(403, 'not_related', 'Faqat birga oʻynagan oʻyinchiga shikoyat qilish mumkin.');
    try {
      await ctx.db.query(`INSERT INTO reports (reporter_id, target_id, match_id, reason) VALUES ($1,$2,$3,$4)`, [u.id, b.targetId, b.matchId ?? null, b.reason]);
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'already_reported', 'Bu jang uchun shikoyat yuborilgan.');
      throw e;
    }
    const n = await ctx.db.query<{ n: number }>(
      `SELECT count(DISTINCT reporter_id)::int AS n FROM reports
        WHERE target_id = $1 AND status <> 'dismissed' AND created_at > now() - make_interval(days => $2)`,
      [b.targetId, AUTO_RESTRICT.windowDays],
    );
    let restricted = false;
    if (n.rows[0]!.n >= AUTO_RESTRICT.distinctReporters) {
      await ctx.db.query(
        `UPDATE users SET restricted_until = GREATEST(coalesce(restricted_until, now()), now() + make_interval(hours => $2)) WHERE id = $1`,
        [b.targetId, AUTO_RESTRICT.hours],
      );
      restricted = true;
    }
    reply.code(201);
    return { ok: true, autoRestricted: restricted };
  });

  app.get<{ Querystring: { status?: string } }>('/admin/reports', async (req) => {
    await requireUser(ctx, req, ['admin']);
    const status = ['open', 'upheld', 'dismissed'].includes(req.query.status ?? '') ? req.query.status : 'open';
    const r = await ctx.db.query(
      `SELECT r.*, t.nickname AS target_nickname, rp.nickname AS reporter_nickname FROM reports r
         JOIN users t ON t.id = r.target_id JOIN users rp ON rp.id = r.reporter_id WHERE r.status = $1 ORDER BY r.created_at LIMIT 200`,
      [status],
    );
    return { reports: r.rows };
  });

  app.post<{ Params: { id: string } }>('/admin/reports/:id', async (req) => {
    const admin = await requireUser(ctx, req, ['admin']);
    const b = parse(Review, req.body);
    const r = await ctx.db.query<{ target_id: string }>(
      `UPDATE reports SET status = $2, resolved_by = $3, resolved_at = now() WHERE id = $1 AND status = 'open' RETURNING target_id`,
      [requireUuid(req.params.id, 'Shikoyat'), b.status, admin.id],
    );
    if (!r.rows[0]) throw new HttpError(404, 'not_found', 'Shikoyat topilmadi.');
    const target = r.rows[0].target_id;
    if (b.status === 'upheld') {
      const n = await ctx.db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM reports WHERE target_id = $1 AND status = 'upheld' AND created_at > now() - make_interval(days => $2)`,
        [target, UPHELD_RESTRICT.windowDays],
      );
      if (n.rows[0]!.n >= UPHELD_RESTRICT.count) {
        await ctx.db.query(`UPDATE users SET restricted_until = now() + make_interval(days => $2) WHERE id = $1`, [target, UPHELD_RESTRICT.days]);
      }
    }
    return { ok: true };
  });

  app.get('/admin/flags', async (req) => {
    await requireUser(ctx, req, ['admin']);
    const r = await ctx.db.query(
      `SELECT f.*, u.nickname FROM anticheat_flags f JOIN users u ON u.id = f.user_id WHERE f.status = 'open' ORDER BY f.score DESC, f.created_at LIMIT 200`,
    );
    return { flags: r.rows };
  });

  /** upheld — firibgarlik tasdiqlandi (30 kun cheklov, hovuzdan chiqarilgan holda qoladi); dismissed — hisob tiklanadi. */
  app.post<{ Params: { id: string } }>('/admin/flags/:id', async (req) => {
    const admin = await requireUser(ctx, req, ['admin']);
    const b = parse(Review, req.body);
    const r = await ctx.db.query<{ user_id: string }>(
      `UPDATE anticheat_flags SET status = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1 AND status = 'open' RETURNING user_id`,
      [requireUuid(req.params.id, 'Belgi'), b.status, admin.id],
    );
    if (!r.rows[0]) throw new HttpError(404, 'not_found', 'Belgi topilmadi.');
    const userId = r.rows[0].user_id;
    if (b.status === 'upheld') {
      await ctx.db.query(`UPDATE users SET flagged = true, restricted_until = now() + interval '30 days' WHERE id = $1`, [userId]);
    } else {
      await ctx.db.query(
        `UPDATE users SET flagged = false, flagged_at = NULL, review_until = NULL WHERE id = $1
           AND NOT EXISTS (SELECT 1 FROM anticheat_flags WHERE user_id = $1 AND status IN ('open', 'upheld'))`,
        [userId],
      );
    }
    return { ok: true };
  });
}
