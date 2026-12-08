/**
 * v1.0 production audit — yopilgan bo‘shliqlar uchun integratsiya testlari (haqiqiy PostgreSQL + Redis):
 *  1. X-Forwarded-For bilan IP rate-limitni chetlab o‘tib bo‘lmaydi (trustProxy standart: o‘chiq).
 *  2. /metrics: Prometheus formati, token bilan himoya.
 *  3. Bolalar: begona kattalar xonasiga kirish bloki; xona nomi moderatsiyasi.
 *  4. Bolalar: ota-ona ruxsatni qaytarsa — navbatdan chiqariladi; juftlik paytida qayta tekshiruv.
 *  5. Anti-cheat: server tomonida paste-burst, jonli izolyatsiya, firibgar raqibi MB yo‘qotmaydi.
 *  6. Tiklanish: egasiz jang reaper tomonidan olinadi va uzilganlar belgilanadi; snapshotsiz jang bekor qilinadi.
 *  7. Tozalash: eski typing_events o‘chiriladi, ochiq anti-cheat belgisi borlari saqlanadi.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TezTypeClient } from '@teztype/protocol';
import { ManualClock } from '../src/clock.js';
import { api, connect, nick, registerUser, setLifeWords, sleep, startApp, until, type TestApp, type TestUser } from './helpers.js';

let t: TestApp;
const clock = new ManualClock(Date.UTC(2026, 11, 7, 12));
beforeAll(async () => {
  t = await startApp({ clock, config: { metricsToken: 'metrics-secret' } });
});
afterAll(async () => {
  await t.close();
});

async function kidOf(parent: TestUser): Promise<TestUser> {
  const r = await api(t, 'POST', '/parent/children', { ageGroup: 'kids', password: 'bolajon123' }, parent.token);
  expect(r.status).toBe(201);
  const l = await api(t, 'POST', '/auth/login', { login: r.body.child.nickname, password: 'bolajon123' });
  return { id: r.body.child.id, nickname: r.body.child.nickname, token: l.body.token };
}

async function friendsBattle(a: TestUser, b: TestUser): Promise<{ matchId: string; ca: TezTypeClient; cb: TezTypeClient }> {
  const room = await api(t, 'POST', '/rooms', { kind: 'friends', name: 'Mashq' }, a.token);
  await api(t, 'POST', '/rooms/join', { code: room.body.code }, b.token);
  const ca = await connect(t, a);
  const cb = await connect(t, b);
  const started = ca.waitFor('BATTLE_START');
  const res = await api(t, 'POST', `/rooms/${room.body.id}/battles`, { opponentId: b.id }, a.token);
  clock.advance(300);
  await started;
  await cb.waitFor('BATTLE_START', undefined, 5000, true);
  return { matchId: res.body.matchId, ca, cb };
}

describe('1–2. xavfsizlik va kuzatuvchanlik', () => {
  it('X-Forwarded-For soxtalashtirilsa ham auth rate-limit ishlaydi', async () => {
    const strict = await startApp({ config: { rateLimitScale: 1 } });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 12; i++) {
        const r = await fetch(`${strict.base}/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': `203.0.113.${i + 1}` },
          body: JSON.stringify({ login: nick(), password: 'x' }),
        });
        codes.push(r.status);
      }
      expect(codes.slice(10)).toEqual([429, 429]);
    } finally {
      await strict.close();
    }
  });

  it('TRUST_PROXY qiymatlari to‘g‘ri tahlil qilinadi', async () => {
    const { parseTrustProxy } = await import('../src/config.js');
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('10.0.0.0/8')).toBe('10.0.0.0/8');
    const { loadConfig } = await import('../src/config.js');
    expect(() => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), DEV_EXPOSE_CONSENT_TOKEN: '1' })).toThrow(/DEV_EXPOSE_CONSENT_TOKEN/);
  });

  it('/metrics token bilan himoyalangan va asosiy metrikalarni beradi', async () => {
    expect((await fetch(`${t.base}/metrics`)).status).toBe(401);
    const r = await fetch(`${t.base}/metrics`, { headers: { authorization: 'Bearer metrics-secret' } });
    expect(r.status).toBe(200);
    const text = await r.text();
    for (const m of ['teztype_ws_connections', 'teztype_battle_duration_seconds', 'teztype_mm_wait_seconds', 'teztype_ws_rtt_ms', 'teztype_battle_disconnects_total', 'teztype_http_requests_total']) {
      expect(text).toContain(m);
    }
    expect((await fetch(`${t.base}/health/live`)).status).toBe(200);
  });
});

describe('3–4. bolalar himoyasi', () => {
  it('begona kattaning Tanishlar xonasiga bola kira olmaydi; ota-onasi bor xonaga kiradi', async () => {
    const stranger = await registerUser(t, 'pro');
    const parent = await registerUser(t, 'pro', 'parent');
    const k = await kidOf(parent);

    const sRoom = await api(t, 'POST', '/rooms', { kind: 'friends', name: 'Ochiq xona' }, stranger.token);
    const denied = await api(t, 'POST', '/rooms/join', { code: sRoom.body.code }, k.token);
    expect(denied.status).toBe(403);
    expect(denied.body.error).toBe('kids_room_locked');
    // Ota-ona begona xonaga qo‘shilsa — endi bola ham kira oladi (ota-onasi kuzatadi).
    expect((await api(t, 'POST', '/rooms/join', { code: sRoom.body.code }, parent.token)).status).toBe(200);
    expect((await api(t, 'POST', '/rooms/join', { code: sRoom.body.code }, k.token)).status).toBe(200);

    // Bola bor xonaga boshqa begona katta qo‘shila olmaydi.
    const other = await registerUser(t, 'teen');
    const d2 = await api(t, 'POST', '/rooms/join', { code: sRoom.body.code }, other.token);
    expect(d2.body.error).toBe('kids_room_adults_locked');

    // Ota-ona xonasi: boshqa oila ota-onasi va uning farzandi qo‘shila oladi.
    const pRoom = await api(t, 'POST', '/rooms', { kind: 'friends', name: 'Bolalar uchrashuvi' }, parent.token);
    expect((await api(t, 'POST', '/rooms/join', { code: pRoom.body.code }, k.token)).status).toBe(200);
    const parent2 = await registerUser(t, 'pro', 'parent');
    const k2 = await kidOf(parent2);
    expect((await api(t, 'POST', '/rooms/join', { code: pRoom.body.code }, k2.token)).body.error).toBe('kids_room_locked');
    expect((await api(t, 'POST', '/rooms/join', { code: pRoom.body.code }, parent2.token)).status).toBe(200);
    expect((await api(t, 'POST', '/rooms/join', { code: pRoom.body.code }, k2.token)).status).toBe(200);
    // Farzandsiz «parent» hisobi (soxta ota-ona) qo‘shila olmaydi.
    const fake = await registerUser(t, 'pro', 'parent');
    expect((await api(t, 'POST', '/rooms/join', { code: pRoom.body.code }, fake.token)).body.error).toBe('kids_room_adults_locked');

    // Bolalar xonasi (egasi bola): boshqa bola kira oladi, begona katta — yo‘q.
    const kRoom = await api(t, 'POST', '/rooms', { kind: 'friends', name: 'Doʻstlar' }, k.token);
    expect((await api(t, 'POST', '/rooms/join', { code: kRoom.body.code }, k2.token)).status).toBe(200);
    expect((await api(t, 'POST', '/rooms/join', { code: kRoom.body.code }, stranger.token)).body.error).toBe('kids_room_adults_locked');
  });

  it('xona nomi va vazifa sarlavhasi: so‘kinish, telefon, havola rad etiladi', async () => {
    const u = await registerUser(t, 'pro', 'teacher');
    for (const name of ['Biz ahmoqlar', 'Tel 90 123 45 67', 't.me/kanal', 'www.misol.uz']) {
      const r = await api(t, 'POST', '/rooms', { kind: 'friends', name }, u.token);
      expect(r.status, name).toBe(422);
      expect(r.body.error).toBe('text_not_allowed');
    }
    const cls = await api(t, 'POST', '/rooms', { kind: 'class', name: '5-B sinf' }, u.token);
    expect(cls.status).toBe(201);
    const a = await api(t, 'POST', `/rooms/${cls.body.id}/assignments`, { kind: 'tournament', title: 'tentaklar kubogi' }, u.token);
    expect(a.status).toBe(422);
  });

  it('ota-ona ruxsatni qaytarsa — bola navbatdan darhol chiqariladi; juftlikda qayta tekshiriladi', async () => {
    const p1 = await registerUser(t, 'pro', 'parent');
    const p2 = await registerUser(t, 'pro', 'parent');
    const k1 = await kidOf(p1);
    const k2 = await kidOf(p2);
    for (const [p, k] of [[p1, k1], [p2, k2]] as const) {
      expect((await api(t, 'PATCH', `/parent/children/${k.id}`, { publicArenaAllowed: true }, p.token)).status).toBe(200);
    }
    const c1 = await connect(t, k1);
    const c2 = await connect(t, k2);

    // a) PATCH orqali qaytarish → navbatdan chiqarildi.
    c1.send({ type: 'QUEUE_JOIN', arena: 'public' });
    expect((await c1.waitFor('QUEUE_STATUS')).poolKey).toBe('public|kids');
    await api(t, 'PATCH', `/parent/children/${k1.id}`, { publicArenaAllowed: false }, p1.token);
    // 'left' WS orqali PATCH javobidan oldin kelishi mumkin — jurnaldan ham qidiriladi (poyga).
    await c1.waitFor('QUEUE_STATUS', (m) => m.status === 'left', 5000, true);
    expect(await t.app.ctx.mm.queueSize()).toBe(0);

    // b) Navbatda turganida ruxsat boshqa yo‘l bilan o‘zgardi → juftlik tuzilmaydi, sherigi navbatda qoladi.
    await api(t, 'PATCH', `/parent/children/${k1.id}`, { publicArenaAllowed: true }, p1.token);
    c1.send({ type: 'QUEUE_JOIN', arena: 'public' });
    await c1.waitFor('QUEUE_STATUS', (m) => m.status === 'queued');
    c2.send({ type: 'QUEUE_JOIN', arena: 'public' });
    await c2.waitFor('QUEUE_STATUS', (m) => m.status === 'queued');
    await t.app.ctx.db.query('UPDATE users SET public_arena_allowed = false WHERE id = $1', [k1.id]);
    const tick = await t.app.ctx.mm.tick();
    expect(tick).toEqual({ matches: 0, botOffers: 0 });
    // tick() ERROR ni qaytishidan oldin yuboradi — jurnaldan ham tekshiriladi.
    expect((await c1.waitFor('ERROR', (m) => m.code === 'kids_public_locked', 5000, true)).code).toBe('kids_public_locked');
    expect(await t.app.ctx.redis.hexists(t.app.ctx.keys.mmQueue(), k2.id)).toBe(1);
    expect(await t.app.ctx.redis.hexists(t.app.ctx.keys.mmQueue(), k1.id)).toBe(0);
    expect(await t.app.ctx.battles.activeMatchOf(k2.id)).toBeNull();
    await t.app.ctx.mm.leave(k2.id);
    c1.close();
    c2.close();
  });
});

describe('5. anti-cheat: server tomonida paste va jonli izolyatsiya', () => {
  it('bir zumda kelgan tugmalar zanjiri rad etiladi; 3 marta → jonli belgi; reytingli jangda raqib MB yo‘qotmaydi', async () => {
    const cheat = await registerUser(t);
    const victim = await registerUser(t);
    const cheatWords = await setLifeWords(t, cheat);
    const words = await setLifeWords(t, victim);
    const cc = await connect(t, cheat, 1000);
    const cv = await connect(t, victim);
    cc.send({ type: 'QUEUE_JOIN', arena: 'public' });
    await cc.waitFor('QUEUE_STATUS');
    cv.send({ type: 'QUEUE_JOIN', arena: 'public' });
    await cv.waitFor('QUEUE_STATUS');
    const found = cc.waitFor('MATCH_FOUND');
    expect((await t.app.ctx.mm.tick())?.matches).toBe(1);
    const { matchId } = await found;
    clock.advance(300);
    await cc.waitFor('BATTLE_START', undefined, 5000, true);
    const before = await cv.waitFor('BATTLE_START', undefined, 5000, true);
    expect(before.matchId).toBe(matchId);

    // Mijoz PASTE yubormaydi — lekin so‘z bir zumda (bir xil t) keladi.
    const w = words[0]!;
    for (let i = 0; i < 3; i++) {
      const seq = 100 + i;
      cc.send({ type: 'KEYS', matchId, seq, keys: [...w].map((k, j) => ({ k, t: 1000 + i * 500 + j * 0.5 })) });
      const ack = await cc.waitFor('KEYS_ACK', (m) => m.seq === seq);
      expect(ack).toMatchObject({ accepted: 0, rejected: w.length });
      await cc.waitFor('INPUT_REJECTED', (m) => m.seq === seq && m.reason === 'paste', 2000, true);
    }
    const host = t.app.ctx.battles.getLocal(matchId)!;
    expect(host.live[cheat.id]).toContain('paste_attempts');
    // Hech bir tugma yadroga yetmagan.
    expect(host.state!.players.find((p) => p.id === cheat.id)!.stats.keystrokes).toBe(0);
    expect(cheatWords.length).toBe(5);

    // Halol o‘yinchi uzilib qoladi → texnik mag‘lubiyat; lekin raqib shubhali — MB yo‘qotmaydi.
    const res = cc.waitFor('BATTLE_RESULT', undefined, 10_000);
    cv.drop();
    await sleep(50);
    clock.advance(15_001);
    const r = await res;
    expect(r.underReview).toBe(true);
    const vr = await t.app.ctx.db.query('SELECT mb_before, mb_after FROM match_players WHERE match_id = $1 AND user_id = $2', [matchId, victim.id]);
    expect(Number(vr.rows[0].mb_after)).toBe(Number(vr.rows[0].mb_before));
    const m = await t.app.ctx.db.query('SELECT live_flags FROM matches WHERE id = $1', [matchId]);
    expect(m.rows[0].live_flags[cheat.id]).toContain('paste_attempts');
    expect((await t.app.ctx.db.query('SELECT flagged FROM users WHERE id = $1', [cheat.id])).rows[0].flagged).toBe(true);
    const metrics = await (await fetch(`${t.base}/metrics`, { headers: { authorization: 'Bearer metrics-secret' } })).text();
    expect(metrics).toMatch(/teztype_input_rejected_total\{reason="paste"\} [3-9]/);
    expect(metrics).toMatch(/teztype_anticheat_live_total\{reason="paste_attempts"\} 1/);
    expect(metrics).toMatch(/teztype_rating_events_total\{kind="protected"\} 1/);
    cc.close();
  });
});

describe('6–7. tiklanish va tozalash', () => {
  it('egasi o‘chgan, hech kim kirish yubormayotgan jang reaper tomonidan olinadi; ulanmaganlar 15 s dan keyin texnik mag‘lub', async () => {
    const a = await registerUser(t);
    const b = await registerUser(t);
    await setLifeWords(t, a);
    await setLifeWords(t, b);
    const { matchId, ca, cb } = await friendsBattle(a, b);
    const mgr = t.app.ctx.battles as unknown as { hosts: Map<string, unknown>; unsub: Map<string, () => Promise<void>>; saveSnapshot(h: unknown): Promise<void> };
    // Instans «o‘ldi»: xotiradan olib tashlanadi, owner kaliti yo‘q, o‘yinchilar presence i o‘lik instansga ishora qiladi.
    // Socketlar o‘lik instansda edi: ular yopilganini bu instans bilmaydi (DISCONNECT yuborilmaydi).
    for (const c of [ca, cb]) (c as unknown as { opts: { url: string } }).opts.url = 'ws://127.0.0.1:1/ws';
    const gw = t.app.gateway as unknown as { all: Set<{ replaced: boolean }> };
    for (const c of gw.all) c.replaced = true;
    ca.drop();
    cb.drop();
    await sleep(100);
    for (const u of [a, b]) await t.app.ctx.redis.set(t.app.ctx.keys.presence(u.id), 'api-dead-instance:abc', 'EX', 30);
    await mgr.saveSnapshot(t.app.ctx.battles.getLocal(matchId));
    mgr.hosts.delete(matchId);
    await mgr.unsub.get(matchId)!();
    mgr.unsub.delete(matchId);
    await (mgr as unknown as { current: Promise<void> | null }).current; // owner ni yangilayotgan sikl tugasin
    await t.app.ctx.redis.del(t.app.ctx.keys.battleOwner(matchId));

    // Fon sikli ham olishi mumkin (5 s da bir) — natija bir xil.
    await t.app.ctx.battles.reap();
    const host = t.app.ctx.battles.getLocal(matchId)!;
    expect(host).toBeDefined();
    expect(host.offline.size).toBe(2);
    clock.advance(15_001);
    await until(async () => (await t.app.ctx.db.query('SELECT status FROM matches WHERE id = $1', [matchId])).rows[0].status === 'ended');
    const m = await t.app.ctx.db.query('SELECT end_reason FROM matches WHERE id = $1', [matchId]);
    expect(m.rows[0].end_reason).toBe('double_disconnect');
    // `status = 'ended'` tranzaksiyada yoziladi, `battles:active` dan o‘chirish undan keyin — poyga bo‘lmasligi uchun kutiladi.
    await until(async () => (await t.app.ctx.redis.sismember(t.app.ctx.keys.activeBattles(), matchId)) === 0);
  });

  it('snapshotsiz «active» jang ishga tushishda bekor qilinadi va faol jang kaliti tozalanadi', async () => {
    const a = await registerUser(t);
    const id = `m_orphan${Date.now().toString(36)}`;
    await t.app.ctx.db.query(
      `INSERT INTO matches (id, arena, age_mode, rated, started_at, params) VALUES ($1, 'friends', 'standard', false, now() - interval '10 minutes', '{}')`,
      [id],
    );
    await t.app.ctx.db.query(`INSERT INTO match_players (match_id, slot, player_id, user_id) VALUES ($1, 0, $2, $3)`, [id, a.id, a.id]);
    await t.app.ctx.redis.set(t.app.ctx.keys.userBattle(a.id), id);
    const r = await t.app.ctx.battles.recoverOnStartup();
    expect(r.cancelled).toBeGreaterThanOrEqual(1);
    const m = await t.app.ctx.db.query('SELECT status, end_reason FROM matches WHERE id = $1', [id]);
    expect(m.rows[0]).toEqual({ status: 'cancelled', end_reason: 'server_recovery' });
    expect(await t.app.ctx.battles.activeMatchOf(a.id)).toBeNull();
  });

  it('typing_events: muddati o‘tganlari o‘chiriladi, ochiq anti-cheat belgisi borlari saqlanadi', async () => {
    const q = (flagged: boolean) => t.app.ctx.db.query<{ id: string }>(
      `SELECT id FROM matches m WHERE status = 'ended' AND id IN (SELECT match_id FROM typing_events)
         AND ${flagged ? '' : 'NOT'} EXISTS (SELECT 1 FROM anticheat_flags f WHERE f.match_id = m.id AND f.status = 'open')
         AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.match_id = m.id) LIMIT 5`,
    );
    const del = (await q(false)).rows.map((r) => r.id);
    const keep = (await q(true)).rows.map((r) => r.id); // 5-bo‘limdagi firibgar jangi
    expect(del.length).toBeGreaterThanOrEqual(1);
    expect(keep.length).toBeGreaterThanOrEqual(1);
    const all = [...del, ...keep];
    await t.app.ctx.db.query(`UPDATE matches SET ended_at = now() - interval '40 days' WHERE id = ANY($1)`, [all]);
    const rep = await t.app.maintenance.run();
    expect(rep.typingEventsDeleted).toBeGreaterThan(0);
    const left = await t.app.ctx.db.query<{ match_id: string }>(`SELECT DISTINCT match_id FROM typing_events WHERE match_id = ANY($1)`, [all]);
    expect(left.rows.map((r) => r.match_id).sort()).toEqual([...keep].sort());
    // replay() uchun inputs saqlanadi.
    const inp = await t.app.ctx.db.query(`SELECT count(*)::int AS n FROM matches WHERE id = ANY($1) AND inputs IS NOT NULL`, [all]);
    expect(inp.rows[0].n).toBe(all.length);
  });
});
