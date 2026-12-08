/**
 * Dars (1–9 bosqich) yozish sessiyasi — sof holat mashinasi.
 *
 * - Matn `@teztype/dictionary` `generateExercise` dan (seed bilan takrorlanadi).
 * - Taqqoslash yadro qoidasi bilan: apostrof variantlari (‘ ’ ʻ ʼ ` ´) bitta
 *   kanonik `'` ga, katta-kichik harf farqlanmaydi. oʻ = o + ' (2 tugma).
 * - Darsda xato tugma kursorni siljitmaydi (to‘g‘ri tugmani topish o‘rgatiladi).
 * - Natija: yalpi/sof WPM, aniqlik, bosqich sharti (`STAGES[n].pass`) va yulduzlar.
 */

import {
  DISPLAY_OKINA,
  DISPLAY_TUTUQ,
  generateExercise,
  keyInfo,
  normalizeKey,
  STAGES,
  type AgeGroup,
  type Exercise,
  type KeyInfo,
  type LessonStage,
} from '@teztype/dictionary';
import { MAX_PLAUSIBLE_WPM, type LessonOutcome } from './stats';

export interface DrillState {
  stage: LessonStage;
  exercise: Exercise;
  /** Kanonik matn: bandlar bo‘shliq bilan. */
  target: string[];
  /** Har bir kanonik belgi uchun ekran belgisi. */
  display: string[];
  pos: number;
  /** Har bir pozitsiyada xato bo‘lganmi (rang uchun). */
  missed: boolean[];
  keystrokes: number;
  correct: number;
  errors: number;
  errorKeys: Record<string, number>;
  startedAtMs: number | null;
  finishedAtMs: number | null;
  lastKeyOk: boolean | null;
}

export function displayChars(canonical: readonly string[]): string[] {
  return canonical.map((c, i) => {
    if (c !== "'") return c;
    const prev = (canonical[i - 1] ?? '').toLowerCase();
    return prev === 'o' || prev === 'g' ? DISPLAY_OKINA : DISPLAY_TUTUQ;
  });
}

export function createDrill(stage: LessonStage, opts: { seed: string | number; ageGroup: AgeGroup; count?: number }): DrillState {
  const exercise = generateExercise(stage, { seed: opts.seed, ageGroup: opts.ageGroup, ...(opts.count ? { count: opts.count } : {}) });
  const target = [...exercise.items.map((i) => i.text).join(' ')];
  return {
    stage,
    exercise,
    target,
    display: displayChars(target),
    pos: 0,
    missed: target.map(() => false),
    keystrokes: 0,
    correct: 0,
    errors: 0,
    errorKeys: {},
    startedAtMs: null,
    finishedAtMs: null,
    lastKeyOk: null,
  };
}

/** Bosiladigan belgi uchun normalizatsiya (bo‘shliq ham qabul qilinadi). */
function norm(ch: string): string | null {
  if (ch === ' ') return ' ';
  return normalizeKey(ch);
}

/** Bitta tugma. Bir belgidan ko‘p `key` (paste, «Shift», «Enter») e’tiborsiz qoldiriladi. */
export function drillKey(s: DrillState, key: string, nowMs: number): DrillState {
  if (s.finishedAtMs !== null || [...key].length !== 1) return s;
  const expected = s.target[s.pos];
  if (expected === undefined) return s;
  const typed = norm(key);
  if (typed === null) return s;
  const ok = typed === norm(expected);
  const startedAtMs = s.startedAtMs ?? nowMs;
  if (!ok) {
    const k = expected.toLowerCase();
    const missed = [...s.missed];
    missed[s.pos] = true;
    return { ...s, startedAtMs, keystrokes: s.keystrokes + 1, errors: s.errors + 1, errorKeys: { ...s.errorKeys, [k]: (s.errorKeys[k] ?? 0) + 1 }, missed, lastKeyOk: false };
  }
  const pos = s.pos + 1;
  return {
    ...s,
    startedAtMs,
    pos,
    keystrokes: s.keystrokes + 1,
    correct: s.correct + 1,
    lastKeyOk: true,
    finishedAtMs: pos >= s.target.length ? nowMs : null,
  };
}

export interface DrillResult extends LessonOutcome {
  grossWpm: number;
  passed: boolean;
  stars: 0 | 1 | 2 | 3;
  /** ≥250 WPM — g‘ayritabiiy, natija saqlanmaydi. */
  suspicious: boolean;
}

export function drillResult(s: DrillState, nowMs: number = s.finishedAtMs ?? s.startedAtMs ?? 0): DrillResult {
  const end = s.finishedAtMs ?? nowMs;
  const durationMs = s.startedAtMs === null ? 0 : Math.max(0, end - s.startedAtMs);
  const minutes = durationMs / 60_000;
  const wpm = minutes > 0 ? s.correct / 5 / minutes : 0;
  const grossWpm = minutes > 0 ? s.keystrokes / 5 / minutes : 0;
  const accuracy = s.keystrokes === 0 ? 0 : (s.correct / s.keystrokes) * 100;
  const pass = STAGES[s.stage].pass;
  const suspicious = grossWpm >= MAX_PLAUSIBLE_WPM;
  const passed = !suspicious && s.finishedAtMs !== null && accuracy >= pass.minAccuracy && wpm >= (pass.minWpm ?? 0);
  let stars: DrillResult['stars'] = 0;
  if (passed) {
    stars = 1;
    if (accuracy >= pass.minAccuracy + 2 && wpm >= (pass.minWpm ?? 0) + 5) stars = 2;
    if (accuracy >= 99 && wpm >= (pass.minWpm ?? 0) + 15) stars = 3;
  }
  return { stage: s.stage, wpm, grossWpm, accuracy, durationMs, keystrokes: s.keystrokes, errorKeys: s.errorKeys, passed, stars, suspicious };
}

/** Keyingi bosiladigan tugma (virtual klaviatura yoritishi uchun). */
export function nextKeyInfo(s: DrillState): KeyInfo | undefined {
  const ch = s.target[s.pos];
  return ch === undefined ? undefined : keyInfo(ch);
}

export function progress(s: DrillState): number {
  return s.target.length === 0 ? 1 : s.pos / s.target.length;
}
