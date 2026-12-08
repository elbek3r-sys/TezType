/** FX-07 (snapshot versiyasi) va FX-08 (Redis xato tinglovchisi). */
import { EventEmitter } from 'node:events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Redis } from 'ioredis';
import { watchRedisErrors } from '../src/redis/client.js';
import { registerUser, startApp, type TestApp } from './helpers.js';

describe('FX-07: incompatible battle snapshot', () => {
  let t: TestApp;
  beforeAll(async () => { t = await startApp(); });
  afterAll(async () => { await t.close(); });

  it('a snapshot with another version is not adopted: match cancelled (snapshot_incompatible), keys cleaned', async () => {
    const a = await registerUser(t);
    const id = `m_snapv${Date.now().toString(36)}`;
    await t.app.ctx.db.query(
      `INSERT INTO matches (id, arena, age_mode, rated, started_at, params) VALUES ($1, 'friends', 'standard', false, now() - interval '1 minute', '{}')`,
      [id],
    );
    await t.app.ctx.db.query(`INSERT INTO match_players (match_id, slot, player_id, user_id) VALUES ($1, 0, $2, $3)`, [id, a.id, a.id]);
    await t.app.ctx.redis.set(t.app.ctx.keys.userBattle(a.id), id);
    await t.app.ctx.redis.set(t.app.ctx.keys.battle(id), JSON.stringify({ v: 2, spec: { matchId: id } }));
    await t.app.ctx.redis.sadd(t.app.ctx.keys.activeBattles(), id);

    expect(await t.app.ctx.battles.reap()).toBe(0);
    expect(t.app.ctx.battles.getLocal(id)).toBeUndefined();
    const m = await t.app.ctx.db.query('SELECT status, end_reason FROM matches WHERE id = $1', [id]);
    expect(m.rows[0]).toEqual({ status: 'cancelled', end_reason: 'snapshot_incompatible' });
    expect(await t.app.ctx.redis.exists(t.app.ctx.keys.battle(id))).toBe(0);
    expect(await t.app.ctx.redis.sismember(t.app.ctx.keys.activeBattles(), id)).toBe(0);
    expect(await t.app.ctx.redis.exists(t.app.ctx.keys.battleOwner(id))).toBe(0);
    expect(await t.app.ctx.battles.activeMatchOf(a.id)).toBeNull();
  });
});

describe('FX-08: redis error listener', () => {
  it('counts every error, warns once per outage', () => {
    const r = new EventEmitter();
    const seen: boolean[] = [];
    watchRedisErrors(r as unknown as Redis, 'main', (_e, first) => seen.push(first));
    r.emit('error', new Error('ECONNREFUSED'));
    r.emit('error', new Error('ECONNREFUSED'));
    r.emit('ready');
    r.emit('error', new Error('ECONNRESET'));
    expect(seen).toEqual([true, false, true]);
  });
});
