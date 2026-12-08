/**
 * Ommaviy Arena (Redis navbati ustida @teztype/matchmaking), yosh hovuzlari, 35 s bot taklifi,
 * bolalar himoyasi (ota-ona ruxsati), Bot Arena (server-side @teztype/bot-ai) va reyting.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ManualClock } from '../src/clock.js';
import { api, connect, nick, registerUser, setLifeWords, sleep, startApp, until, type TestApp, type TestUser } from './helpers.js';

let t: TestApp;
const clock = new ManualClock(Date.UTC(2026, 11, 7, 12));
beforeAll(async () => {
  t = await startApp({ clock });
});
afterAll(async () => {
  await t.close();
});

/** Bot jangini sun’iy soat bilan oxirigacha yurgizadi (bot 1–3 daqiqa yozadi). */
async function runToEnd(matchId: string, stepMs = 100, maxMs = 15 * 60_000): Promise<void> {
  for (let el = 0; el < maxMs; el += stepMs) {
    const h = t.app.ctx.battles.getLocal(matchId);
    if (!h || h.phase === 'ended') return;
    clock.advance(stepMs);
    h.advance(clock.now(), 250);
    h.flush();
    if (el % 5000 === 0) await sleep(0);
  }
  throw new Error('battle did not end');
}

async function kid(parent: TestUser): Promise<TestUser & { password: string }> {
  const r = await api(t, 'POST', '/auth/register', { password: 'bolajon123', ageGroup: 'kids', parentEmail: 'ota@example.test' });
  expect(r.status).toBe(201);
  expect(r.body.status).toBe('pending_parent');
  expect(r.body.token).toBeUndefined();
  const nickname = r.body.user.nickname as string;
  // Ota-ona tasdig‘isiz kira olmaydi.
  expect((await api(t, 'POST', '/auth/login', { login: nickname, password: 'bolajon123' })).body.error).toBe('parent_approval_pending');
  const c = await api(t, 'POST', '/parent/consent', { token: r.body.devConsentToken }, parent.token);
  expect(c.status).toBe(200);
  expect(c.body.publicArenaAllowed).toBe(false);
  const l = await api(t, 'POST', '/auth/login', { login: nickname, password: 'bolajon123' });
  expect(l.status).toBe(200);
  return { id: r.body.user.id, nickname, token: l.body.token, password: 'bolajon123' };
}

describe('public arena matchmaking over Redis', () => {
  it('pairs two adults in public|pro, keeps teens in their own pool, rates the result', async () => {
    const a = await registerUser(t, 'pro');
    const b = await registerUser(t, 'pro');
    const teen = await registerUser(t, 'teen');
    for (const u of [a, b, teen]) await setLifeWords(t, u, u === teen ? 'teen' : 'pro');
    const [ca, cb, ct] = await Promise.all([connect(t, a), connect(t, b), connect(t, teen)]);
    for (const c of [ca, cb, ct]) c.send({ type: 'QUEUE_JOIN', arena: 'public' });
    expect((await ca.waitFor('QUEUE_STATUS', undefined, 5000, true)).poolKey).toBe('public|pro');
    expect((await ct.waitFor('QUEUE_STATUS', undefined, 5000, true)).poolKey).toBe('public|teen');
    await cb.waitFor('QUEUE_STATUS', undefined, 5000, true);
    ca.send({ type: 'QUEUE_JOIN', arena: 'public' });
    expect((await ca.waitFor('ERROR')).code).toBe('already_queued');

    const r = await t.app.ctx.mm.tick();
    expect(r).toEqual({ matches: 1, botOffers: 0 });
    const fa = await ca.waitFor('MATCH_FOUND', undefined, 5000, true);
    expect(fa.arena).toBe('public');
    expect(fa.opponent.playerId).toBe(b.id);
    expect(fa.opponent.league).toBe('Yog‘och'); // yangi o‘yinchi: MB = 1000 − 350
    expect(await t.app.ctx.mm.queueSize()).toBe(1); // o‘smir navbatda qoldi

    // Jang: B uzilib qoladi → texnik g‘alaba (past sifatli g‘alaba: MB o‘sishi ≤ +8).
    clock.advance(300);
    await ca.waitFor('BATTLE_START', undefined, 5000, true);
    cb.drop();
    await until(() => t.app.ctx.battles.getLocal(fa.matchId)?.state?.players.find((p) => p.id === b.id)?.connected === false);
    clock.advance(15_001);
    const res = await ca.waitFor('BATTLE_RESULT', undefined, 5000);
    expect(res.result.winnerId).toBe(a.id);
    expect(res.rating).toBeDefined();
    expect(res.rating!.mbAfter - res.rating!.mbBefore).toBeLessThanOrEqual(8);
    const rt = await t.app.ctx.db.query('SELECT rated_games, league FROM ratings WHERE user_id = $1', [a.id]);
    expect(rt.rows[0].rated_games).toBe(1);
    const q = await t.app.ctx.db.query('SELECT rated, quality FROM matches WHERE id = $1', [fa.matchId]);
    expect(q.rows[0].rated).toBe(true);
    expect(q.rows[0].quality.lowQuality.find((x: { playerId: string }) => x.playerId === a.id).reasons).toContain('technical_win');

    // 35 s kutgan o‘smirga mos darajadagi bot taklif qilinadi.
    clock.advance(36_000);
    expect((await t.app.ctx.mm.tick())!.botOffers).toBe(1);
    const offer = await ct.waitFor('BOT_OFFER');
    expect(offer.reason).toBe('timeout');
    expect(offer.level).toBeGreaterThanOrEqual(1);
    // Taklifni qabul qiladi → Bot Arena, navbatdan chiqadi.
    ct.send({ type: 'BOT_BATTLE', level: offer.level });
    const fb = await ct.waitFor('MATCH_FOUND');
    expect(fb.opponent.isBot).toBe(true);
    expect(await t.app.ctx.mm.queueSize()).toBe(0);
    for (const c of [ca, ct]) c.close();
  }, 60_000);
});

describe('kids safety', () => {
  it('6–12: public arena locked without parent permission, only 1–3 level bots, opens after parent allows it', async () => {
    const parent = await registerUser(t, 'pro', 'parent');
    const k = await kid(parent);
    expect(k.nickname).toMatch(/^[A-Za-z]+\d{2}$/); // generatsiya qilingan taxallus
    const ck = await connect(t, k);

    ck.send({ type: 'QUEUE_JOIN', arena: 'public' });
    expect((await ck.waitFor('ERROR')).code).toBe('kids_public_locked');
    expect(await t.app.ctx.mm.queueSize()).toBe(0);
    ck.send({ type: 'BOT_BATTLE', level: 5 });
    expect((await ck.waitFor('ERROR', (m) => m.code === 'bot_level_not_allowed')).code).toBe('bot_level_not_allowed');

    // Ota-ona paneli: ruxsat va kunlik limit
    const kids = await api(t, 'GET', '/parent/children', undefined, parent.token);
    expect(kids.body.children).toHaveLength(1);
    const p = await api(t, 'PATCH', `/parent/children/${k.id}`, { publicArenaAllowed: true, dailyLimitMinutes: 30 }, parent.token);
    expect(p.body).toEqual({ publicArenaAllowed: true, dailyLimitMinutes: 30 });
    // Boshqa ota-ona bu bolani ko‘ra olmaydi.
    const other = await registerUser(t, 'pro', 'parent');
    expect((await api(t, 'GET', `/parent/children/${k.id}`, undefined, other.token)).status).toBe(404);
    // Bola ota-ona sozlamasini o‘zgartira olmaydi.
    expect((await api(t, 'PATCH', `/parent/children/${k.id}`, { publicArenaAllowed: true }, k.token)).status).toBe(403);

    ck.send({ type: 'QUEUE_JOIN', arena: 'public' });
    expect((await ck.waitFor('QUEUE_STATUS')).poolKey).toBe('public|kids'); // faqat bolalar hovuzi
    ck.send({ type: 'QUEUE_LEAVE' });
    await ck.waitFor('QUEUE_STATUS', (m) => m.status === 'left');

    // Kunlik limit tugasa o‘ynab bo‘lmaydi.
    const day = new Date(clock.now()).toISOString().slice(0, 10);
    await t.app.ctx.redis.set(t.app.ctx.keys.play(k.id, day), 30 * 60);
    ck.send({ type: 'BOT_BATTLE', level: 1 });
    expect((await ck.waitFor('ERROR', (m) => m.code === 'daily_limit_reached')).code).toBe('daily_limit_reached');
    await t.app.ctx.redis.del(t.app.ctx.keys.play(k.id, day));

    // Bolalar jon so‘zlari faqat tayyor ro‘yxatdan.
    const bad = await api(t, 'PUT', '/me/life-words', { words: ['metro', 'planshet', 'qalampir', "o'yinchoq", 'shaftoli'] }, k.token);
    expect(bad.status).toBe(422);
    expect(bad.body.issues.some((i: { code: string }) => i.code === 'NOT_KIDS_APPROVED')).toBe(true);
    // Erkin chat yo‘q: faqat oldindan belgilangan emotsiyalar (protokol sxemasi boshqasini qabul qilmaydi).
    ck.send({ type: 'EMOTE', matchId: 'm_x', emote: 'salom qalaysan' } as never);
    expect((await ck.waitFor('ERROR', (m) => m.code === 'bad_message')).code).toBe('bad_message');
    ck.close();
  });

  it('kids bot battle runs fully on the server (2 layers, no time limit) and updates stats', async () => {
    const parent = await registerUser(t, 'pro', 'parent');
    const k = await kid(parent);
    const ck = await connect(t, k);
    ck.send({ type: 'BOT_BATTLE', level: 3 });
    const found = await ck.waitFor('MATCH_FOUND');
    expect(found.arena).toBe('bot');
    expect(found.opponent).toMatchObject({ isBot: true, botLevel: 3 });
    clock.advance(300);
    const start = await ck.waitFor('BATTLE_START', undefined, 5000, true);
    expect(start.view.ageMode).toBe('kids');
    expect(start.view.endsAtMs).toBeNull();
    expect(start.view.players[0].words[0]!.maxLayers).toBe(2);

    await runToEnd(found.matchId);
    const res = await ck.waitFor('BATTLE_RESULT', undefined, 5000, true);
    expect(res.result.winnerId).toBe('bot_3');
    expect(res.result.reason).toBe('all_words_lost');
    expect(res.rating).toBeUndefined(); // bot jangi reytingsiz
    const rec = await t.app.ctx.db.query('SELECT games_played, rated_games FROM ratings WHERE user_id = $1', [k.id]);
    expect(rec.rows[0]).toEqual({ games_played: 1, rated_games: 0 });
    const ev = await t.app.ctx.db.query(`SELECT count(*)::int AS n FROM typing_events WHERE match_id = $1 AND player_id = 'bot_3' AND type = 'KEY_CHECK'`, [found.matchId]);
    expect(ev.rows[0].n).toBeGreaterThan(40);
    const child = await api(t, 'GET', `/parent/children/${k.id}`, undefined, parent.token);
    expect(child.body.recentMatches).toHaveLength(1);
    ck.close();
  }, 60_000);
});

describe('misc', () => {
  it('nickname filter and teacher/parent roles only for adults', async () => {
    const bad = await api(t, 'POST', '/auth/register', { nickname: 'ahmoq', password: 'parol12345', ageGroup: 'pro' });
    expect(bad.status).toBe(422);
    const teenTeacher = await api(t, 'POST', '/auth/register', { nickname: nick('t'), password: 'parol12345', ageGroup: 'teen', role: 'teacher', email: 'x@example.test' });
    expect(teenTeacher.body.error).toBe('bad_role');
  });
});
