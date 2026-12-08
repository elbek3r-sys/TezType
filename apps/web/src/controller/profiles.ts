/**
 * Foydalanuvchi profili va kalibratsiya: `serialize()` / `restore()` va
 * jang logi zanjiri.
 *
 *   ArenaMatch (yoki server BATTLE_EVENTS) → buildSessionLog (bot-ai/sessionlog)
 *     → recordBattleLog (shu fayl) → calibrateBotProfile (bot-ai/calibration)
 *     → profile.calibration.profile → serialize() → localStorage
 *
 * `restore()` hech qachon istisno tashlamaydi: bo‘sh, buzilgan yoki noto‘g‘ri
 * JSON kelsa — xavfsiz boshlang‘ich profil (va sabab) qaytaradi; qisman buzilgan
 * profilda yaroqsiz bo‘limlar standart holatga qaytariladi (ogohlantirish bilan).
 */

import {
  calibrateBotProfile,
  CALIBRATION_RULES,
  isBotCalibrationProfile,
  isSessionLog,
  summarizeSessionLogs,
  type BotCalibrationProfile,
  type CalibrationOutcome,
  type PlayerTypingMetrics,
  type SessionLog,
} from '@teztype/bot-ai';
import { LESSON_STAGES, type LessonStage } from '@teztype/dictionary';
import { isShell, SHELLS, type Shell } from './shells';
import { emptyStats, sanitizeStats, type StatsState } from './stats';

export const PROFILE_STORAGE_KEY = 'teztype.profile';
export const PROFILE_SCHEMA = 'teztype.profile';
export const PROFILE_VERSION = 1;
/** Kalibratsiya uchun saqlanadigan oxirgi janglar soni. */
export const CALIBRATION_LOG_LIMIT = 20;
/** Bitta logdagi oraliqlar chegarasi (localStorage hajmi). */
const MAX_INTERVALS_PER_LOG = 400;

export interface LessonProgress {
  bestWpm: number;
  bestAccuracy: number;
  stars: 0 | 1 | 2 | 3;
  passed: boolean;
  attempts: number;
}

export interface ServerAccount {
  apiUrl: string;
  token: string;
  userId: string;
  nickname: string;
}

export interface CalibrationState {
  logs: SessionLog[];
  profile: BotCalibrationProfile | null;
}

export interface UserProfile {
  id: string;
  nickname: string;
  shell: Shell;
  createdAtMs: number;
  /** Kanonik jon so‘zlari (5 ta) — bo‘sh bo‘lsa hali tanlanmagan. */
  lifeWords: string[];
  lessons: Partial<Record<LessonStage, LessonProgress>>;
  stats: StatsState;
  settings: { showKeyboard: boolean; apiUrl: string };
  account: ServerAccount | null;
  calibration: CalibrationState;
}

export interface SerializedProfile {
  schema: typeof PROFILE_SCHEMA;
  version: typeof PROFILE_VERSION;
  savedAtMs: number;
  profile: UserProfile;
}

const KIDS_NAMES = ['Quvnoq', 'Chaqqon', 'Dono', 'Botir', 'Shijoatli', 'Mehribon'];
const KIDS_ANIMALS = ['Ayiqcha', 'Tulkicha', 'Quyoncha', 'Burgut', 'Delfin', 'Sher'];

/** Bolalar uchun avtomatik taxallus (erkin taxallus yo‘q, hujjat 7.2). */
export function kidsNickname(seed: number): string {
  const a = KIDS_NAMES[Math.abs(seed) % KIDS_NAMES.length]!;
  const b = KIDS_ANIMALS[Math.abs(Math.floor(seed / 7)) % KIDS_ANIMALS.length]!;
  return `${a} ${b} ${String(Math.abs(seed) % 100).padStart(2, '0')}`;
}

export function createDefaultProfile(opts: { shell?: Shell; nickname?: string; nowMs?: number; id?: string; apiUrl?: string } = {}): UserProfile {
  const nowMs = opts.nowMs ?? 0;
  const shell = opts.shell ?? 'pro';
  return {
    id: opts.id ?? `local-${nowMs.toString(36)}`,
    nickname: SHELLS[shell].freeNickname ? (opts.nickname ?? 'Oʻyinchi') : kidsNickname(nowMs),
    shell,
    createdAtMs: nowMs,
    lifeWords: [],
    lessons: {},
    stats: emptyStats(),
    settings: { showKeyboard: true, apiUrl: opts.apiUrl ?? '' },
    account: null,
    calibration: { logs: [], profile: null },
  };
}

export function serialize(profile: UserProfile, nowMs: number = 0): string {
  const env: SerializedProfile = { schema: PROFILE_SCHEMA, version: PROFILE_VERSION, savedAtMs: nowMs, profile };
  return JSON.stringify(env);
}

export type RestoreFailure = 'missing' | 'invalid_json' | 'wrong_schema' | 'invalid_profile';

export type RestoreResult =
  | { ok: true; profile: UserProfile; warnings: string[] }
  | { ok: false; reason: RestoreFailure; profile: null; warnings: string[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const str = (x: unknown, max = 200): x is string => typeof x === 'string' && x.length <= max;

/**
 * Saqlangan qatordan profilni tiklaydi. Muvaffaqiyatsiz bo‘lsa `profile: null`
 * va sabab — chaqiruvchi (store) boshlang‘ich holatni ko‘rsatadi.
 */
export function restore(raw: string | null | undefined): RestoreResult {
  if (raw === null || raw === undefined || raw === '') return { ok: false, reason: 'missing', profile: null, warnings: [] };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'invalid_json', profile: null, warnings: [] };
  }
  if (!isObj(data) || data.schema !== PROFILE_SCHEMA || data.version !== PROFILE_VERSION) {
    return { ok: false, reason: 'wrong_schema', profile: null, warnings: [] };
  }
  const p = data.profile;
  if (!isObj(p) || !str(p.id, 100) || !isShell(p.shell) || !str(p.nickname, 60) || p.nickname.trim() === '') {
    return { ok: false, reason: 'invalid_profile', profile: null, warnings: [] };
  }
  const warnings: string[] = [];
  const base = createDefaultProfile({ shell: p.shell, nowMs: fin(p.createdAtMs) ? p.createdAtMs : 0, id: p.id });

  let lifeWords: string[] = [];
  if (Array.isArray(p.lifeWords) && p.lifeWords.every((w) => str(w, 40)) && (p.lifeWords.length === 0 || p.lifeWords.length === 5)) {
    lifeWords = [...(p.lifeWords as string[])];
  } else if (p.lifeWords !== undefined) warnings.push('Jon soʻzlari buzilgan edi — qayta tanlang.');

  const lessons: UserProfile['lessons'] = {};
  if (isObj(p.lessons)) {
    for (const st of LESSON_STAGES) {
      const l = p.lessons[String(st)];
      if (l === undefined) continue;
      if (isObj(l) && fin(l.bestWpm) && fin(l.bestAccuracy) && [0, 1, 2, 3].includes(l.stars as number) && typeof l.passed === 'boolean' && fin(l.attempts)) {
        lessons[st] = { bestWpm: l.bestWpm, bestAccuracy: l.bestAccuracy, stars: l.stars as LessonProgress['stars'], passed: l.passed, attempts: l.attempts };
      } else warnings.push(`${st}-dars natijasi buzilgan edi — tozalandi.`);
    }
  }

  let stats = sanitizeStats(p.stats);
  if (!stats) {
    if (p.stats !== undefined) warnings.push('Statistika buzilgan edi — tozalandi.');
    stats = emptyStats();
  }

  const s = isObj(p.settings) ? p.settings : {};
  const settings = { showKeyboard: typeof s.showKeyboard === 'boolean' ? s.showKeyboard : true, apiUrl: str(s.apiUrl, 300) ? s.apiUrl : '' };

  let account: ServerAccount | null = null;
  if (isObj(p.account)) {
    const a = p.account;
    if (str(a.apiUrl, 300) && str(a.token, 4096) && str(a.userId, 100) && str(a.nickname, 60)) account = { apiUrl: a.apiUrl, token: a.token, userId: a.userId, nickname: a.nickname };
    else warnings.push('Server hisobi maʼlumoti buzilgan — qayta kiring.');
  }

  const calibration: CalibrationState = { logs: [], profile: null };
  if (isObj(p.calibration)) {
    const c = p.calibration;
    if (Array.isArray(c.logs)) {
      const good = c.logs.filter(isSessionLog);
      if (good.length !== c.logs.length) warnings.push(`Kalibratsiya loglaridan ${c.logs.length - good.length} tasi buzilgan — tashlandi.`);
      calibration.logs = good.slice(-CALIBRATION_LOG_LIMIT);
    }
    if (c.profile !== null && c.profile !== undefined) {
      if (isBotCalibrationProfile(c.profile)) calibration.profile = c.profile;
      else warnings.push('Kalibratsiyalangan bot profili buzilgan — qayta hisoblanadi.');
    }
  } else if (p.calibration !== undefined) warnings.push('Kalibratsiya maʼlumoti buzilgan — tozalandi.');

  return {
    ok: true,
    warnings,
    profile: {
      ...base,
      nickname: p.nickname,
      lifeWords,
      lessons,
      stats,
      settings,
      account,
      calibration,
    },
  };
}

// ───────────────────────────── kalibratsiya zanjiri ─────────────────────────────

/** Log hajmini cheklaydi (urinishlar tugmalari saqlanmaydi, oraliqlar ≤ 400). */
export function compactLog(log: SessionLog): SessionLog {
  const cut = (xs: number[]) => (xs.length > MAX_INTERVALS_PER_LOG ? xs.slice(xs.length - MAX_INTERVALS_PER_LOG) : xs);
  return { ...log, attempts: [], okIntervals: cut(log.okIntervals), digraphIntervals: cut(log.digraphIntervals), errorIntervals: cut(log.errorIntervals) };
}

export interface CalibrationProgress {
  words: number;
  battles: number;
  needWords: number;
  needBattles: number;
  ready: boolean;
}

export function calibrationProgress(c: CalibrationState): CalibrationProgress {
  const m = summarizeSessionLogs(c.logs);
  return {
    words: m.words,
    battles: m.battles,
    needWords: CALIBRATION_RULES.minWords,
    needBattles: CALIBRATION_RULES.minBattles,
    ready: m.words >= CALIBRATION_RULES.minWords && m.battles >= CALIBRATION_RULES.minBattles,
  };
}

export interface RecordBattleResult {
  profile: UserProfile;
  metrics: PlayerTypingMetrics;
  outcome: CalibrationOutcome | null;
}

/**
 * Jang logini profilga qo‘shadi va yetarli ma’lumot bo‘lsa soya botni qayta
 * kalibratsiya qiladi (oldingi profilga nisbatan ±30% cheklov bilan).
 * Tugma bosilmagan jang (masalan, darhol chiqib ketish) hisobga olinmaydi.
 */
export function recordBattleLog(profile: UserProfile, log: SessionLog, nowMs: number, opts: { iterations?: number } = {}): RecordBattleResult {
  if (log.keystrokes === 0) {
    return { profile, metrics: summarizeSessionLogs(profile.calibration.logs), outcome: null };
  }
  const logs = [...profile.calibration.logs.filter((l) => l.matchId !== log.matchId), compactLog(log)].slice(-CALIBRATION_LOG_LIMIT);
  const metrics = summarizeSessionLogs(logs);
  const outcome = calibrateBotProfile(metrics, profile.calibration.profile, {
    nowMs,
    age: SHELLS[profile.shell].ageMode,
    seed: `${profile.id}:${logs.length}:${log.matchId}`,
    ...(opts.iterations !== undefined ? { iterations: opts.iterations } : {}),
  });
  return {
    profile: { ...profile, calibration: { logs, profile: outcome.ok ? outcome.profile : profile.calibration.profile } },
    metrics,
    outcome,
  };
}

export function clearCalibration(profile: UserProfile): UserProfile {
  return { ...profile, calibration: { logs: [], profile: null } };
}

export function updateLesson(profile: UserProfile, stage: LessonStage, r: { wpm: number; accuracy: number; stars: 0 | 1 | 2 | 3; passed: boolean }): UserProfile {
  const prev = profile.lessons[stage];
  const next: LessonProgress = {
    bestWpm: Math.max(prev?.bestWpm ?? 0, Math.round(r.wpm * 10) / 10),
    bestAccuracy: Math.max(prev?.bestAccuracy ?? 0, Math.round(r.accuracy * 10) / 10),
    stars: Math.max(prev?.stars ?? 0, r.stars) as LessonProgress['stars'],
    passed: (prev?.passed ?? false) || r.passed,
    attempts: (prev?.attempts ?? 0) + 1,
  };
  return { ...profile, lessons: { ...profile.lessons, [stage]: next } };
}

/** n-dars ochiqmi: 1-dars doim, keyingilari oldingisi o‘tilganda. */
export function isLessonUnlocked(profile: UserProfile, stage: LessonStage): boolean {
  if (stage === 1) return true;
  return profile.lessons[(stage - 1) as LessonStage]?.passed === true;
}
