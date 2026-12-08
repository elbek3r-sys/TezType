/**
 * FX-01 + FX-12 regressiyasi (19/20-bosqich, V20-13): bitta jang yakuni 5 ta PARALLEL `persist()`
 * bilan chaqirilsa ham reyting, key_stats, tangalar va rating_audit faqat bir marta yoziladi.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ManualClock } from '../src/clock.js';
import { connect, registerUser, setLifeWords, startApp, until, type TestApp } from './helpers.js';

describe('jang yakuni idempotent (FX-01, FX-12)', () => {
  let t: TestApp;
  const clock = new ManualClock(Date.UTC(2026, 11, 8, 10));
  beforeAll(async () => { t = await startApp({ clock }); });
  afterAll(async () => { await t.close(); });

  it('5× parallel persist() → hammasi 1×', async () => {
    const results = t.app.ctx.results;
    const orig = results.persist.bind(results);
    let fan: PromiseSettledResult<unknown>[] = [];
    (results as { persist: typeof orig }).persist = async (h) => {
      fan = await Promise.allSettled([1, 2, 3, 4, 5].map(() => orig(h)));
      const ok = fan.find((f) => f.status === 'fulfilled') as PromiseFulfilledResult<Awaited<ReturnType<typeof orig>>> | undefined;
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
    await new Promise((r) => setTimeout(r, 300));
    ca.close();

    expect(fan.map((f) => f.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled', 'fulfilled', 'fulfilled']);
    const db = t.app.ctx.db;
    const ratings = (await db.query<{ rated_games: number }>('SELECT rated_games FROM ratings WHERE user_id = ANY($1)', [[a.id, b.id]])).rows;
    expect(ratings.map((r) => r.rated_games)).toEqual([1, 1]);
    const audit = (await db.query<{ user_id: string }>('SELECT user_id FROM rating_audit WHERE match_id = $1', [fa.matchId])).rows;
    expect(audit.map((r) => r.user_id).sort()).toEqual([a.id, b.id].sort());
    const pressed = (await db.query<{ n: number }>('SELECT coalesce(sum(pressed),0)::int AS n FROM key_stats WHERE user_id = $1', [a.id])).rows[0]!.n;
    expect(pressed).toBeLessThanOrEqual(3);
    const coins = (await db.query<{ coins: number }>('SELECT coins FROM characters WHERE user_id = $1', [a.id])).rows[0]?.coins ?? 0;
    expect(coins).toBeLessThanOrEqual(10);
  }, 60_000);
});
