import type { BattleInput, TypingEvent } from '@teztype/core';
import { createBattle, getCurrentTarget, step } from '@teztype/core';
import type { ClientMessage, ServerMessage, ServerMessageOf } from '@teztype/protocol';
import { describe, expect, it } from 'vitest';
import { createDefaultProfile, PROFILE_STORAGE_KEY, restore, serialize } from '../src/controller/profiles';
import { memoryStore } from '../src/controller/storage';
import { createAppStore, type BattleClient } from '../src/store';
import { WORDS } from './helpers';

function clock() {
  let t = 0;
  return { now: () => 1_700_000_000_000 + t, perfNow: () => t, advance: (ms: number) => (t += ms) };
}

describe('store: localStorage bilan', () => {
  it('buzilgan JSON — ilova qulamaydi, onboarding va sabab ko‘rsatiladi', () => {
    const storage = memoryStore({ [PROFILE_STORAGE_KEY]: '{"schema":"teztype.profile","version":1,"profile":' });
    const c = clock();
    const s = createAppStore({ storage, ...c });
    expect(s.getState().profile).toBeNull();
    expect(s.getState().screen).toBe('onboarding');
    expect(s.getState().bootFailure).toBe('invalid_json');
    s.getState().createProfile('teen', 'Chaqmoq');
    expect(restore(storage.getItem(PROFILE_STORAGE_KEY)).ok).toBe(true); // buzilgan qiymat yangisi bilan almashdi
  });

  it('profil o‘zgarishi avtomatik saqlanadi va yangi sahifada tiklanadi', () => {
    const storage = memoryStore();
    const c = clock();
    const a = createAppStore({ storage, ...c });
    a.getState().createProfile('pro', 'Usta');
    a.getState().setLifeWords(WORDS);
    a.getState().setShowKeyboard(false);
    const b = createAppStore({ storage, ...c });
    expect(b.getState().screen).toBe('home');
    expect(b.getState().profile?.lifeWords).toEqual(WORDS);
    expect(b.getState().profile?.settings.showKeyboard).toBe(false);
    b.getState().resetProfile();
    expect(storage.getItem(PROFILE_STORAGE_KEY)).toBeNull();
  });

  it('import/eksport va noto‘g‘ri importda holat o‘zgarmaydi', () => {
    const storage = memoryStore();
    const s = createAppStore({ storage, ...clock() });
    s.getState().createProfile('pro', 'A');
    const before = s.getState().profile;
    expect(s.getState().importProfile('not json').ok).toBe(false);
    expect(s.getState().profile).toBe(before);
    const other = serialize({ ...createDefaultProfile({ shell: 'teen', nickname: 'B' }), lifeWords: WORDS });
    expect(s.getState().importProfile(other).ok).toBe(true);
    expect(s.getState().profile?.nickname).toBe('B');
    expect(JSON.parse(s.getState().exportProfile()!).profile.nickname).toBe('B');
  });

  it('dars: tugmalar store orqali, natija profil va statistikaga yoziladi', () => {
    const storage = memoryStore();
    const c = clock();
    const s = createAppStore({ storage, ...c });
    s.getState().createProfile('pro', 'A');
    s.getState().startLesson(1);
    let guard = 0;
    while (!s.getState().drillResult && guard++ < 1000) {
      const d = s.getState().drill!;
      s.getState().lessonKey(d.target[d.pos]!, c.advance(250));
    }
    expect(s.getState().drillResult?.passed).toBe(true);
    const saved = restore(storage.getItem(PROFILE_STORAGE_KEY));
    expect(saved.ok && saved.profile.lessons[1]?.passed).toBe(true);
    expect(saved.ok && saved.profile.stats.totals.lessons).toBe(1);
  });

  it('Bot Arena: jang store orqali o‘ynaladi → statistika + kalibratsiya logi localStorage da', () => {
    const storage = memoryStore();
    const c = clock();
    const s = createAppStore({ storage, ...c, calibrationIterations: 0 });
    s.getState().createProfile('kids');
    s.getState().startBotBattle({ level: 1 });
    expect(s.getState().toast).toMatch(/jon soʻz/);
    s.getState().setLifeWords(['bahor', 'yulduz', 'osmon', 'kapalak', 'olmaxon']);
    s.getState().startBotBattle({ level: 5 });
    expect(s.getState().local).toBeNull(); // bolalarga 5-daraja yopiq
    s.getState().startBotBattle({ level: 2 });
    const m = s.getState().local!;
    expect(m).not.toBeNull();
    for (let i = 0; i < 4000 && !s.getState().battleSummary; i++) {
      c.advance(220);
      const st = m.state;
      const me = st.players[0];
      const opp = st.players[1];
      const target = me.attempt ? opp.words[me.attempt.wordIndex] : opp.words.find((w) => !w.lost);
      if (!target) break;
      s.getState().battleKey([...target.text][me.attempt?.pos ?? 0]!, c.perfNow());
    }
    if (!s.getState().battleSummary) s.getState().leaveBattle();
    const sum = s.getState().battleSummary!;
    expect(sum.source).toBe('local');
    expect(sum.me?.keystrokes).toBeGreaterThan(0);
    const saved = restore(storage.getItem(PROFILE_STORAGE_KEY));
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.profile.stats.totals.battles).toBe(1);
    expect(saved.profile.calibration.logs).toHaveLength(1);
    expect(saved.profile.calibration.logs[0]!.wordsDone).toBe(sum.me!.wordsCompleted);
  });
});

class FakeClient implements BattleClient {
  sent: ClientMessage[] = [];
  keys: string[] = [];
  listeners = new Set<(m: ServerMessage) => void>();
  async connect() {
    return { type: 'WELCOME', protocol: 1, user: { id: 'u1', nickname: 'Usta', ageGroup: 'pro', role: 'student' }, serverTime: 0, activeMatchId: null } as ServerMessageOf<'WELCOME'>;
  }
  on(l: (m: ServerMessage) => void) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  emit(m: ServerMessage) {
    for (const l of this.listeners) l(m);
  }
  send(m: ClientMessage) {
    this.sent.push(m);
  }
  key(_matchId: string, k: string) {
    this.keys.push(k);
  }
  switchMode() {}
  selectTarget() {}
  close() {}
}

describe('store: server oqimi (soxta WebSocket va REST)', () => {
  it('kirish → navbat → BATTLE_START → BATTLE_EVENTS → BATTLE_RESULT → statistika va log', async () => {
    const storage = memoryStore();
    const c = clock();
    const fc = new FakeClient();
    const calls: string[] = [];
    const fetch = async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method} ${url}`);
      const body = url.endsWith('/auth/login')
        ? { token: 'tok_1234567890', user: { id: 'u1' } }
        : url.endsWith('/me')
          ? { user: { id: 'u1', nickname: 'Usta', ageGroup: 'pro', role: 'student' }, lifeWords: [], publicArenaAllowed: true, flagged: false, rating: { mb: 640, league: 'Yogʻoch', games: 0, ratedGames: 0 } }
          : { words: [] };
      return new Response(JSON.stringify(body), { status: 200 });
    };
    const s = createAppStore({ storage, ...c, createClient: () => fc, fetch, calibrationIterations: 0 });
    s.getState().createProfile('pro', 'Usta');
    s.getState().setLifeWords(WORDS);
    await s.getState().connect({ apiUrl: 'http://api.test', login: 'Usta', password: 'parol12345' });
    expect(s.getState().online.status).toBe('online');
    expect(calls).toEqual(['POST http://api.test/auth/login', 'GET http://api.test/me', 'PUT http://api.test/me/life-words']);
    expect(s.getState().profile?.account?.token).toBe('tok_1234567890');

    s.getState().joinQueue();
    expect(fc.sent).toContainEqual({ type: 'QUEUE_JOIN', arena: 'public' });
    fc.emit({ type: 'BOT_OFFER', level: 3, reason: 'timeout', waitedMs: 35000 });
    expect(s.getState().online.botOffer?.level).toBe(3);

    // Server jangi: core da hisoblab, hodisalarni paketlab yuboramiz.
    let { state, events } = createBattle({ matchId: 'srv1', arena: 'public', players: [{ id: 'u1', words: WORDS }, { id: 'op', words: ['bahor', 'yulduz', 'olmaxon', 'kapalak', 'shamol'] }], nowMs: 0 });
    fc.emit({ type: 'MATCH_FOUND', matchId: 'srv1', arena: 'public', you: 'u1', opponent: { playerId: 'op', nickname: 'Raqib', isBot: false }, startsInMs: 3000 });
    expect(s.getState().screen).toBe('battle');
    fc.emit({ type: 'BATTLE_START', matchId: 'srv1', you: 'u1', battleNow: 0, view: structuredClone(state) });
    s.getState().battleKey('b', 10);
    expect(fc.keys).toEqual(['b']);
    const all: TypingEvent[] = [...events];
    let t = 0;
    for (let guard = 0; state.status === 'active' && guard < 1000; guard++) {
      const cur = getCurrentTarget(state, 'u1')!;
      const input: BattleInput = { type: 'KEY', playerId: 'u1', key: [...cur.word][cur.pos]!, nowMs: (t += 180) };
      const r = step(state, input);
      state = r.state;
      all.push(...r.events);
    }
    for (let i = 1; i < all.length; i += 7) fc.emit({ type: 'BATTLE_EVENTS', matchId: 'srv1', events: all.slice(i, i + 7) });
    expect(s.getState().onlineBattle?.view.status).toBe('ended');
    fc.emit({ type: 'BATTLE_RESULT', matchId: 'srv1', result: state.result!, rating: { mbBefore: 640, mbAfter: 652, ratingBefore: 1500, ratingAfter: 1520, league: 'Yogʻoch', capped: false } });
    const sum = s.getState().battleSummary!;
    expect(sum.won).toBe(true);
    expect(sum.rating?.mbAfter).toBe(652);
    const saved = restore(storage.getItem(PROFILE_STORAGE_KEY));
    expect(saved.ok && saved.profile.stats.totals.wins).toBe(1);
    expect(saved.ok && saved.profile.calibration.logs[0]?.wordsDone).toBe(15);
  });

  it('kids_public_locked xatosi navbatni yopadi va o‘zbekcha xabar beradi', async () => {
    const fc = new FakeClient();
    const fetch = async (url: string) =>
      new Response(JSON.stringify(url.endsWith('/me') ? { user: { id: 'k', nickname: 'Bola', ageGroup: 'kids', role: 'student' }, lifeWords: [], publicArenaAllowed: false, flagged: false, rating: { mb: 0, league: 'Yogʻoch', games: 0, ratedGames: 0 } } : { token: 'tok_1234567890' }), { status: 200 });
    const s = createAppStore({ storage: memoryStore(), ...clock(), createClient: () => fc, fetch });
    s.getState().createProfile('kids');
    await s.getState().connect({ apiUrl: 'http://api.test', login: 'x', password: 'y' });
    s.getState().joinQueue();
    fc.emit({ type: 'ERROR', code: 'kids_public_locked', message: 'locked' });
    expect(s.getState().online.queued).toBe(false);
    expect(s.getState().toast).toMatch(/ota-ona/);
  });

  it('server xatosi (401) toast va error holatiga o‘tadi', async () => {
    const fetch = async () => new Response(JSON.stringify({ error: 'unauthorized', message: 'Login yoki parol notoʻgʻri.' }), { status: 401 });
    const s = createAppStore({ storage: memoryStore(), ...clock(), createClient: () => new FakeClient(), fetch });
    s.getState().createProfile('pro', 'A');
    await s.getState().connect({ apiUrl: 'http://api.test', login: 'x', password: 'y' });
    expect(s.getState().online.status).toBe('error');
    expect(s.getState().toast).toBe('Login yoki parol notoʻgʻri.');
  });
});

describe('store: tanaffus eslatmasi (FX-10)', () => {
  it('tanaffus paytida yangi dars/jang boshlanmaydi; faqat bolalar qobig‘ida hisoblanadi', () => {
    const c = clock();
    const s = createAppStore({ storage: memoryStore(), ...c });
    s.getState().createProfile('kids');
    s.getState().startLesson(1);
    expect(s.getState().playSession.startedAt).toBe(c.now());
    s.getState().exitLesson();
    s.setState({ playSession: { startedAt: null, lastActiveAt: null, breakUntil: c.now() + 60_000 } });
    s.getState().startLesson(1);
    expect(s.getState().screen).toBe('lessons');
    expect(s.getState().toast).toMatch(/Tanaffus: 60 soniya/);
    c.advance(60_000);
    s.getState().startLesson(1);
    expect(s.getState().screen).toBe('lesson');

    const t = createAppStore({ storage: memoryStore(), ...c });
    t.getState().createProfile('teen', 'Chaqmoq');
    t.getState().startLesson(1);
    expect(t.getState().playSession.startedAt).toBeNull();
  });
});
