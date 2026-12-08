/** FX-01 regressiya: bir jang yakuni 5 ta PARALLEL persist() bilan (ikki owner / qayta urinish poygasi) faqat bir marta yoziladi. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ManualClock } from '../src/clock.js';
import { connect, registerUser, setLifeWords, startApp, until, type TestApp } from './helpers.js';

describe('FX-01: parallel finalize is idempotent', () => {
  let t: TestApp;
  const clock = new ManualClock(Date.UTC(2026, 11, 8, 10));
  beforeAll(async () => { t = await startApp({ clock }); });
  afterAll(async () => { await t.close(); });
  it('5x persist() at once writes rating, rating_audit, key_stats and coins once', async () => {
    const orig = t.app.ctx.results.persist.bind(t.app.ctx.results);
    let fan: PromiseSettledResult<unknown>[] = [];
    (t.app.ctx.results as any).persist = async (h: any) => {
      fan = await Promise.allSettled([1, 2, 3, 4, 5].map(() => orig(h)));
      const ok = fan.find((f) => f.status === 'fulfilled') as PromiseFulfilledResult<any> | undefined;
      if (!ok) throw (fan[0] as PromiseRejectedResult).reason;
      return ok.value;
    };
    const a = await registerUser(t, 'pro');
    const b = await registerUser(t, 'pro');
    for (const u of [a, b]) await setLifeWords(t, u, 'pro');
    const [ca, cb] = await Promise.all([connect(t, a), connect(t, b)]);
    for (const c of [ca, cb]) c.send({ type: 'QUEUE_JOIN', arena: 'public' });
    await ca.waitFor('QUEUE_STATUS', undefined, 5000, true);
    await cb.waitFor('QUEUE_STATUS', undefined, 5000, true);
    await t.app.ctx.mm.tick();
    const fa = await ca.waitFor('MATCH_FOUND', undefined, 5000, true);
    clock.advance(300);
    await ca.waitFor('BATTLE_START', undefined, 5000, true);
    for (const ch of 'abc') ca.key(fa.matchId, ch);
    ca.flush();
    await new Promise((r) => setTimeout(r, 200));
    cb.drop();
    await until(() => t.app.ctx.battles.getLocal(fa.matchId)?.state?.players.find((p) => p.id === b.id)?.connected === false);
    clock.advance(15_001);
    await ca.waitFor('BATTLE_RESULT', undefined, 8000);
    await new Promise((r) => setTimeout(r, 500));
    const ratings = (await t.app.ctx.db.query('SELECT rated_games, mb FROM ratings WHERE user_id = ANY($1) ORDER BY user_id', [[a.id, b.id]])).rows;
    const keyStats = (await t.app.ctx.db.query('SELECT coalesce(sum(pressed),0)::int AS n FROM key_stats WHERE user_id = $1', [a.id])).rows[0].n;
    const coins = (await t.app.ctx.db.query('SELECT coins FROM characters WHERE user_id = $1', [a.id])).rows[0]?.coins;
    expect(fan.every((f) => f.status === 'fulfilled')).toBe(true);
    expect(ratings.map((r: any) => r.rated_games)).toEqual([1, 1]);
    expect(keyStats).toBe(1);
    expect(coins).toBe(10);
    // FX-12: har o‘yinchiga bitta rating_audit yozuvi.
    const audit = (await t.app.ctx.db.query('SELECT user_id FROM rating_audit WHERE match_id = $1', [fa.matchId])).rows;
    expect(audit.length).toBe(2);
    ca.close();
  }, 60_000);
});
