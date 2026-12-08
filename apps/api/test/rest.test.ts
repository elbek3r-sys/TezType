/** REST: xonalar va sinf rejimi, jon so‘zlari, darslar, statistika, shikoyatlar, rate-limit. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROOM_CODE_ALPHABET, generateRoomCode, normalizeRoomCode } from '../src/domain/roomCode.js';
import { api, connect, humanType, nick, registerUser, setLifeWords, startApp, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(async () => {
  await t.close();
});

describe('room codes', () => {
  it('6 chars, never O/I/0/1, case-insensitive input', () => {
    expect(ROOM_CODE_ALPHABET).not.toMatch(/[OI01]/);
    for (let i = 0; i < 2000; i++) expect(generateRoomCode()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(normalizeRoomCode(' ab3-xyz ')).toBe('AB3XYZ');
    expect(normalizeRoomCode('AB0XYZ')).toBeNull();
    expect(normalizeRoomCode('ABCDE')).toBeNull();
  });
});

describe('class mode', () => {
  it('teacher creates class, student accounts, lesson assignment, in-class tournament and sees WPM/accuracy results', async () => {
    const teacher = await registerUser(t, 'pro', 'teacher');
    const student = await registerUser(t, 'teen');
    // Sinfni faqat o‘qituvchi yaratadi.
    expect((await api(t, 'POST', '/rooms', { kind: 'class', name: '5-A' }, student.token)).status).toBe(403);
    const cls = await api(t, 'POST', '/rooms', { kind: 'class', name: '5-A' }, teacher.token);
    expect(cls.status).toBe(201);

    const created = await api(t, 'POST', `/rooms/${cls.body.id}/students`, { count: 2, ageGroup: 'kids' }, teacher.token);
    expect(created.status).toBe(201);
    expect(created.body.students).toHaveLength(2);
    const kidsLogins = await Promise.all(
      created.body.students.map((s: { nickname: string; password: string }) => api(t, 'POST', '/auth/login', { login: s.nickname, password: s.password })),
    );
    expect(kidsLogins.every((r) => r.status === 200)).toBe(true);
    expect((await api(t, 'POST', '/rooms/join', { code: cls.body.code }, student.token)).status).toBe(200);

    const asg = await api(t, 'POST', `/rooms/${cls.body.id}/assignments`, { kind: 'lesson', lessonId: 1, title: 'F va J' }, teacher.token);
    expect(asg.status).toBe(201);
    const my = await api(t, 'GET', '/me/assignments', undefined, student.token);
    expect(my.body.assignments[0]).toMatchObject({ title: 'F va J', lesson_id: 1, stars: null });
    const lr = await api(t, 'POST', '/me/lessons/1/result', { wpm: 22, accuracy: 99, durationMs: 60_000 }, student.token);
    expect(lr.body.passed).toBe(true);
    expect(lr.body.starsThisRun).toBe(3);
    expect((await api(t, 'POST', '/me/lessons/1/result', { wpm: 300, accuracy: 99, durationMs: 60_000 }, student.token)).status).toBe(422);

    // Sinf musobaqasi: onlayn o‘quvchilar juftlanadi.
    const k1 = { id: kidsLogins[0]!.body.user.id, nickname: kidsLogins[0]!.body.user.nickname, token: kidsLogins[0]!.body.token };
    const c1 = await connect(t, k1);
    const cs = await connect(t, student);
    const tour = await api(t, 'POST', `/rooms/${cls.body.id}/tournament`, { title: 'Juma musobaqasi' }, teacher.token);
    expect(tour.status).toBe(201);
    expect(tour.body.matches).toHaveLength(1);
    expect(tour.body.offline).toHaveLength(1); // ikkinchi bola onlayn emas
    const matchId: string = tour.body.matches[0].matchId;
    const found = await cs.waitFor('MATCH_FOUND', undefined, 5000, true);
    expect(found.arena).toBe('class');
    const start = await cs.waitFor('BATTLE_START', undefined, 5000, true);
    expect(start.view.ageMode).toBe('kids'); // aralash juftlikda bolalar parametrlari (2 qatlam, vaqt cheklovsiz)

    // O‘smir bolaning ikkala so‘zini tushiradi.
    const kidWords = start.view.players.find((p) => p.id === k1.id)!.words.map((w) => w.text);
    for (const w of kidWords) for (let i = 0; i < 2; i++) await humanType(cs, matchId, w, 45, 90);
    const res = await cs.waitFor('BATTLE_RESULT', undefined, 30_000, true);
    expect(res.result.winnerId).toBe(student.id);

    const results = await api(t, 'GET', `/rooms/${cls.body.id}/results`, undefined, teacher.token);
    expect(results.status).toBe(200);
    expect(results.body.summary.battles).toBe(1);
    const row = results.body.students.find((s: { user_id: string }) => s.user_id === student.id);
    expect(row).toMatchObject({ battles: 1, wins: 1, lesson_stars: 3 });
    expect(Number(row.avg_net_wpm)).toBeGreaterThan(10);
    expect(results.body.assignments.find((a: { kind: string }) => a.kind === 'lesson').completed).toBe(1);
    // O‘quvchi natijalar sahifasini ko‘ra olmaydi, kodni ham ko‘rmaydi.
    expect((await api(t, 'GET', `/rooms/${cls.body.id}/results`, undefined, student.token)).status).toBe(403);
    expect((await api(t, 'GET', `/rooms/${cls.body.id}`, undefined, student.token)).body.code).toBeUndefined();
    c1.close();
    cs.close();
  }, 60_000);
});

describe('profile, life words, stats', () => {
  it('validates life words with @teztype/dictionary and returns stats', async () => {
    const u = await registerUser(t, 'pro');
    const bad = await api(t, 'PUT', '/me/life-words', { words: ['aaaaa', 'qwert', 'kitob', 'kitob', 'ahmoq'] }, u.token);
    expect(bad.status).toBe(422);
    const codes = bad.body.issues.map((i: { code: string }) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['BANNED_WORD', 'NOT_IN_DICTIONARY']));
    const words = await setLifeWords(t, u);
    const me = await api(t, 'GET', '/me', undefined, u.token);
    expect(me.body.lifeWords).toHaveLength(5);
    expect(me.body.rating).toMatchObject({ mb: 650, league: 'Yog‘och' });
    expect(words.length).toBe(5);
    const sug = await api(t, 'GET', '/me/life-words/suggest', undefined, u.token);
    expect(sug.body.words).toHaveLength(5);
    const stats = await api(t, 'GET', '/me/stats', undefined, u.token);
    expect(stats.body).toHaveProperty('keyHeatmap');
    expect((await api(t, 'GET', '/lessons', undefined, u.token)).body.lessons).toHaveLength(9);
    expect((await api(t, 'GET', '/leaderboard?ageGroup=pro', undefined, u.token)).status).toBe(200);
    expect((await api(t, 'GET', '/me')).status).toBe(401);
    const emotes = await api(t, 'GET', '/emotes');
    expect(emotes.body.emotes.length).toBeGreaterThan(3);
  });
});

describe('reports and repeat offenders', () => {
  it('only co-players can report; 3 distinct reporters in 7 days → 24 h restriction (no public queue, no emotes)', async () => {
    const owner = await registerUser(t);
    const target = await registerUser(t);
    const stranger = await registerUser(t);
    const room = await api(t, 'POST', '/rooms', { kind: 'friends', name: 'x' }, owner.token);
    await api(t, 'POST', '/rooms/join', { code: room.body.code }, target.token);
    expect((await api(t, 'POST', '/reports', { targetId: target.id, reason: 'offensive_nickname' }, stranger.token)).status).toBe(403);

    const reporters = [owner];
    for (let i = 0; i < 2; i++) {
      const r = await registerUser(t);
      await api(t, 'POST', '/rooms/join', { code: room.body.code }, r.token);
      reporters.push(r);
    }
    const out = [];
    for (const r of reporters) out.push(await api(t, 'POST', '/reports', { targetId: target.id, reason: 'unsportsmanlike' }, r.token));
    expect(out.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(out[2]!.body.autoRestricted).toBe(true);
    const me = await api(t, 'GET', '/me', undefined, target.token);
    expect(new Date(me.body.restrictedUntil).getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);
    const ct = await connect(t, target);
    ct.send({ type: 'QUEUE_JOIN', arena: 'public' });
    expect((await ct.waitFor('ERROR')).code).toBe('account_restricted');
    ct.close();
  });
});

describe('rate limiting (Redis)', () => {
  it('auth endpoints: 10 requests/min per IP', async () => {
    const strict = await startApp({ config: { rateLimitScale: 1 } });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 12; i++) codes.push((await api(strict, 'POST', '/auth/login', { login: nick(), password: 'x' })).status);
      expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
      expect(codes.slice(10)).toEqual([429, 429]);
    } finally {
      await strict.close();
    }
  });
});
