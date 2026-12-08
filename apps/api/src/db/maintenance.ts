/**
 * Fon tozalash (bitta instansda, Redis qulfi bilan):
 *  - `typing_events` — eng katta jadval (har jangda ~1–3 ming qator). `matches.inputs` + `replay()`
 *    jangni aynan tiklaydi, shuning uchun hodisalar N kundan keyin o‘chiriladi. Anti-cheat belgisi
 *    yoki shikoyati ochiq bo‘lgan janglarniki saqlanadi (moderator ko‘rigi uchun).
 *  - Osilib qolgan janglar: `matches.status = 'active'`, 2 soatdan eski va Redis snapshoti yo‘q →
 *    `cancelled` (`end_reason = 'server_recovery'`), foydalanuvchining `user:{id}:battle` kaliti tozalanadi.
 */
import type { AppContext } from '../context.js';

const LOCK_TTL_MS = 10 * 60_000;
const EVERY_MS = 60 * 60_000;
const STALE_ACTIVE_HOURS = 2;

export interface MaintenanceReport {
  typingEventsDeleted: number;
  staleMatchesCancelled: number;
}

export class Maintenance {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly ctx: AppContext) {}

  start(): void {
    this.timer = setInterval(() => void this.runLocked().catch((err) => this.ctx.log.error({ err }, 'maintenance failed')), EVERY_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Qulf olinsa ishlaydi (bir vaqtda bitta instans). */
  async runLocked(): Promise<MaintenanceReport | null> {
    const k = `${this.ctx.keys.prefix}maint:lock`;
    if ((await this.ctx.redis.set(k, this.ctx.cfg.instanceId, 'PX', LOCK_TTL_MS, 'NX')) !== 'OK') return null;
    try {
      return await this.run();
    } finally {
      await this.ctx.redis.del(k);
    }
  }

  async run(): Promise<MaintenanceReport> {
    const { ctx } = this;
    let typingEventsDeleted = 0;
    if (ctx.cfg.typingEventsRetentionDays > 0) {
      const r = await ctx.db.query(
        `DELETE FROM typing_events te USING matches m
          WHERE te.match_id = m.id AND m.status <> 'active'
            AND coalesce(m.ended_at, m.started_at) < now() - make_interval(days => $1)
            AND NOT EXISTS (SELECT 1 FROM anticheat_flags f WHERE f.match_id = m.id AND f.status = 'open')
            AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.match_id = m.id AND r.status = 'open')`,
        [ctx.cfg.typingEventsRetentionDays],
      );
      typingEventsDeleted = r.rowCount ?? 0;
    }
    const stale = await ctx.db.query<{ id: string }>(
      `SELECT id FROM matches WHERE status = 'active' AND started_at < now() - make_interval(hours => $1) LIMIT 500`,
      [STALE_ACTIVE_HOURS],
    );
    let staleMatchesCancelled = 0;
    for (const { id } of stale.rows) {
      if (await ctx.redis.exists(ctx.keys.battle(id))) continue;
      staleMatchesCancelled += await cancelMatch(ctx, id, 'server_recovery');
    }
    if (typingEventsDeleted || staleMatchesCancelled) ctx.log.info({ evt: 'maintenance', typingEventsDeleted, staleMatchesCancelled }, 'maintenance done');
    return { typingEventsDeleted, staleMatchesCancelled };
  }
}

/** Jangni bekor qiladi (natijasiz, reytingsiz) va o‘yinchilarning faol jang kalitini tozalaydi. */
export async function cancelMatch(ctx: AppContext, matchId: string, reason: string): Promise<number> {
  const r = await ctx.db.query(`UPDATE matches SET status = 'cancelled', ended_at = now(), end_reason = $2 WHERE id = $1 AND status = 'active'`, [matchId, reason]);
  const players = await ctx.db.query<{ user_id: string }>(`SELECT user_id FROM match_players WHERE match_id = $1 AND user_id IS NOT NULL`, [matchId]);
  for (const p of players.rows) {
    const k = ctx.keys.userBattle(p.user_id);
    if ((await ctx.redis.get(k)) === matchId) await ctx.redis.del(k);
    await ctx.bus.toUser(p.user_id, { type: 'MATCH_CANCELLED', matchId, reason });
  }
  if (r.rowCount) ctx.metrics.battlesRecovered.inc();
  return r.rowCount ?? 0;
}
