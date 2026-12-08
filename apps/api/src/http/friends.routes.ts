/** Do‘stlar ro‘yxati (friendships). Do‘stga yozish yo‘q — faqat xonaga taklif va jang. */
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { findUserByLogin } from '../domain/repo.js';
import { HttpError, requireUser } from './common.js';

export function friendRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/friends', async (req) => {
    const u = await requireUser(ctx, req);
    const r = await ctx.db.query(
      `SELECT f.friend_id AS user_id, x.nickname, f.status, 'outgoing' AS direction FROM friendships f JOIN users x ON x.id = f.friend_id WHERE f.user_id = $1
       UNION ALL
       SELECT f.user_id, x.nickname, f.status, 'incoming' FROM friendships f JOIN users x ON x.id = f.user_id WHERE f.friend_id = $1 AND f.status = 'pending'`,
      [u.id],
    );
    return { friends: r.rows };
  });

  /** Taxallus bo‘yicha so‘rov. Bolalar faqat sinfdoshlari/xona a’zolariga so‘rov yubora oladi. */
  app.post<{ Params: { nickname: string } }>('/friends/:nickname', async (req, reply) => {
    const u = await requireUser(ctx, req);
    const t = await findUserByLogin(ctx.db, req.params.nickname);
    if (!t || t.id === u.id) throw new HttpError(404, 'not_found', 'Oʻyinchi topilmadi.');
    if (u.age_group === 'kids' || t.age_group === 'kids') {
      const shared = await ctx.db.query(`SELECT 1 FROM room_members a JOIN room_members b ON a.room_id = b.room_id WHERE a.user_id = $1 AND b.user_id = $2 LIMIT 1`, [u.id, t.id]);
      if (!shared.rowCount) throw new HttpError(403, 'kids_friends_rooms_only', 'Bolalar faqat bir xonadagi oʻyinchilar bilan doʻstlashadi.');
    }
    const back = await ctx.db.query(`UPDATE friendships SET status = 'accepted' WHERE user_id = $1 AND friend_id = $2 AND status = 'pending' RETURNING 1`, [t.id, u.id]);
    if (back.rowCount) {
      await ctx.db.query(`INSERT INTO friendships (user_id, friend_id, status) VALUES ($1,$2,'accepted') ON CONFLICT (user_id, friend_id) DO UPDATE SET status = 'accepted'`, [u.id, t.id]);
      return { status: 'accepted' };
    }
    await ctx.db.query(`INSERT INTO friendships (user_id, friend_id, status) VALUES ($1,$2,'pending') ON CONFLICT DO NOTHING`, [u.id, t.id]);
    reply.code(201);
    return { status: 'pending' };
  });
}
