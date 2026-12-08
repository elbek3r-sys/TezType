/**
 * Uzilish va 15 s qayta ulanish (hujjat 3.8, 8.4). Server soati `ManualClock` — 15 s real kutilmaydi.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConnectionChangeEvent } from '@teztype/core';
import { ManualClock } from '../src/clock.js';
import { api, connect, eventsOf, registerUser, setLifeWords, sleep, startApp, until, type TestApp, type TestUser } from './helpers.js';

let t: TestApp;
const clock = new ManualClock();
beforeAll(async () => {
  t = await startApp({ clock });
});
afterAll(async () => {
  await t.close();
});

async function startFriendsBattle(): Promise<{ a: TestUser; b: TestUser; matchId: string; ca: Awaited<ReturnType<typeof connect>>; cb: Awaited<ReturnType<typeof connect>> }> {
  const a = await registerUser(t);
  const b = await registerUser(t);
  await setLifeWords(t, a);
  await setLifeWords(t, b);
  const room = await api(t, 'POST', '/rooms', { kind: 'friends', name: 'x' }, a.token);
  await api(t, 'POST', '/rooms/join', { invite: room.body.invitePath.split('/').pop() }, b.token);
  const ca = await connect(t, a);
  const cb = await connect(t, b);
  const startA = ca.waitFor('BATTLE_START');
  const res = await api(t, 'POST', `/rooms/${room.body.id}/battles`, { opponentId: b.id }, a.token);
  clock.advance(300); // sanoq tugadi
  await startA;
  await cb.waitFor('BATTLE_START', undefined, 5000, true);
  return { a, b, matchId: res.body.matchId, ca, cb };
}

describe('15-second reconnect window', () => {
  it('reconnect within 15 s resumes the battle with a full snapshot', async () => {
    const { a, b, matchId, ca, cb } = await startFriendsBattle();
    clock.advance(1000);
    ca.drop(); // tarmoq uzildi
    const dc = await cb.waitFor('BATTLE_EVENTS', (m) => m.events.some((e) => e.type === 'CONNECTION_CHANGE' && !(e as ConnectionChangeEvent).connected));
    const ev = dc.events.find((e) => e.type === 'CONNECTION_CHANGE') as ConnectionChangeEvent;
    expect(ev.playerId).toBe(a.id);
    expect(ev.deadlineMs).toBe(ev.t + 15_000);

    clock.advance(14_000);
    await sleep(50); // server sikli ishlaydi — jang hali davom etmoqda
    expect(t.app.ctx.battles.getLocal(matchId)?.phase).toBe('active');

    const ca2 = await connect(t, a);
    const snap = await ca2.waitFor('BATTLE_SNAPSHOT', undefined, 5000, true);
    expect(snap.matchId).toBe(matchId);
    expect(snap.opponent.nickname).toBe(b.nickname);
    expect(snap.view.players.find((p) => p.id === a.id)!.connected).toBe(true);
    await cb.waitFor('BATTLE_EVENTS', (m) => m.events.some((e) => e.type === 'CONNECTION_CHANGE' && (e as ConnectionChangeEvent).connected), 5000);

    // 15 s o‘tsa ham jang davom etadi (qayta ulangan).
    clock.advance(16_000);
    await sleep(50);
    expect(t.app.ctx.battles.getLocal(matchId)?.phase).toBe('active');
    ca2.close();
    cb.close();
  });

  it('no reconnect within 15 s → technical loss recorded in DB', async () => {
    const { a, b, matchId, ca, cb } = await startFriendsBattle();
    ca.drop();
    await cb.waitFor('BATTLE_EVENTS', (m) => m.events.some((e) => e.type === 'CONNECTION_CHANGE'));
    clock.advance(15_000);
    await sleep(50);
    expect(t.app.ctx.battles.getLocal(matchId)?.phase).toBe('active'); // aynan 15 000 ms — hali ruxsat
    clock.advance(1);
    const res = await cb.waitFor('BATTLE_RESULT', undefined, 5000);
    expect(res.result.reason).toBe('disconnect');
    expect(res.result.winnerId).toBe(b.id);
    const end = eventsOf(cb, matchId).find((e) => e.type === 'BATTLE_END');
    expect(end).toBeDefined();

    await until(async () => (await t.app.ctx.db.query(`SELECT status FROM matches WHERE id = $1`, [matchId])).rows[0].status === 'ended');
    const mp = await t.app.ctx.db.query('SELECT user_id, result FROM match_players WHERE match_id = $1 ORDER BY slot', [matchId]);
    expect(mp.rows).toEqual([
      { user_id: a.id, result: 'tech_loss' },
      { user_id: b.id, result: 'win' },
    ]);
    // Faol jang kaliti tozalandi — qayta ulangan o‘yinchi yangi jangga kira oladi.
    expect(await t.app.ctx.redis.get(t.app.ctx.keys.userBattle(a.id))).toBeNull();
    const ca2 = await connect(t, a);
    expect(ca2.log[0]).toMatchObject({ type: 'WELCOME', activeMatchId: null });
    ca2.close();
    cb.close();
  });

  it('battle survives an API instance restart (state adopted from Redis snapshot)', async () => {
    const { a, matchId, ca, cb } = await startFriendsBattle();
    const host = t.app.ctx.battles.getLocal(matchId)!;
    const seqBefore = host.state!.seq;
    // Owner «o‘chdi»: jang xotiradan olib tashlanadi, snapshot Redis da qoladi.
    await (t.app.ctx.battles as unknown as { saveSnapshot(h: unknown): Promise<void> }).saveSnapshot(host);
    (t.app.ctx.battles as unknown as { hosts: Map<string, unknown> }).hosts.delete(matchId);
    await t.app.ctx.redis.del(t.app.ctx.keys.battleOwner(matchId));
    const unsub = (t.app.ctx.battles as unknown as { unsub: Map<string, () => Promise<void>> }).unsub;
    await unsub.get(matchId)!();
    unsub.delete(matchId);

    ca.drop();
    const ca2 = await connect(t, a); // HELLO → route → hech kim tinglamaydi → snapshotdan tiklanadi
    const snap = await ca2.waitFor('BATTLE_SNAPSHOT', undefined, 5000, true);
    expect(snap.view.seq).toBeGreaterThanOrEqual(seqBefore);
    expect(t.app.ctx.battles.getLocal(matchId)).toBeDefined();
    ca2.close();
    cb.close();
  });
});
