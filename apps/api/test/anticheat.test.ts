/**
 * Anti-cheat (hujjat 8.5): paste va ko‘p belgili «tugma» bloklanadi, sintetik kiritish,
 * bir tekis ritm va 250+ WPM aniqlanib hisob umumiy hovuzdan chiqariladi, reyting o‘sishi cheklanadi.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analyzeKeystrokes, emptyLog, isAutoRepeat, peakWindowWpm, type RepeatRun } from '../src/anticheat/analyzer.js';
import { mapKeyTimes } from '../src/battle/timing.js';
import { api, connect, registerUser, setLifeWords, sleep, startApp, until, type TestApp } from './helpers.js';

function rnd(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}
function times(intervals: number[]): number[] {
  const out = [0];
  for (const d of intervals) out.push(out[out.length - 1]! + d);
  return out;
}

describe('analyzer (pure)', () => {
  it('human-like rhythm with word pauses is clean', () => {
    const r = rnd(1);
    const iv: number[] = [];
    for (let i = 0; i < 300; i++) iv.push(i % 7 === 6 ? 350 + r() * 400 : 90 + r() * 140);
    const v = analyzeKeystrokes({ ...emptyLog(), times: times(iv) });
    expect(v.suspicious).toBe(false);
    expect(v.features.cv!).toBeGreaterThan(0.2);
    expect(v.features.peakWpm!).toBeLessThan(150);
  });

  it('metronome rhythm (even with pauses between words) → uniform_rhythm', () => {
    const iv: number[] = [];
    for (let i = 0; i < 200; i++) iv.push(i % 7 === 6 ? 600 : 100 + (i % 2));
    const v = analyzeKeystrokes({ ...emptyLog(), times: times(iv) });
    expect(v.reasons).toContain('uniform_rhythm');
    expect(v.reasons).not.toContain('wpm_250');
  });

  it('sustained 250+ WPM over 10 s → wpm_250', () => {
    const r = rnd(2);
    const iv = Array.from({ length: 300 }, () => 30 + r() * 30); // ≈ 270 WPM
    const v = analyzeKeystrokes({ ...emptyLog(), times: times(iv) });
    expect(v.reasons).toContain('wpm_250');
    expect(peakWindowWpm(times(iv), 10_000)!).toBeGreaterThanOrEqual(250);
  });

  it('injected bursts, multi-char, synthetic events, paste attempts', () => {
    const r = rnd(3);
    const iv = Array.from({ length: 60 }, (_, i) => (i % 2 ? 2 : 200 + r() * 200));
    expect(analyzeKeystrokes({ ...emptyLog(), times: times(iv) }).reasons).toContain('burst_injection');
    expect(analyzeKeystrokes({ ...emptyLog(), multiCharRejected: 1 }).reasons).toEqual(['multi_char_input']);
    expect(analyzeKeystrokes({ ...emptyLog(), untrusted: 2 }).reasons).toEqual(['synthetic_input']);
    expect(analyzeKeystrokes({ ...emptyLog(), pasteAttempts: 1 }).suspicious).toBe(false); // bitta — tasodif
    expect(analyzeKeystrokes({ ...emptyLog(), pasteAttempts: 3 }).reasons).toEqual(['paste_attempts']);
  });

  it('AC-F2: same key ≥5 times at ≤45 ms is auto-repeat; doubled letters and slower repeats are not', () => {
    const run: RepeatRun = { key: '', t: -Infinity, n: 0 };
    const held = [0, 33, 66, 99, 132, 165].map((t) => isAutoRepeat(run, 'a', t));
    expect(held).toEqual([false, false, false, false, true, true]);
    // boshqa tugma ketma-ketlikni uzadi
    expect(isAutoRepeat(run, 'b', 200)).toBe(false);
    const slow: RepeatRun = { key: '', t: -Infinity, n: 0 };
    expect([0, 60, 120, 180, 240, 300].some((t) => isAutoRepeat(slow, 'l', t))).toBe(false);
  });

  it('AC-F3: short log fallback needs ≥5 s span — a 1.4 s held key (33 ms) is not wpm_250', () => {
    const v = analyzeKeystrokes({ ...emptyLog(), times: times(Array(42).fill(33)) });
    expect(v.reasons).not.toContain('wpm_250');
    // 270 WPM skript (≈ 44 ms) 6 s davomida — hamon flag (AC-F5)
    const bot = analyzeKeystrokes({ ...emptyLog(), times: times(Array(136).fill(44)) });
    expect(bot.reasons).toContain('wpm_250');
  });

  it('key-time mapping anchors to server time and limits back-dating to 300 ms', () => {
    // Paket 1000 ms da keldi, mijoz oraliqlari 0/80/160.
    expect(mapKeyTimes({ recvMs: 1000, clientTs: [10, 90, 170], lastMs: 0, stateNowMs: 0 })).toEqual([840, 920, 1000]);
    // Mijoz 5 s oldingi vaqtni ko‘rsatsa — 300 ms dan ortiq orqaga ketmaydi.
    expect(mapKeyTimes({ recvMs: 10_000, clientTs: [0, 5000], lastMs: 0, stateNowMs: 0 })).toEqual([9700, 10_000]);
    // Monotonlik: oldingi qabul qilingandan oldin emas; mijoz soati orqaga ketsa oraliq 0.
    expect(mapKeyTimes({ recvMs: 1000, clientTs: [100, 50, 200], lastMs: 950, stateNowMs: 0 })).toEqual([950, 950, 1000]);
  });
});

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(async () => {
  await t.close();
});

describe('anti-cheat over WebSocket', () => {
  it('blocks paste and multi-char input; scripted uniform 300 WPM typing in an unrated room soft-flags the account (AC-F6) and pulls it from the public pool', async () => {
    const cheat = await registerUser(t);
    const victim = await registerUser(t);
    await setLifeWords(t, cheat);
    const words = await setLifeWords(t, victim);
    const room = await api(t, 'POST', '/rooms', { kind: 'friends', name: 'x' }, cheat.token);
    await api(t, 'POST', '/rooms/join', { code: room.body.code }, victim.token);
    const cc = await connect(t, cheat, 1000);
    const cv = await connect(t, victim);
    const started = cc.waitFor('BATTLE_START');
    const { body } = await api(t, 'POST', `/rooms/${room.body.id}/battles`, { opponentId: victim.id }, cheat.token);
    const matchId: string = body.matchId;
    await started;

    // 1) paste — mijoz ushlagan hodisa: bloklanadi
    cc.send({ type: 'PASTE', matchId, length: 40 });
    expect((await cc.waitFor('INPUT_REJECTED')).reason).toBe('paste');
    // 2) mijozni chetlab, butun so‘zni bitta «tugma» qilib yuborish — rad etiladi, core ga yetmaydi
    cc.send({ type: 'KEYS', matchId, seq: 1, keys: [{ k: words[0]!, t: 1 }] });
    const ack = await cc.waitFor('KEYS_ACK');
    expect(ack).toMatchObject({ accepted: 0, rejected: 1 });
    await cc.waitFor('INPUT_REJECTED', (m) => m.reason === 'multi_char', 2000, true);
    // 3) sintetik hodisalar (isTrusted=false) haqida mijoz xabari
    cc.send({ type: 'KEYS', matchId, seq: 2, keys: [{ k: words[0]![0]!, t: 2 }], untrusted: 1 });
    await cc.waitFor('KEYS_ACK', (m) => m.seq === 2);
    await sleep(300);

    // 4) Skript: har 40 ms da aniq bir tugma (≈ 300 WPM, bir tekis ritm)
    const text = words.flatMap((w) => [w, w, w]).join('').slice(1);
    let seq = 10;
    const t0 = performance.now();
    const done = cc.waitFor('BATTLE_RESULT', undefined, 30_000);
    for (let i = 0; i < text.length; i++) {
      cc.send({ type: 'KEYS', matchId, seq: seq++, keys: [{ k: text[i]!, t: t0 + i * 40 }] });
      await sleep(40);
    }
    const res = await done;
    expect(res.underReview).toBe(true);

    // AC-F6: reytingsiz (Tanishlar) jang — yumshoq flag: review_until ≈ now + 72 soat, users.flagged emas.
    await until(async () => (await t.app.ctx.db.query('SELECT review_until FROM users WHERE id = $1', [cheat.id])).rows[0].review_until !== null);
    const u = (await t.app.ctx.db.query('SELECT flagged, review_until FROM users WHERE id = $1', [cheat.id])).rows[0];
    expect(u.flagged).toBe(false);
    expect(u.review_until.getTime() - Date.now()).toBeGreaterThan(71 * 3600_000);
    const f = await t.app.ctx.db.query('SELECT reasons, features FROM anticheat_flags WHERE user_id = $1', [cheat.id]);
    expect(f.rows[0].reasons).toEqual(expect.arrayContaining(['multi_char_input', 'synthetic_input']));
    expect(f.rows[0].reasons.some((r: string) => r === 'uniform_rhythm' || r === 'wpm_250')).toBe(true);
    expect(f.rows[0].features.keys).toBeGreaterThan(80);
    // Jabrlanuvchi belgilanmagan.
    expect((await t.app.ctx.db.query('SELECT flagged FROM users WHERE id = $1', [victim.id])).rows[0].flagged).toBe(false);

    // Belgilangan hisob umumiy hovuzga kira olmaydi — darhol bot taklifi.
    cc.send({ type: 'QUEUE_JOIN', arena: 'public' });
    const offer = await cc.waitFor('BOT_OFFER');
    expect(offer.reason).toBe('flagged');
    expect(await t.app.ctx.mm.queueSize()).toBe(0);
    // Reyting jadvalida ko‘rinmaydi; moderator rad etsa — tiklanadi.
    await t.app.ctx.db.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [victim.id]);
    const flags = await api(t, 'GET', '/admin/flags', undefined, victim.token);
    expect(flags.body.flags.some((x: { user_id: string }) => x.user_id === cheat.id)).toBe(true);
    const fid = flags.body.flags.find((x: { user_id: string }) => x.user_id === cheat.id).id;
    expect((await api(t, 'POST', `/admin/flags/${fid}`, { status: 'dismissed' }, victim.token)).status).toBe(200);
    expect((await t.app.ctx.db.query('SELECT flagged, review_until FROM users WHERE id = $1', [cheat.id])).rows[0]).toEqual({ flagged: false, review_until: null });

    cc.close();
    cv.close();
  }, 60_000);

  it('server hard cap: more than 30 keys per second are rejected', async () => {
    const a = await registerUser(t);
    const b = await registerUser(t);
    await setLifeWords(t, a);
    const words = await setLifeWords(t, b);
    const room = await api(t, 'POST', '/rooms', { kind: 'friends', name: 'x' }, a.token);
    await api(t, 'POST', '/rooms/join', { code: room.body.code }, b.token);
    const ca = await connect(t, a);
    const cb = await connect(t, b);
    const started = ca.waitFor('BATTLE_START');
    const { body } = await api(t, 'POST', `/rooms/${room.body.id}/battles`, { opponentId: b.id }, a.token);
    await started;
    const text = (words.join('') + words.join('')).slice(0, 32);
    ca.send({ type: 'KEYS', matchId: body.matchId, seq: 1, keys: [...text].map((k, i) => ({ k, t: 1000 + i * 5 })) });
    const ack = await ca.waitFor('KEYS_ACK');
    expect(ack.accepted).toBe(30);
    expect(ack.rejected).toBe(2);
    expect((await ca.waitFor('INPUT_REJECTED', undefined, 2000, true)).reason).toBe('rate_limit');
    ca.close();
    cb.close();
  });

  it('AC-F2: holding a key (OS auto-repeat, 33 ms) is rejected as auto_repeat and never reaches the analysis log', async () => {
    const a = await registerUser(t);
    const b = await registerUser(t);
    const words = await setLifeWords(t, a);
    await setLifeWords(t, b);
    const room = await api(t, 'POST', '/rooms', { kind: 'friends', name: 'x' }, a.token);
    await api(t, 'POST', '/rooms/join', { code: room.body.code }, b.token);
    const ca = await connect(t, a, 1000);
    const cb = await connect(t, b);
    const started = ca.waitFor('BATTLE_START');
    const { body } = await api(t, 'POST', `/rooms/${room.body.id}/battles`, { opponentId: b.id }, a.token);
    await started;
    const k = words[0]![0]!;
    let accepted = 0;
    let rejected = 0;
    for (let p = 0; p < 20; p++) {
      ca.send({ type: 'KEYS', matchId: body.matchId, seq: p + 1, keys: [0, 1, 2].map((j) => ({ k, t: 1000 + (p * 3 + j) * 33 })) });
      const ack = await ca.waitFor('KEYS_ACK', (m) => m.seq === p + 1, 2000, true);
      accepted += ack.accepted;
      rejected += ack.rejected;
      await sleep(99);
    }
    expect(accepted).toBe(4);
    expect(rejected).toBe(56);
    expect((await ca.waitFor('INPUT_REJECTED', (m) => m.reason === 'auto_repeat', 2000, true)).reason).toBe('auto_repeat');
    const host = t.app.ctx.battles.getLocal(body.matchId)!;
    expect(host.logs[a.id]!.times.length).toBe(4);
    expect(host.live[a.id] ?? []).toEqual([]);
    ca.close();
    cb.close();
  });
});
