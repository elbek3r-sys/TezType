/** FX-11: feature flag’lar env standarti + Redis `cfg:*` (qayta ishga tushirishsiz). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ManualClock } from '../src/clock.js';
import { flagsFromEnv, type FlagName } from '../src/flags.js';
import { api, connect, registerUser, setLifeWords, startApp, type TestApp } from './helpers.js';

describe('flagsFromEnv', () => {
  it('defaults on; registration_kids follows the given default; 0 turns off', () => {
    expect(flagsFromEnv({}, false)).toEqual({ arena_public: true, arena_public_kids: true, rated: true, registration_kids: false, anticheat_hard_flag: true });
    expect(flagsFromEnv({ RATED_ENABLED: '0', REGISTRATION_KIDS_ENABLED: '1' }, false)).toMatchObject({ rated: false, registration_kids: true });
  });
});

describe('FX-11: Redis cfg:* flags', () => {
  let t: TestApp;
  const clock = new ManualClock(Date.UTC(2026, 11, 8, 12));
  const setFlag = async (name: FlagName, v: '0' | '1' | null) => {
    const k = t.app.ctx.keys.cfg(name);
    if (v === null) await t.app.ctx.redis.del(k);
    else await t.app.ctx.redis.set(k, v);
    await t.app.ctx.flags.refresh();
  };
  beforeAll(async () => { t = await startApp({ clock, config: { registrationKidsEnabled: true } }); });
  afterAll(async () => { await t.close(); });

  it('registration_kids: 0 closes kids self-registration, DEL restores the default', async () => {
    const body = { password: 'bolajon123', ageGroup: 'kids', parentEmail: 'ota@example.test' };
    await setFlag('registration_kids', '0');
    expect((await api(t, 'POST', '/auth/register', body)).body.error).toBe('kids_registration_closed');
    await setFlag('registration_kids', null);
    expect((await api(t, 'POST', '/auth/register', body)).status).toBe(201);
  });

  it('arena_public: 0 refuses QUEUE_JOIN with arena_closed', async () => {
    const a = await registerUser(t);
    await setLifeWords(t, a);
    const ca = await connect(t, a);
    await setFlag('arena_public', '0');
    ca.send({ type: 'QUEUE_JOIN', arena: 'public' });
    expect((await ca.waitFor('ERROR', undefined, 3000, true)).code).toBe('arena_closed');
    await setFlag('arena_public', null);
    ca.send({ type: 'QUEUE_JOIN', arena: 'public' });
    await ca.waitFor('QUEUE_STATUS', undefined, 3000, true);
    ca.send({ type: 'QUEUE_LEAVE' });
    ca.close();
  });

  it('rated: 0 makes new public matches unrated', async () => {
    await setFlag('rated', '0');
    const a = await registerUser(t);
    const b = await registerUser(t);
    for (const u of [a, b]) await setLifeWords(t, u);
    const [ca, cb] = await Promise.all([connect(t, a), connect(t, b)]);
    for (const c of [ca, cb]) c.send({ type: 'QUEUE_JOIN', arena: 'public' });
    await ca.waitFor('QUEUE_STATUS', undefined, 5000, true);
    await cb.waitFor('QUEUE_STATUS', undefined, 5000, true);
    await t.app.ctx.mm.tick();
    const found = await ca.waitFor('MATCH_FOUND', undefined, 5000, true);
    const m = await t.app.ctx.db.query('SELECT rated FROM matches WHERE id = $1', [found.matchId]);
    expect(m.rows[0].rated).toBe(false);
    await setFlag('rated', null);
    ca.close();
    cb.close();
  });
});
