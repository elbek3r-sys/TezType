/**
 * Kalibratsiya: o‘yinchining haqiqiy sessiya loglaridan (`sessionlog.ts`)
 * uning yozish xulqini o‘lchaydi va shunga o‘xshash yozadigan «soya bot»
 * profilini (`BotCalibrationProfile`) quradi.
 *
 * Qabul mezonlari (`CALIBRATION_RULES`):
 * - kamida 60 ta tugatilgan so‘z va 5 ta jang bo‘lmasa — kalibratsiya yo‘q;
 * - WPM: ±7% (nisbiy);
 * - xato ulushi: ±2 foiz bandi; farq 2 pp dan katta bo‘lsa ham, 2 standart
 *   xatodan oshmasa — qabul (kichik tanlamadagi tasodifiy shovqin);
 * - birikma koeffitsienti: ±0.05;
 * - har bir yangilanishda maqsad qiymat oldingisidan ko‘pi bilan ±30% siljiydi;
 * - tiklash xulqi faqat tiklash imkoniyati bo‘lganda tekshiriladi.
 *
 * Bot parametrlari maqsad ko‘rsatkichlarga yopiq sikl bilan moslanadi:
 * bot simulyatsiya qilinadi, uning logi xuddi o‘yinchinikidek o‘lchanadi va
 * farqqa qarab parametrlar tuzatiladi. Hammasi seed bilan deterministik.
 */

import type { AgeMode } from '@teztype/core';
import { createBotPlayer, type BotProfileOverride } from './bot.js';
import { ALL_BOT_LEVELS, BOT_LEVELS, KIDS_MAX_BOT_LEVEL, type BotLevel } from './levels.js';
import { buildSessionLog, type SessionLog } from './sessionlog.js';
import { runBattle, ScriptedTypist } from './simulate.js';

export const CALIBRATION_RULES = Object.freeze({
  minWords: 60,
  minBattles: 5,
  wpmTolerance: 0.07,
  errorTolerancePp: 2,
  errorMaxStdErrors: 2,
  digraphTolerance: 0.05,
  maxUpdateRatio: 0.3,
  /** Tiklash ulushi uchun (hujjatda raqam yo‘q — QAROR): 0.2 yoki 2 standart xato. */
  restoreTolerance: 0.2,
  /** Birikma koeffitsienti uchun eng kam namuna. */
  minDigraphSamples: 10,
});
export type CalibrationRules = typeof CALIBRATION_RULES;

export interface PlayerTypingMetrics {
  battles: number;
  words: number;
  keystrokes: number;
  /** Yalpi WPM: tugmalar ÷ 5 ÷ (birinchi → oxirgi tugma, daqiqa). */
  grossWpm: number;
  attempts: number;
  errorAttempts: number;
  /** Urinishdagi xato ehtimoli, 0..1. */
  errorRate: number;
  errorRateStdErr: number;
  /** Birikma ikkinchi tugmasi oralig‘i ÷ oddiy oraliq (`null` — namuna kam). */
  digraphFactor: number | null;
  digraphSamples: number;
  restoreOpportunities: number;
  /** Zarardan keyin tiklashga o‘tish ulushi (`null` — imkoniyat bo‘lmagan). */
  restoreRate: number | null;
}

const mean = (xs: readonly number[]) => (xs.length === 0 ? 0 : xs.reduce((s, x) => s + x, 0) / xs.length);

/** Bir nechta jang logidan umumiy ko‘rsatkichlar. */
export function summarizeSessionLogs(logs: readonly SessionLog[], rules: CalibrationRules = CALIBRATION_RULES): PlayerTypingMetrics {
  let keystrokes = 0;
  let spanMs = 0;
  let words = 0;
  let errorAttempts = 0;
  let battles = 0;
  let opportunities = 0;
  let switches = 0;
  const ok: number[] = [];
  const dg: number[] = [];
  for (const l of logs) {
    if (l.keystrokes === 0) continue;
    battles += 1;
    keystrokes += l.keystrokes;
    if (l.firstKeyAtMs !== null && l.lastKeyAtMs !== null) spanMs += Math.max(0, l.lastKeyAtMs - l.firstKeyAtMs);
    words += l.wordsDone;
    errorAttempts += l.errorAttempts;
    opportunities += l.restore.opportunities;
    switches += Math.min(l.restore.switches, l.restore.opportunities);
    ok.push(...l.okIntervals);
    dg.push(...l.digraphIntervals);
  }
  const attempts = words + errorAttempts;
  const errorRate = attempts === 0 ? 0 : errorAttempts / attempts;
  const okMean = mean(ok);
  return {
    battles,
    words,
    keystrokes,
    grossWpm: spanMs <= 0 ? 0 : keystrokes / 5 / (spanMs / 60_000),
    attempts,
    errorAttempts,
    errorRate,
    errorRateStdErr: attempts === 0 ? 0 : Math.sqrt((errorRate * (1 - errorRate)) / attempts),
    digraphFactor: dg.length >= rules.minDigraphSamples && okMean > 0 ? mean(dg) / okMean : null,
    digraphSamples: dg.length,
    restoreOpportunities: opportunities,
    restoreRate: opportunities === 0 ? null : switches / opportunities,
  };
}

// ───────────────────────────── profil ─────────────────────────────

export const CALIBRATION_PROFILE_VERSION = 1;

/** Kalibratsiya maqsadi — bot erishishi kerak bo‘lgan ko‘rsatkichlar. */
export interface CalibrationTarget {
  grossWpm: number;
  errorRate: number;
  digraphFactor: number | null;
  restoreRate: number | null;
}

export interface CalibrationCheckItem {
  metric: 'wpm' | 'errorRate' | 'digraph' | 'restore';
  target: number | null;
  actual: number | null;
  /** Mutlaq farq (wpm uchun nisbiy). */
  diff: number | null;
  tolerance: number;
  ok: boolean;
  skipped?: 'no_samples' | 'no_restore_opportunity';
}

export interface CalibrationCheck {
  ok: boolean;
  items: CalibrationCheckItem[];
}

export interface BotCalibrationProfile {
  version: typeof CALIBRATION_PROFILE_VERSION;
  /** Eng yaqin daraja (bolalarda ≤ 3). */
  level: BotLevel;
  target: CalibrationTarget;
  /** `createBotPlayer({ profile })` ga beriladigan parametrlar. */
  bot: Required<Pick<BotProfileOverride, 'wpm' | 'wordErrorRate' | 'digraphFactor' | 'restore' | 'restoreChance'>>;
  samples: { words: number; battles: number };
  updates: number;
  updatedAtMs: number;
  /** ±30% chegarasi qo‘llangan maqsadlar. */
  clamped: Array<keyof CalibrationTarget>;
  check: CalibrationCheck | null;
}

export type CalibrationOutcome =
  | { ok: true; profile: BotCalibrationProfile }
  | { ok: false; reason: 'not_enough_data'; have: { words: number; battles: number }; need: { words: number; battles: number } };

export interface CalibrateOptions {
  nowMs: number;
  age?: AgeMode;
  seed?: string | number;
  rules?: CalibrationRules;
  /** Yopiq sikl iteratsiyalari (0 — simulyatsiyasiz, faqat boshlang‘ich taxmin). Standart 3. */
  iterations?: number;
}

/** O‘yinchi ko‘rsatkichlaridan soya bot profilini quradi yoki yangilaydi. */
export function calibrateBotProfile(
  metrics: PlayerTypingMetrics,
  prev: BotCalibrationProfile | null,
  opts: CalibrateOptions,
): CalibrationOutcome {
  const rules = opts.rules ?? CALIBRATION_RULES;
  if (metrics.words < rules.minWords || metrics.battles < rules.minBattles) {
    return { ok: false, reason: 'not_enough_data', have: { words: metrics.words, battles: metrics.battles }, need: { words: rules.minWords, battles: rules.minBattles } };
  }
  const raw: CalibrationTarget = {
    grossWpm: metrics.grossWpm,
    errorRate: metrics.errorRate,
    digraphFactor: metrics.digraphFactor,
    restoreRate: metrics.restoreRate,
  };
  const { target, clamped } = prev ? limitUpdate(prev.target, raw, rules.maxUpdateRatio) : { target: raw, clamped: [] as Array<keyof CalibrationTarget> };
  const age = opts.age ?? 'standard';
  const level = nearestLevel(target.grossWpm, age);
  let bot = initialBotParams(target, prev);
  let check: CalibrationCheck | null = null;
  const iterations = opts.iterations ?? 3;
  for (let i = 0; i < iterations; i++) {
    const sim = simulateBot({ level, bot }, { seed: `${opts.seed ?? 'cal'}:${i}`, age });
    check = compareMetrics(target, sim, rules);
    if (check.ok) break;
    bot = adjust(bot, target, sim);
  }
  if (iterations > 0 && check && !check.ok) {
    const sim = simulateBot({ level, bot }, { seed: `${opts.seed ?? 'cal'}:final`, age });
    check = compareMetrics(target, sim, rules);
  }
  return {
    ok: true,
    profile: {
      version: CALIBRATION_PROFILE_VERSION,
      level,
      target,
      bot,
      samples: { words: metrics.words, battles: metrics.battles },
      updates: (prev?.updates ?? 0) + 1,
      updatedAtMs: opts.nowMs,
      clamped,
      check,
    },
  };
}

/** ±`ratio` cheklovi: har bir maqsad oldingisidan ko‘pi bilan shuncha siljiydi. */
export function limitUpdate(
  prev: CalibrationTarget,
  next: CalibrationTarget,
  ratio: number = CALIBRATION_RULES.maxUpdateRatio,
): { target: CalibrationTarget; clamped: Array<keyof CalibrationTarget> } {
  const clamped: Array<keyof CalibrationTarget> = [];
  const lim = (k: keyof CalibrationTarget, p: number | null, n: number | null, minStep: number): number | null => {
    if (n === null) return p;
    if (p === null) return n;
    const step = Math.max(Math.abs(p) * ratio, minStep);
    const v = Math.min(p + step, Math.max(p - step, n));
    if (v !== n) clamped.push(k);
    return v;
  };
  return {
    target: {
      grossWpm: lim('grossWpm', prev.grossWpm, next.grossWpm, 0)!,
      errorRate: lim('errorRate', prev.errorRate, next.errorRate, 0.02)!,
      digraphFactor: lim('digraphFactor', prev.digraphFactor, next.digraphFactor, 0),
      restoreRate: lim('restoreRate', prev.restoreRate, next.restoreRate, 0.1),
    },
    clamped,
  };
}

/** Kalibratsiya profilidan `createBotPlayer` parametrlari (bolalarda tezlik 3-daraja bilan cheklanadi). */
export function botOptionsFromCalibration(profile: BotCalibrationProfile, age: AgeMode = 'standard'): { level: BotLevel; profile: BotProfileOverride } {
  const kids = age === 'kids';
  const level = kids ? (Math.min(profile.level, KIDS_MAX_BOT_LEVEL) as BotLevel) : profile.level;
  const wpm = kids ? Math.min(profile.bot.wpm, BOT_LEVELS[KIDS_MAX_BOT_LEVEL].wpm) : profile.bot.wpm;
  return { level, profile: { ...profile.bot, wpm } };
}

/** Maqsad va haqiqiy ko‘rsatkichlarni mezonlar bilan solishtiradi. */
export function compareMetrics(
  target: CalibrationTarget,
  actual: PlayerTypingMetrics,
  rules: CalibrationRules = CALIBRATION_RULES,
): CalibrationCheck {
  const items: CalibrationCheckItem[] = [];
  const wpmDiff = target.grossWpm > 0 ? Math.abs(actual.grossWpm - target.grossWpm) / target.grossWpm : Infinity;
  items.push({ metric: 'wpm', target: target.grossWpm, actual: actual.grossWpm, diff: wpmDiff, tolerance: rules.wpmTolerance, ok: wpmDiff <= rules.wpmTolerance });

  const eDiff = Math.abs(actual.errorRate - target.errorRate);
  const eOk = eDiff * 100 <= rules.errorTolerancePp || eDiff <= rules.errorMaxStdErrors * actual.errorRateStdErr;
  items.push({ metric: 'errorRate', target: target.errorRate, actual: actual.errorRate, diff: eDiff, tolerance: rules.errorTolerancePp / 100, ok: eOk });

  if (target.digraphFactor === null || actual.digraphFactor === null) {
    items.push({ metric: 'digraph', target: target.digraphFactor, actual: actual.digraphFactor, diff: null, tolerance: rules.digraphTolerance, ok: true, skipped: 'no_samples' });
  } else {
    const d = Math.abs(actual.digraphFactor - target.digraphFactor);
    items.push({ metric: 'digraph', target: target.digraphFactor, actual: actual.digraphFactor, diff: d, tolerance: rules.digraphTolerance, ok: d <= rules.digraphTolerance });
  }

  if (target.restoreRate === null || actual.restoreRate === null) {
    items.push({ metric: 'restore', target: target.restoreRate, actual: actual.restoreRate, diff: null, tolerance: rules.restoreTolerance, ok: true, skipped: 'no_restore_opportunity' });
  } else {
    const d = Math.abs(actual.restoreRate - target.restoreRate);
    const se = Math.sqrt((target.restoreRate * (1 - target.restoreRate)) / Math.max(1, actual.restoreOpportunities));
    items.push({ metric: 'restore', target: target.restoreRate, actual: actual.restoreRate, diff: d, tolerance: rules.restoreTolerance, ok: d <= rules.restoreTolerance || d <= 2 * se });
  }
  return { ok: items.every((i) => i.ok), items };
}

// ───────────────────────────── simulyatsiya ─────────────────────────────

export interface SimulateOptions {
  seed: string | number;
  age?: AgeMode;
  /** Kamida shuncha so‘z yig‘ilguncha janglar davom etadi. Standart 180. */
  minWords?: number;
  maxBattles?: number;
  /** Raqib (skriptlangan, faqat hujum) tugma oralig‘i, ms. Standart 650. */
  opponentKeyMs?: number;
}

/** Kalibratsiyalangan botni bir necha jangda yurgizib, logini o‘yinchinikidek o‘lchaydi. */
export function simulateBot(
  cfg: { level: BotLevel; bot: BotProfileOverride },
  opts: SimulateOptions,
): PlayerTypingMetrics {
  const age = opts.age ?? 'standard';
  const minWords = opts.minWords ?? 180;
  const maxBattles = opts.maxBattles ?? 24;
  const logs: SessionLog[] = [];
  let words = 0;
  const oppWords = age === 'kids' ? ['bahor', 'yulduz', 'osmon', 'kapalak', 'olmaxon'] : ['kitob', 'maktab', 'daftar', 'quyosh', "o'qituvchi"];
  for (let b = 0; b < maxBattles && (words < minWords || logs.length < CALIBRATION_RULES.minBattles); b++) {
    const seed = `${opts.seed}:b${b}`;
    const bot = createBotPlayer({ id: 'bot', level: cfg.level, seed, age, profile: cfg.bot });
    const opp = new ScriptedTypist('opp', { keyMs: opts.opponentKeyMs ?? 650, startAtMs: 1500 });
    const r = runBattle({
      params: { matchId: `sim_${seed}`, arena: 'bot', ageMode: age, players: [{ id: 'opp', words: oppWords }, { id: 'bot', words: bot.words }], nowMs: 0, validate: false },
      agents: [opp, bot],
      maxMs: 5 * 60_000,
    });
    const log = buildSessionLog(r.events, 'bot');
    logs.push(log);
    words += log.wordsDone;
  }
  return summarizeSessionLogs(logs);
}

function nearestLevel(wpm: number, age: AgeMode): BotLevel {
  const levels = age === 'kids' ? ALL_BOT_LEVELS.filter((l) => l <= KIDS_MAX_BOT_LEVEL) : ALL_BOT_LEVELS;
  let best: BotLevel = levels[0]!;
  for (const l of levels) if (Math.abs(BOT_LEVELS[l].wpm - wpm) < Math.abs(BOT_LEVELS[best].wpm - wpm)) best = l;
  return best;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function initialBotParams(t: CalibrationTarget, prev: BotCalibrationProfile | null): BotCalibrationProfile['bot'] {
  // Oldingi profilning «maqsad → parametr» nisbatini saqlaymiz (yopiq sikl tezroq yaqinlashadi).
  const wpmGain = prev && prev.target.grossWpm > 0 ? prev.bot.wpm / prev.target.grossWpm : 1;
  const rr = t.restoreRate;
  return {
    wpm: clamp(t.grossWpm * wpmGain, 5, 200),
    wordErrorRate: clamp(t.errorRate, 0, 0.6),
    digraphFactor: clamp(t.digraphFactor ?? 1, 0.5, 3),
    restore: rr === null ? (prev?.bot.restore ?? 'never') : rr > 0 ? 'basic' : 'never',
    restoreChance: clamp(rr ?? prev?.bot.restoreChance ?? 0, 0, 1),
  };
}

function adjust(bot: BotCalibrationProfile['bot'], t: CalibrationTarget, sim: PlayerTypingMetrics): BotCalibrationProfile['bot'] {
  const wpm = sim.grossWpm > 0 ? bot.wpm * (t.grossWpm / sim.grossWpm) : bot.wpm;
  const wordErrorRate = bot.wordErrorRate + (t.errorRate - sim.errorRate);
  const digraphFactor = t.digraphFactor !== null && sim.digraphFactor !== null && sim.digraphFactor > 0 ? bot.digraphFactor * (t.digraphFactor / sim.digraphFactor) : bot.digraphFactor;
  const restoreChance = t.restoreRate !== null && sim.restoreRate !== null ? bot.restoreChance + (t.restoreRate - sim.restoreRate) : bot.restoreChance;
  return {
    wpm: clamp(wpm, 5, 200),
    wordErrorRate: clamp(wordErrorRate, 0, 0.6),
    digraphFactor: clamp(digraphFactor, 0.5, 3),
    restore: bot.restore,
    restoreChance: clamp(restoreChance, 0, 1),
  };
}

/** localStorage dan tiklashda profil tuzilishini tekshiradi. */
export function isBotCalibrationProfile(v: unknown): v is BotCalibrationProfile {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  const fin = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
  const t = o.target as Record<string, unknown> | undefined;
  const b = o.bot as Record<string, unknown> | undefined;
  return (
    o.version === CALIBRATION_PROFILE_VERSION &&
    typeof o.level === 'number' &&
    (ALL_BOT_LEVELS as readonly number[]).includes(o.level) &&
    !!t &&
    fin(t.grossWpm) &&
    fin(t.errorRate) &&
    (t.digraphFactor === null || fin(t.digraphFactor)) &&
    (t.restoreRate === null || fin(t.restoreRate)) &&
    !!b &&
    fin(b.wpm) &&
    (b.wpm as number) > 0 &&
    fin(b.wordErrorRate) &&
    (b.wordErrorRate as number) >= 0 &&
    (b.wordErrorRate as number) <= 1 &&
    fin(b.digraphFactor) &&
    fin(b.restoreChance) &&
    ['never', 'rare', 'basic', 'smart'].includes(b.restore as string) &&
    fin(o.updates) &&
    fin(o.updatedAtMs) &&
    typeof o.samples === 'object' &&
    o.samples !== null &&
    Array.isArray(o.clamped)
  );
}
