/**
 * Ilova holati (Zustand). UI faqat shu store orqali ishlaydi; biznes mantiq
 * `controller/` da (sof funksiyalar), store ularni bog‘laydi va profilni
 * `localStorage` ga avtomatik saqlaydi.
 *
 * `createAppStore(deps)` — testlarda xotiradagi ombor, soxta soat va soxta
 * WebSocket mijozi bilan; ilovada `appStore` (brauzer `localStorage`).
 */

import { createStore, type StoreApi } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { buildSessionLog, type CalibrationOutcome, type PlayerTypingMetrics, type SessionLog } from '@teztype/bot-ai';
import type { BattleResult, Mode, PlayerSummary } from '@teztype/core';
import type { LessonStage } from '@teztype/dictionary';
import { TezTypeClient, type ClientMessage, type RatingChange, type ServerMessage, type ServerMessageOf } from '@teztype/protocol';
import { ApiClient, ApiError, ERROR_TEXT, apiUrlProblem, wsUrl, type Fetch, type MeResponse, type RoomInfo } from './controller/api';
import { ArenaMatch } from './controller/arena';
import { createDrill, drillKey, drillResult, type DrillResult, type DrillState } from './controller/drill';
import { applyEvents, snapshotOnlineBattle, startOnlineBattle, type OnlineBattle } from './controller/online';
import {
  calibrationProgress,
  clearCalibration as clearCalibrationOf,
  createDefaultProfile,
  PROFILE_STORAGE_KEY,
  recordBattleLog,
  restore,
  serialize,
  updateLesson,
  type CalibrationProgress,
  type RestoreFailure,
  type UserProfile,
} from './controller/profiles';
import { SHELLS, type Shell } from './controller/shells';
import { addBattleResult, addLessonResult, addTestResult, summarizeStats } from './controller/stats';
import { createTest, DEFAULT_TEST_MODE, testBackspace as testBackspaceOf, testKey as testKeyOf, testResult as testResultOf, testTick as testTickOf, type TestMode, type TestResult, type TestSource, type TestState } from './controller/speedtest';
import { breakRemainingMs, endPlay, NO_PLAY, notePlay, type PlaySession } from './controller/breaks';
import { browserStore, safeGet, safeRemove, safeSet, type KeyValueStore } from './controller/storage';

export type Screen = 'onboarding' | 'home' | 'lessons' | 'lesson' | 'test' | 'words' | 'arena' | 'battle' | 'stats' | 'profile';

/** `TezTypeClient` ning store ishlatadigan qismi (testda soxta mijoz). */
export interface BattleClient {
  connect(timeoutMs?: number): Promise<ServerMessageOf<'WELCOME'>>;
  on(listener: (m: ServerMessage) => void): () => void;
  send(msg: ClientMessage): void;
  key(matchId: string, k: string, t?: number): void;
  switchMode(matchId: string, mode?: Mode): void;
  selectTarget(matchId: string, wordIndex: number): void;
  close(): void;
}

export interface AppDeps {
  storage: KeyValueStore;
  /** Devor soati (ms) — saqlash vaqti, tarix. */
  now: () => number;
  /** Monoton soat (ms) — jang vaqti. */
  perfNow: () => number;
  createClient?: (opts: { url: string; token: string }) => BattleClient;
  fetch?: Fetch;
  /** Kalibratsiya yopiq sikl iteratsiyalari (testlarda 0–1 bilan tezlashtiriladi). */
  calibrationIterations?: number;
  defaultApiUrl?: string;
}

export interface BattleSummary {
  source: 'local' | 'online';
  arena: 'bot' | 'friends' | 'public' | 'class';
  result: BattleResult;
  me: PlayerSummary | null;
  won: boolean | null;
  shadowBot: boolean;
  rating?: RatingChange;
  underReview?: boolean;
  calibration: { progress: CalibrationProgress; metrics: PlayerTypingMetrics; outcome: CalibrationOutcome | null };
}

export type OnlineStatus = 'offline' | 'connecting' | 'online' | 'error';

export interface OnlineState {
  status: OnlineStatus;
  message: string | null;
  me: MeResponse | null;
  queued: boolean;
  botOffer: { level: number; reason: string } | null;
  room: RoomInfo | null;
  pendingMatch: { matchId: string; arena: string; opponent: string; startsAtPerf: number } | null;
  pingWarning: boolean;
}

export interface AppState {
  profile: UserProfile | null;
  /** Boshlanishda profil tiklanmagan bo‘lsa — sababi (UI xabari uchun). */
  bootFailure: Exclude<RestoreFailure, 'missing'> | null;
  restoreWarnings: string[];
  screen: Screen;
  drill: DrillState | null;
  drillResult: DrillResult | null;
  /** Tezlik testi (Monkeytype uslubi). */
  test: TestState | null;
  testResult: (TestResult & { pb: boolean; previousBest: number }) | null;
  testPrefs: { mode: TestMode; source: TestSource };
  local: ArenaMatch | null;
  localVersion: number;
  onlineBattle: OnlineBattle | null;
  battleSummary: BattleSummary | null;
  online: OnlineState;
  toast: string | null;
  /** Bolalar qobig‘ida uzluksiz o‘yin hisobi va tanaffus (FX-10). */
  playSession: PlaySession;

  navigate(screen: Screen): void;
  showToast(msg: string | null): void;
  createProfile(shell: Shell, nickname?: string): void;
  resetProfile(): void;
  clearCalibration(): void;
  setShowKeyboard(show: boolean): void;
  setLifeWords(words: string[]): void;
  exportProfile(): string | null;
  importProfile(raw: string): { ok: boolean; message: string };

  startLesson(stage: LessonStage): void;
  lessonKey(key: string, nowMs?: number): void;
  exitLesson(): void;

  startTest(prefs?: Partial<{ mode: TestMode; source: TestSource }>): void;
  testKey(key: string, nowMs?: number): void;
  testBackspace(word?: boolean): void;
  testTick(nowMs?: number): void;
  exitTest(): void;

  startBotBattle(opts: { level: number } | { shadow: true }): void;
  battleKey(key: string, nowMs?: number): void;
  battleSwitchMode(nowMs?: number): void;
  battleSelectTarget(wordIndex: number, nowMs?: number): void;
  battleTick(nowMs?: number): void;
  battlePaste(length: number): void;
  leaveBattle(): void;
  closeSummary(): void;

  connect(cred: { apiUrl: string; login: string; password: string }): Promise<void>;
  registerAndConnect(body: { apiUrl: string; nickname?: string; password: string; parentEmail?: string }): Promise<void>;
  disconnect(): void;
  joinQueue(): void;
  leaveQueue(): void;
  acceptBotOffer(): void;
  createRoom(name: string): Promise<void>;
  joinRoom(code: string): Promise<void>;
  refreshRoom(): Promise<void>;
  challenge(opponentId: string): Promise<void>;
}

const INITIAL_ONLINE: OnlineState = { status: 'offline', message: null, me: null, queued: false, botOffer: null, room: null, pendingMatch: null, pingWarning: false };

export function createAppStore(deps: AppDeps): StoreApi<AppState> {
  const boot = restore(safeGet(deps.storage, PROFILE_STORAGE_KEY));
  let client: BattleClient | null = null;
  let offClient: (() => void) | null = null;
  const api = (p: UserProfile | null, apiUrl?: string) => new ApiClient(apiUrl ?? p?.account?.apiUrl ?? p?.settings.apiUrl ?? '', p?.account?.token ?? null, deps.fetch);

  const store = createStore<AppState>()((set, get) => {
    const setProfile = (f: (p: UserProfile) => UserProfile) => {
      const p = get().profile;
      if (p) set({ profile: f(p) });
    };
    /** FX-10: faqat bolalar qobig‘ida uzluksiz o‘yin hisoblanadi. */
    const isKids = () => get().profile?.shell === 'kids';
    const playStarted = () => {
      if (isKids()) set((s) => ({ playSession: notePlay(s.playSession, deps.now()) }));
    };
    const playEnded = () => {
      if (isKids()) set((s) => ({ playSession: endPlay(s.playSession, deps.now()) }));
    };
    /** Tanaffus paytida yangi jang/dars boshlanmaydi. `true` — bloklandi. */
    const onBreak = () => {
      const ms = breakRemainingMs(get().playSession, deps.now());
      if (ms <= 0) return false;
      set({ toast: `Tanaffus: ${Math.ceil(ms / 1000)} soniyadan keyin davom etamiz.` });
      return true;
    };
    const finishTest = (t: TestState) => {
      playEnded();
      const r = testResultOf(t);
      if (r.suspicious) {
        set({ testResult: { ...r, pb: false, previousBest: 0 }, toast: 'Natija gʻayritabiiy tez (≥250 WPM) — saqlanmadi.' });
        return;
      }
      const p = get().profile;
      if (!p) return;
      const { stats, pb, previousBest } = addTestResult(p.stats, r, deps.now());
      set({ testResult: { ...r, pb, previousBest } });
      setProfile((q) => ({ ...q, stats }));
    };
    const fail = (e: unknown) => {
      const msg = e instanceof ApiError ? (ERROR_TEXT[e.code] ?? e.message) : e instanceof Error ? e.message : 'Nomaʼlum xato.';
      set((s) => ({ toast: msg, online: { ...s.online, message: msg } }));
    };

    /** Jang tugadi: statistika + sessiya logi → kalibratsiya → profil (→ localStorage). */
    const finishBattle = (args: { source: 'local' | 'online'; arena: BattleSummary['arena']; result: BattleResult; you: string; log: SessionLog; shadowBot: boolean; rating?: RatingChange; underReview?: boolean }) => {
      const p0 = get().profile;
      if (!p0) return;
      const me = args.result.players.find((x) => x.playerId === args.you) ?? null;
      const won = args.result.winnerId === null ? null : args.result.winnerId === args.you;
      const coreArena = args.arena === 'class' ? 'friends' : args.arena;
      let p = me ? { ...p0, stats: addBattleResult(p0.stats, me, won, coreArena, args.result.durationMs, deps.now()) } : p0;
      // Soya bot jangi o‘yinchining o‘z ko‘rsatkichi — kalibratsiyaga baribir kiradi (o‘yinchi logi).
      const rec = recordBattleLog(p, args.log, deps.now(), deps.calibrationIterations !== undefined ? { iterations: deps.calibrationIterations } : {});
      p = rec.profile;
      set({
        profile: p,
        battleSummary: {
          source: args.source,
          arena: args.arena,
          result: args.result,
          me,
          won,
          shadowBot: args.shadowBot,
          ...(args.rating ? { rating: args.rating } : {}),
          ...(args.underReview !== undefined ? { underReview: args.underReview } : {}),
          calibration: { progress: calibrationProgress(p.calibration), metrics: rec.metrics, outcome: rec.outcome },
        },
      });
      playEnded();
    };

    const checkLocalEnd = () => {
      const m = get().local;
      if (!m || !m.ended || get().battleSummary) return;
      finishBattle({ source: 'local', arena: 'bot', result: m.result!, you: m.playerId, log: m.sessionLog(), shadowBot: m.isShadowBot });
    };

    const onServer = (m: ServerMessage) => {
      const s = get();
      switch (m.type) {
        case 'QUEUE_STATUS':
          set({ online: { ...s.online, queued: m.status === 'queued' } });
          break;
        case 'BOT_OFFER':
          set({ online: { ...s.online, botOffer: { level: m.level, reason: m.reason } } });
          break;
        case 'MATCH_FOUND':
          set({ online: { ...s.online, queued: false, botOffer: null, pendingMatch: { matchId: m.matchId, arena: m.arena, opponent: m.opponent.nickname, startsAtPerf: deps.perfNow() + m.startsInMs } }, screen: 'battle', battleSummary: null });
          break;
        case 'PING_RESULT':
          set({ online: { ...s.online, pingWarning: m.warning } });
          break;
        case 'BATTLE_START':
          playStarted();
          set({ onlineBattle: startOnlineBattle(m.matchId, m.you, m.view, m.battleNow, deps.perfNow()), local: null, screen: 'battle', battleSummary: null, online: { ...s.online, pendingMatch: null } });
          break;
        case 'BATTLE_SNAPSHOT':
          set({ onlineBattle: snapshotOnlineBattle(s.onlineBattle, m.matchId, m.you, m.view, m.battleNow, deps.perfNow()), local: null, screen: 'battle' });
          break;
        case 'BATTLE_EVENTS':
          if (s.onlineBattle && s.onlineBattle.matchId === m.matchId) set({ onlineBattle: applyEvents(s.onlineBattle, m.events) });
          break;
        case 'BATTLE_RESULT': {
          const b = s.onlineBattle;
          if (!b || b.matchId !== m.matchId) break;
          const arena = (b.view.arena === 'bot' ? 'bot' : b.view.arena) as BattleSummary['arena'];
          set({ onlineBattle: { ...b, result: m.result } });
          finishBattle({
            source: 'online',
            arena,
            result: m.result,
            you: b.you,
            log: buildSessionLog(b.events, b.you, { restoreLimit: b.view.rules.restoreLimit, arena: b.view.arena, ageMode: b.view.ageMode }),
            shadowBot: false,
            ...(m.rating ? { rating: m.rating } : {}),
            ...(m.underReview !== undefined ? { underReview: m.underReview } : {}),
          });
          break;
        }
        case 'INPUT_REJECTED':
          if (m.reason === 'paste') set({ toast: 'Matn joylashtirish (paste) taqiqlangan.' });
          break;
        case 'MATCH_CANCELLED':
          set({ onlineBattle: null, screen: 'arena', toast: m.reason === 'snapshot_lost' || m.reason === 'snapshot_incompatible' ? 'Jang bekor qilindi, reytingingiz saqlandi.' : 'Jang bekor qilindi.' });
          break;
        case 'ERROR':
          set({ toast: ERROR_TEXT[m.code] ?? m.message, online: { ...s.online, queued: m.code === 'kids_public_locked' || m.code === 'arena_closed' ? false : s.online.queued, message: m.message } });
          break;
        default:
          break;
      }
    };

    const openSocket = async (apiUrl: string, token: string) => {
      if (!deps.createClient) throw new Error('WebSocket mijozi sozlanmagan.');
      client?.close();
      offClient?.();
      client = deps.createClient({ url: wsUrl(apiUrl), token });
      offClient = client.on(onServer);
      await client.connect();
    };

    const afterLogin = async (apiUrl: string, token: string) => {
      const a = new ApiClient(apiUrl, token, deps.fetch);
      const me = await a.me();
      setProfile((p) => ({ ...p, account: { apiUrl, token, userId: me.user.id, nickname: me.user.nickname }, settings: { ...p.settings, apiUrl } }));
      const p = get().profile;
      if (p && p.lifeWords.length === 5) {
        try {
          await a.putLifeWords(p.lifeWords);
        } catch {
          // Serverdagi jon so‘zlari qoldiriladi.
        }
      }
      await openSocket(apiUrl, token);
      set((s) => ({ online: { ...s.online, status: 'online', me, message: null } }));
    };

    return {
      profile: boot.ok ? boot.profile : null,
      bootFailure: !boot.ok && boot.reason !== 'missing' ? boot.reason : null,
      restoreWarnings: boot.warnings,
      screen: boot.ok ? 'home' : 'onboarding',
      drill: null,
      drillResult: null,
      test: null,
      testResult: null,
      testPrefs: { mode: DEFAULT_TEST_MODE, source: 'common' },
      local: null,
      localVersion: 0,
      onlineBattle: null,
      battleSummary: null,
      online: INITIAL_ONLINE,
      toast: null,
      playSession: NO_PLAY,

      navigate: (screen) => (screen === 'test' ? get().startTest() : set({ screen })),
      showToast: (toast) => set({ toast }),

      createProfile: (shell, nickname) => {
        const profile = createDefaultProfile({ shell, nowMs: deps.now(), apiUrl: deps.defaultApiUrl ?? '', ...(nickname?.trim() ? { nickname: nickname.trim().slice(0, 30) } : {}) });
        set({ profile, screen: 'words', bootFailure: null, restoreWarnings: [] });
      },

      resetProfile: () => {
        get().disconnect();
        safeRemove(deps.storage, PROFILE_STORAGE_KEY);
        set({ profile: null, screen: 'onboarding', drill: null, test: null, testResult: null, local: null, onlineBattle: null, battleSummary: null, restoreWarnings: [], bootFailure: null });
      },

      clearCalibration: () => setProfile(clearCalibrationOf),
      setShowKeyboard: (show) => setProfile((p) => ({ ...p, settings: { ...p.settings, showKeyboard: show } })),
      setLifeWords: (words) => {
        setProfile((p) => ({ ...p, lifeWords: [...words] }));
        const p = get().profile;
        if (p?.account && get().online.status === 'online') void api(p).putLifeWords(words).catch(fail);
      },

      exportProfile: () => {
        const p = get().profile;
        // Sessiya tokeni eksport faylga yozilmaydi: fayl ulashilsa hisob egallab olinmasin.
        return p ? serialize({ ...p, account: null }, deps.now()) : null;
      },

      importProfile: (raw) => {
        const r = restore(raw);
        if (!r.ok) return { ok: false, message: r.reason === 'invalid_json' ? 'JSON buzilgan.' : 'Bu TezType profili emas yoki versiyasi mos emas.' };
        // Begona fayldagi token/server manzili qabul qilinmaydi — qayta kirish kerak.
        const keepUrl = get().profile?.settings.apiUrl || deps.defaultApiUrl || '';
        get().disconnect();
        set({ profile: { ...r.profile, account: null, settings: { ...r.profile.settings, apiUrl: keepUrl } }, restoreWarnings: r.warnings, screen: 'home' });
        return { ok: true, message: r.warnings.length ? `Profil tiklandi (${r.warnings.length} ta ogohlantirish).` : 'Profil tiklandi.' };
      },

      startLesson: (stage) => {
        const p = get().profile;
        if (!p || onBreak()) return;
        playStarted();
        set({ drill: createDrill(stage, { seed: `${p.id}:${stage}:${deps.now()}`, ageGroup: p.shell }), drillResult: null, screen: 'lesson' });
      },

      lessonKey: (key, nowMs) => {
        const d = get().drill;
        if (!d || d.finishedAtMs !== null) return;
        const next = drillKey(d, key, nowMs ?? deps.perfNow());
        if (next === d) return;
        if (next.finishedAtMs === null) return set({ drill: next });
        const r = drillResult(next);
        set({ drill: next, drillResult: r });
        playEnded();
        if (!r.suspicious) setProfile((p) => updateLesson({ ...p, stats: addLessonResult(p.stats, r, deps.now()) }, next.stage, r));
        else set({ toast: 'Natija gʻayritabiiy tez (≥250 WPM) — saqlanmadi.' });
      },

      exitLesson: () => set({ drill: null, drillResult: null, screen: 'lessons' }),

      startTest: (prefs) => {
        const p = get().profile;
        if (!p || onBreak()) return;
        const testPrefs = { ...get().testPrefs, ...prefs };
        const weakKeys = summarizeStats(p.stats, deps.now()).weakKeys.map((k) => k.key);
        const test = createTest({ mode: testPrefs.mode, source: testPrefs.source, ageGroup: p.shell, seed: `${p.id}:test:${deps.now()}`, weakKeys });
        if (testPrefs.source === 'weak' && test.source !== 'weak') set({ toast: 'Zaif harflar uchun hali maʼlumot kam — oddiy soʻzlar berildi.' });
        set({ test, testResult: null, testPrefs, screen: 'test' });
      },

      testKey: (key, nowMs) => {
        const t = get().test;
        if (!t || t.finishedAtMs !== null) return;
        const wasStarted = t.startedAtMs !== null;
        const next = testKeyOf(t, key, nowMs ?? deps.perfNow());
        if (next === t) return;
        if (!wasStarted && next.startedAtMs !== null) playStarted();
        set({ test: next });
        if (next.finishedAtMs !== null) finishTest(next);
      },

      testBackspace: (word) => {
        const t = get().test;
        if (!t) return;
        const next = testBackspaceOf(t, word);
        if (next !== t) set({ test: next });
      },

      testTick: (nowMs) => {
        const t = get().test;
        if (!t) return;
        const next = testTickOf(t, nowMs ?? deps.perfNow());
        if (next === t) return;
        set({ test: next });
        if (next.finishedAtMs !== null) finishTest(next);
      },

      exitTest: () => {
        if (get().test?.startedAtMs != null && get().test?.finishedAtMs === null) playEnded();
        set({ test: null, testResult: null, screen: 'home' });
      },

      startBotBattle: (opts) => {
        const p = get().profile;
        if (!p || p.lifeWords.length !== 5) return set({ toast: 'Avval 5 ta jon soʻzini tanlang.', screen: 'words' });
        if (onBreak()) return;
        const ageMode = SHELLS[p.shell].ageMode;
        const seed = `${p.id}:${deps.now()}`;
        let bot: ConstructorParameters<typeof ArenaMatch>[0]['bot'];
        if ('shadow' in opts) {
          if (!p.calibration.profile) return set({ toast: 'Soya bot hali kalibratsiya qilinmagan.' });
          bot = { calibration: p.calibration.profile, seed };
        } else {
          if (!SHELLS[p.shell].botLevels.includes(opts.level as never)) return set({ toast: 'Bu bot darajasi siz uchun ochiq emas.' });
          bot = { level: opts.level, seed };
        }
        try {
          const m = new ArenaMatch({ matchId: `local_${deps.now().toString(36)}`, playerId: p.id, playerWords: p.lifeWords, ageMode, nowMs: deps.perfNow(), bot });
          playStarted();
          set({ local: m, localVersion: m.version, onlineBattle: null, battleSummary: null, screen: 'battle' });
        } catch (e) {
          fail(e);
        }
      },

      battleKey: (key, nowMs) => {
        const s = get();
        const t = nowMs ?? deps.perfNow();
        if (s.local) {
          s.local.key(key, t);
          set({ localVersion: s.local.version });
          checkLocalEnd();
        } else if (s.onlineBattle && client && !s.onlineBattle.result) {
          client.key(s.onlineBattle.matchId, key, t);
        }
      },

      battleSwitchMode: (nowMs) => {
        const s = get();
        if (s.local) {
          s.local.switchMode(nowMs ?? deps.perfNow());
          set({ localVersion: s.local.version });
          checkLocalEnd();
        } else if (s.onlineBattle && client) client.switchMode(s.onlineBattle.matchId);
      },

      battleSelectTarget: (wordIndex, nowMs) => {
        const s = get();
        if (s.local) {
          s.local.selectTarget(wordIndex, nowMs ?? deps.perfNow());
          set({ localVersion: s.local.version });
          checkLocalEnd();
        } else if (s.onlineBattle && client) client.selectTarget(s.onlineBattle.matchId, wordIndex);
      },

      battleTick: (nowMs) => {
        const m = get().local;
        if (!m || m.ended) return;
        const before = m.version;
        m.tick(nowMs ?? deps.perfNow());
        if (m.version !== before) set({ localVersion: m.version });
        checkLocalEnd();
      },

      battlePaste: (length) => {
        const s = get();
        if (s.onlineBattle && client) client.send({ type: 'PASTE', matchId: s.onlineBattle.matchId, length: Math.min(length, 100_000) });
        set({ toast: 'Matn joylashtirish (paste) taqiqlangan.' });
      },

      leaveBattle: () => {
        const s = get();
        if (s.local && !s.local.ended) {
          // Chiqish = uzilish → 15 s dan keyin texnik mag‘lubiyat; natija oynasi ko‘rsatiladi.
          s.local.finish(deps.perfNow());
          set({ localVersion: s.local.version });
          checkLocalEnd();
          return;
        }
        set({ local: null, onlineBattle: null, screen: 'arena' });
      },

      closeSummary: () => set({ battleSummary: null, local: null, onlineBattle: null, screen: 'arena' }),

      connect: async ({ apiUrl, login, password }) => {
        const bad = apiUrlProblem(apiUrl);
        if (bad) return set((s) => ({ online: { ...s.online, status: 'error', message: bad } }));
        set((s) => ({ online: { ...s.online, status: 'connecting', message: null } }));
        try {
          const r = await new ApiClient(apiUrl, null, deps.fetch).login(login, password);
          await afterLogin(apiUrl, r.token);
        } catch (e) {
          set((s) => ({ online: { ...s.online, status: 'error' } }));
          fail(e);
        }
      },

      registerAndConnect: async ({ apiUrl, nickname, password, parentEmail }) => {
        const p = get().profile;
        if (!p) return;
        const bad = apiUrlProblem(apiUrl);
        if (bad) return set((s) => ({ online: { ...s.online, status: 'error', message: bad } }));
        set((s) => ({ online: { ...s.online, status: 'connecting', message: null } }));
        try {
          const r = await new ApiClient(apiUrl, null, deps.fetch).register({ password, ageGroup: p.shell, ...(p.shell === 'kids' ? { parentEmail: parentEmail ?? '' } : { nickname: nickname ?? p.nickname }) });
          if (!r.token) {
            set((s) => ({ online: { ...s.online, status: 'offline', message: r.message ?? 'Ota-ona tasdigʻi kutilmoqda.' } }));
            return;
          }
          await afterLogin(apiUrl, r.token);
        } catch (e) {
          set((s) => ({ online: { ...s.online, status: 'error' } }));
          fail(e);
        }
      },

      disconnect: () => {
        offClient?.();
        client?.close();
        client = null;
        offClient = null;
        set({ online: INITIAL_ONLINE, onlineBattle: null });
      },

      joinQueue: () => {
        if (!client || onBreak()) return;
        client.send({ type: 'QUEUE_JOIN', arena: 'public' });
        set((s) => ({ online: { ...s.online, queued: true, botOffer: null } }));
      },
      leaveQueue: () => {
        client?.send({ type: 'QUEUE_LEAVE' });
        set((s) => ({ online: { ...s.online, queued: false, botOffer: null } }));
      },
      acceptBotOffer: () => {
        const offer = get().online.botOffer;
        if (!client || !offer || onBreak()) return;
        client.send({ type: 'BOT_BATTLE', level: offer.level });
        set((s) => ({ online: { ...s.online, botOffer: null } }));
      },

      createRoom: async (name) => {
        try {
          const r = await api(get().profile).createRoom(name);
          set((s) => ({ online: { ...s.online, room: r } }));
        } catch (e) {
          fail(e);
        }
      },
      joinRoom: async (code) => {
        try {
          const r = await api(get().profile).joinRoom(code);
          const full = await api(get().profile).room(r.id);
          set((s) => ({ online: { ...s.online, room: { ...r, ...full } } }));
        } catch (e) {
          fail(e);
        }
      },
      refreshRoom: async () => {
        const room = get().online.room;
        if (!room) return;
        try {
          const full = await api(get().profile).room(room.id);
          set((s) => ({ online: { ...s.online, room: { ...room, ...full } } }));
        } catch (e) {
          fail(e);
        }
      },
      challenge: async (opponentId) => {
        const room = get().online.room;
        if (!room || onBreak()) return;
        try {
          await api(get().profile).startRoomBattle(room.id, opponentId);
        } catch (e) {
          fail(e);
        }
      },
    };
  });

  // Profil har o‘zgarganda localStorage ga avtomatik saqlanadi.
  store.subscribe((s, prev) => {
    if (s.profile && s.profile !== prev.profile) {
      if (!safeSet(deps.storage, PROFILE_STORAGE_KEY, serialize(s.profile, deps.now()))) {
        if (!s.toast) store.setState({ toast: 'Profilni saqlab boʻlmadi (brauzer xotirasi toʻla yoki taqiqlangan).' });
      }
    }
  });
  return store;
}

let defaultStore: StoreApi<AppState> | null = null;

/** Ilovaning yagona store i (brauzer `localStorage`, haqiqiy WebSocket mijozi). */
export function getAppStore(): StoreApi<AppState> {
  if (!defaultStore) {
    defaultStore = createAppStore({
      storage: browserStore(),
      now: () => Date.now(),
      perfNow: () => performance.now(),
      createClient: (o) => new TezTypeClient(o),
      defaultApiUrl: import.meta.env.VITE_API_URL ?? '',
    });
  }
  return defaultStore;
}

export function setAppStore(s: StoreApi<AppState>): void {
  defaultStore = s;
}

export function useApp<T>(selector: (s: AppState) => T): T {
  return useStore(getAppStore(), selector);
}
