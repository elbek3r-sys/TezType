/**
 * WebSocket orqali real vaqtli jang (Tanishlar Arenasi): xona kodi → jang → tugmalar →
 * KEY_CHECK / SHADOW_UPDATE / LAYER_CHANGE / WORD_LOST / BATTLE_END ikkala o‘yinchiga → DB.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KeyCheckEvent, LayerChangeEvent, ShadowUpdateEvent } from '@teztype/core';
import { api, connect, eventsOf, humanType, registerUser, setLifeWords, startApp, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(async () => {
  await t.close();
});

describe('real-time friends battle over WebSocket', () => {
  it('server-authoritative battle: keys → events to both players → result in DB', async () => {
    const a = await registerUser(t);
    const b = await registerUser(t);
    await setLifeWords(t, a);
    const bWords = await setLifeWords(t, b);

    const room = await api(t, 'POST', '/rooms', { kind: 'friends', name: 'Sinfdoshlar' }, a.token);
    expect(room.status).toBe(201);
    expect(room.body.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    const join = await api(t, 'POST', '/rooms/join', { code: room.body.code.toLowerCase() }, b.token);
    expect(join.status).toBe(200);

    const ca = await connect(t, a);
    const cb = await connect(t, b);
    const foundA = ca.waitFor('MATCH_FOUND');
    const foundB = cb.waitFor('MATCH_FOUND');
    const startA = ca.waitFor('BATTLE_START');
    const startB = cb.waitFor('BATTLE_START');
    const res = await api(t, 'POST', `/rooms/${room.body.id}/battles`, { opponentId: b.id }, a.token);
    expect(res.status).toBe(201);
    const matchId: string = res.body.matchId;

    const fa = await foundA;
    expect(fa.arena).toBe('friends');
    expect(fa.opponent.nickname).toBe(b.nickname);
    expect((await foundB).opponent.nickname).toBe(a.nickname);

    // Jang boshlanishidan oldingi tugmalar rad etiladi.
    ca.key(matchId, 'x');
    ca.flush();
    expect((await ca.waitFor('INPUT_REJECTED')).reason).toBe('battle_not_started');

    // Ping sanoq paytida o‘lchanadi.
    const ping = await ca.waitFor('PING_RESULT', undefined, 3000, true);
    expect(ping.rttMs).toBeGreaterThanOrEqual(0);
    const sa = await startA;
    await startB;
    expect(sa.view.players.map((p) => p.id)).toEqual([a.id, b.id]);
    // Raqibning ichki urinishi mijozga yuborilmaydi.
    expect(sa.view.players[1].attempt).toBeNull();

    // Xato: noto‘g‘ri harf → KEY_CHECK ok=false (so‘z boshidan).
    ca.key(matchId, bWords[0]![0] === 'z' ? 'q' : 'z');
    ca.flush();
    await ca.waitFor('BATTLE_EVENTS', (m) => m.events.some((e) => e.type === 'KEY_CHECK' && !e.ok));
    await new Promise((r) => setTimeout(r, 300)); // 250 ms xato jazosi

    // A raqibning barcha so‘zlarini 3 qatlamdan yozadi (odamsimon ritm).
    const end = cb.waitFor('BATTLE_RESULT', undefined, 60_000);
    for (const w of bWords) for (let layer = 0; layer < 3; layer++) await humanType(ca, matchId, w);
    const resultB = await end;
    const resultA = await ca.waitFor('BATTLE_RESULT', undefined, 5000, true);

    expect(resultA.result.winnerId).toBe(a.id);
    expect(resultA.result.reason).toBe('all_words_lost');
    expect(resultB.result.winnerId).toBe(a.id);
    expect(resultA.underReview).toBeUndefined();

    // B o‘z ekranida soyani, qatlam tushishini va so‘z yo‘qolishini ko‘rdi.
    const evB = eventsOf(cb, matchId);
    const shadows = evB.filter((e): e is ShadowUpdateEvent => e.type === 'SHADOW_UPDATE' && e.ownerId === b.id);
    expect(shadows.length).toBeGreaterThan(10);
    expect(Math.max(...shadows.map((s) => s.progress))).toBeGreaterThanOrEqual(4);
    const layers = evB.filter((e): e is LayerChangeEvent => e.type === 'LAYER_CHANGE' && e.ownerId === b.id);
    expect(layers).toHaveLength(15);
    expect(evB.filter((e) => e.type === 'WORD_LOST')).toHaveLength(5);
    expect(evB.some((e) => e.type === 'KEY_CHECK' && (e as KeyCheckEvent).playerId === a.id)).toBe(true);
    expect(evB.at(-1)!.type).toBe('BATTLE_END');
    // seq uzluksiz
    const evA = eventsOf(ca, matchId);
    const seqs = evA.map((e) => e.seq);
    expect(new Set(seqs).size).toBe(seqs.length);

    // DB: matches, match_players, typing_events, key_stats
    const db = t.app.ctx.db;
    const m = await db.query('SELECT * FROM matches WHERE id = $1', [matchId]);
    expect(m.rows[0].status).toBe('ended');
    expect(m.rows[0].arena).toBe('friends');
    expect(m.rows[0].winner_id).toBe(a.id);
    expect(m.rows[0].rated).toBe(false);
    const mp = await db.query('SELECT user_id, result, net_wpm, accuracy, ping_ms FROM match_players WHERE match_id = $1 ORDER BY slot', [matchId]);
    expect(mp.rows.map((r) => r.result)).toEqual(['win', 'loss']);
    expect(mp.rows[0].net_wpm).toBeGreaterThan(20);
    expect(mp.rows[0].ping_ms).not.toBeNull();
    const te = await db.query('SELECT count(*)::int AS n, count(*) FILTER (WHERE type = $2)::int AS k FROM typing_events WHERE match_id = $1', [matchId, 'KEY_CHECK']);
    expect(te.rows[0].n).toBe(evA.length);
    expect(te.rows[0].k).toBeGreaterThan(80);
    const ks = await db.query('SELECT sum(pressed)::int AS p, sum(errors)::int AS e FROM key_stats WHERE user_id = $1', [a.id]);
    expect(ks.rows[0].p).toBeGreaterThan(80);
    expect(ks.rows[0].e).toBeGreaterThanOrEqual(1);
    // Odamsimon ritm — anti-cheat belgisi yo‘q.
    const fl = await db.query('SELECT flagged FROM users WHERE id = $1', [a.id]);
    expect(fl.rows[0].flagged).toBe(false);
    // Replay: saqlangan kirishlar bilan core bir xil natija beradi.
    const { replay } = await import('@teztype/core');
    const rp = replay(m.rows[0].params, m.rows[0].inputs);
    expect(rp.state.result?.winnerId).toBe(a.id);

    ca.close();
    cb.close();
  }, 90_000);

  it('rejects inputs for a match the user is not in, and requires HELLO first', async () => {
    const a = await registerUser(t);
    const ca = await connect(t, a);
    ca.send({ type: 'KEYS', matchId: 'm_nope', seq: 1, keys: [{ k: 'a', t: 1 }] });
    expect((await ca.waitFor('INPUT_REJECTED')).reason).toBe('not_in_battle');
    ca.send({ type: 'EMOTE', matchId: 'm_nope', emote: 'salom' });
    ca.send({ type: 'BOT_BATTLE', level: 9 } as never);
    expect((await ca.waitFor('ERROR')).code).toBe('bad_message');
    ca.close();

    const raw = new WebSocket(t.wsUrl);
    await new Promise((r) => (raw.onopen = r));
    const got = new Promise<string>((r) => (raw.onmessage = (e) => r(String(e.data))));
    raw.send(JSON.stringify({ type: 'QUEUE_JOIN', arena: 'public' }));
    expect(JSON.parse(await got).code).toBe('unauthorized');
    raw.close();
  });
});
