/**
 * Tezlik testi (Monkeytype/10FastFingers uslubidagi erkin test) — sof holat mashinasi.
 *
 * Raqobatchilardan olingan g‘oyalar (docs/raqobatchilar-tahlili.md):
 *  - vaqt (15/30/60 s) va so‘z soni (10/25/50) rejimlari;
 *  - Backspace bilan joriy so‘zni tuzatish, bo‘shliq — keyingi so‘z;
 *  - natijada sof va yalpi WPM, aniqlik, barqarorlik (consistency), soniyama-soniya grafik;
 *  - Keybr kabi «zaif harflar» rejimi: eng ko‘p xato qilingan harflar bor so‘zlar.
 *
 * Yadro qoidalari: katta-kichik harf farqlanmaydi, apostrof variantlari bitta `'`.
 * So‘zlar lug‘atdan (qora ro‘yxat filtrlangan, bolalarga faqat bolalar to‘plami).
 */

import { createRng, getDefaultLexicon, normalizeKey, toDisplay, type AgeGroup, type Lexicon, type WordEntry } from '@teztype/dictionary';
import { MAX_PLAUSIBLE_WPM } from './stats';

export type TestMode = { kind: 'time'; seconds: number } | { kind: 'words'; count: number };
export type TestSource = 'common' | 'weak';

export const TIME_OPTIONS = [15, 30, 60] as const;
export const WORD_OPTIONS = [10, 25, 50] as const;
export const DEFAULT_TEST_MODE: TestMode = { kind: 'time', seconds: 30 };

export function modeKey(mode: TestMode, source: TestSource = 'common'): string {
  const base = mode.kind === 'time' ? `time:${mode.seconds}` : `words:${mode.count}`;
  return source === 'weak' ? `${base}:weak` : base;
}

export function modeLabel(key: string): string {
  const [kind, n, weak] = key.split(':');
  const base = kind === 'time' ? `${n} soniya` : `${n} soʻz`;
  return weak ? `${base}, zaif harflar` : base;
}

export interface WordResult {
  /** Yozilgan (kanonik) matn. */
  typed: string;
  correct: boolean;
}

export interface TestState {
  mode: TestMode;
  source: TestSource;
  /** Kanonik so‘zlar (kichik harf, apostrof = '). */
  words: string[];
  /** Ekranda ko‘rinadigan so‘zlar (oʻ, gʻ, ʼ). */
  displayWords: string[];
  /** Zaif harflar rejimida tanlangan harflar. */
  focusKeys: string[];
  wordIdx: number;
  input: string;
  done: WordResult[];
  keystrokes: number;
  correctKeys: number;
  /** To‘g‘ri yakunlangan so‘zlar belgilari (+ bo‘shliqlar) — sof WPM uchun. */
  correctChars: number;
  extraChars: number;
  missedChars: number;
  errorKeys: Record<string, number>;
  /** Har soniyadagi bosishlar va to‘g‘ri bosishlar (grafik, barqarorlik). */
  perSecond: { keys: number; correct: number; errors: number }[];
  startedAtMs: number | null;
  finishedAtMs: number | null;
}

/** Oddiy rejim uchun qisqa so‘zlar havzasi (Monkeytype «english 200» ga o‘xshash). */
export function commonPool(ageGroup: AgeGroup, lexicon: Lexicon = getDefaultLexicon()): WordEntry[] {
  const short = lexicon.query({ ageGroup, maxLength: 8 });
  return short.length >= 20 ? short : lexicon.query({ ageGroup });
}

/** Zaif harflar havzasi: shu harflardan kamida bittasi bor so‘zlar. */
export function weakPool(ageGroup: AgeGroup, keys: readonly string[], lexicon: Lexicon = getDefaultLexicon()): WordEntry[] {
  const chars = keys.filter((k) => /^[a-z']$/.test(k)).join('');
  if (!chars) return [];
  return lexicon.query({ ageGroup, someChars: chars });
}

export interface CreateTestOptions {
  mode: TestMode;
  source?: TestSource;
  ageGroup: AgeGroup;
  seed: string | number;
  /** Zaif harflar (statistikadan), `source: 'weak'` uchun. */
  weakKeys?: readonly string[];
  lexicon?: Lexicon;
}

export function createTest(opts: CreateTestOptions): TestState {
  const rng = createRng(opts.seed);
  const lexicon = opts.lexicon ?? getDefaultLexicon();
  let source: TestSource = opts.source ?? 'common';
  let focusKeys: string[] = [];
  let pool: WordEntry[] = [];
  if (source === 'weak') {
    focusKeys = (opts.weakKeys ?? []).filter((k) => /^[a-z']$/.test(k)).slice(0, 3);
    pool = weakPool(opts.ageGroup, focusKeys, lexicon);
    if (pool.length < 8) {
      source = 'common';
      focusKeys = [];
    }
  }
  if (source === 'common') pool = commonPool(opts.ageGroup, lexicon);
  // Vaqt rejimida yetarlicha so‘z (240 WPM × 60 s ham tugamasin).
  const n = opts.mode.kind === 'words' ? opts.mode.count : Math.max(60, Math.ceil(opts.mode.seconds * 4.5));
  const words: string[] = [];
  let bag: WordEntry[] = [];
  while (words.length < n && pool.length > 0) {
    if (bag.length === 0) bag = rng.shuffle(pool);
    const w = bag.pop()!.word;
    if (w !== words[words.length - 1]) words.push(w);
  }
  return {
    mode: opts.mode,
    source,
    words,
    displayWords: words.map((w) => toDisplay(w)),
    focusKeys,
    wordIdx: 0,
    input: '',
    done: [],
    keystrokes: 0,
    correctKeys: 0,
    correctChars: 0,
    extraChars: 0,
    missedChars: 0,
    errorKeys: {},
    perSecond: [],
    startedAtMs: null,
    finishedAtMs: null,
  };
}

function bump(s: TestState, nowMs: number, ok: boolean): TestState['perSecond'] {
  const sec = Math.max(0, Math.floor((nowMs - (s.startedAtMs ?? nowMs)) / 1000));
  const out = s.perSecond.slice();
  while (out.length <= sec) out.push({ keys: 0, correct: 0, errors: 0 });
  const b = out[sec]!;
  out[sec] = { keys: b.keys + 1, correct: b.correct + (ok ? 1 : 0), errors: b.errors + (ok ? 0 : 1) };
  return out;
}

export function timeLeftMs(s: TestState, nowMs: number): number | null {
  if (s.mode.kind !== 'time') return null;
  if (s.startedAtMs === null) return s.mode.seconds * 1000;
  return Math.max(0, s.startedAtMs + s.mode.seconds * 1000 - (s.finishedAtMs ?? nowMs));
}

function finish(s: TestState, nowMs: number): TestState {
  return { ...s, finishedAtMs: nowMs };
}

/** Vaqt tugaganini tekshiradi (komponent taymeridan chaqiriladi). */
export function testTick(s: TestState, nowMs: number): TestState {
  if (s.finishedAtMs !== null || s.startedAtMs === null || s.mode.kind !== 'time') return s;
  const end = s.startedAtMs + s.mode.seconds * 1000;
  return nowMs >= end ? finish(s, end) : s;
}

/** Bitta belgi (harf, apostrof yoki bo‘shliq). */
export function testKey(s: TestState, key: string, nowMs: number): TestState {
  if (s.finishedAtMs !== null) return s;
  const ticked = testTick(s, nowMs);
  if (ticked !== s) return ticked;
  const target = s.words[s.wordIdx];
  if (target === undefined) return s;
  const startedAtMs = s.startedAtMs ?? nowMs;
  const base = { ...s, startedAtMs };

  if (key === ' ') {
    if (s.input.length === 0) return s; // bo‘sh so‘zda bo‘shliq e’tiborsiz (Monkeytype kabi)
    const correct = s.input === target;
    const missed = Math.max(0, target.length - s.input.length);
    const errorKeys = { ...s.errorKeys };
    for (let i = s.input.length; i < target.length; i++) errorKeys[target[i]!] = (errorKeys[target[i]!] ?? 0) + 1;
    const next: TestState = {
      ...base,
      done: [...s.done, { typed: s.input, correct }],
      wordIdx: s.wordIdx + 1,
      input: '',
      keystrokes: s.keystrokes + 1,
      correctKeys: s.correctKeys + (correct ? 1 : 0),
      // Bo‘shliq ham belgi: to‘g‘ri so‘z + bo‘shliq sof WPM ga kiradi.
      correctChars: s.correctChars + (correct ? target.length + 1 : 0),
      missedChars: s.missedChars + missed,
      errorKeys,
      perSecond: bump(base, nowMs, correct),
    };
    return next.wordIdx >= s.words.length ? finish(next, nowMs) : next;
  }

  const typed = normalizeKey(key);
  if (typed === null || typed === ' ') return s;
  const pos = s.input.length;
  const expected = target[pos];
  const ok = expected !== undefined && typed === expected;
  const errorKeys = ok || expected === undefined ? s.errorKeys : { ...s.errorKeys, [expected]: (s.errorKeys[expected] ?? 0) + 1 };
  const input = s.input + typed;
  let next: TestState = {
    ...base,
    input,
    keystrokes: s.keystrokes + 1,
    correctKeys: s.correctKeys + (ok ? 1 : 0),
    extraChars: s.extraChars + (expected === undefined ? 1 : 0),
    errorKeys,
    perSecond: bump(base, nowMs, ok),
  };
  // Oxirgi so‘z to‘g‘ri yozilsa — bo‘shliqsiz yakun (so‘z rejimi yoki so‘zlar tugaganda).
  if (s.wordIdx === s.words.length - 1 && input === target) {
    next = { ...next, done: [...s.done, { typed: input, correct: true }], wordIdx: s.wordIdx + 1, input: '', correctChars: s.correctChars + target.length };
    next = finish(next, nowMs);
  }
  return next;
}

/** Backspace: joriy so‘zdagi oxirgi belgini o‘chiradi. `word` — butun so‘zni (Ctrl+Backspace). */
export function testBackspace(s: TestState, word = false): TestState {
  if (s.finishedAtMs !== null || s.input.length === 0) return s;
  return { ...s, input: word ? '' : s.input.slice(0, -1) };
}

export interface TestResult {
  mode: string;
  /** Sof WPM: to‘g‘ri so‘zlar belgilari / 5 / daqiqa. */
  wpm: number;
  /** Yalpi WPM: barcha bosishlar / 5 / daqiqa. */
  rawWpm: number;
  accuracy: number;
  /** 0–100: soniyalik tezlik qanchalik bir tekis (100 — mutlaqo bir xil). */
  consistency: number;
  durationMs: number;
  keystrokes: number;
  correctWords: number;
  wrongWords: number;
  extraChars: number;
  missedChars: number;
  errorKeys: Record<string, number>;
  /** Soniyama-soniya: yalpi WPM va o‘sha soniyagacha jamlangan sof WPM, xatolar. */
  timeline: { second: number; raw: number; net: number; errors: number }[];
  suspicious: boolean;
}

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Monkeytype ham ishlatadigan g‘oya: 1 − variatsiya koeffitsiyenti, 0–100 ga siqilgan. */
export function consistencyOf(values: readonly number[]): number {
  if (values.length < 2) return 100;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (mean <= 0) return 0;
  const sd = Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / values.length);
  return r1(Math.max(0, Math.min(100, 100 * (1 - sd / mean))));
}

export function testResult(s: TestState, nowMs: number = s.finishedAtMs ?? s.startedAtMs ?? 0): TestResult {
  const end = s.finishedAtMs ?? nowMs;
  const durationMs = s.startedAtMs === null ? 0 : Math.max(0, end - s.startedAtMs);
  const minutes = durationMs / 60_000;
  const wpm = minutes > 0 ? s.correctChars / 5 / minutes : 0;
  const rawWpm = minutes > 0 ? s.keystrokes / 5 / minutes : 0;
  const accuracy = s.keystrokes === 0 ? 0 : (s.correctKeys / s.keystrokes) * 100;
  // Oxirgi to‘liq bo‘lmagan soniya grafikni buzmasin.
  const fullSeconds = Math.max(1, Math.floor(durationMs / 1000));
  const secs = s.perSecond.slice(0, fullSeconds);
  while (secs.length < fullSeconds) secs.push({ keys: 0, correct: 0, errors: 0 });
  let cum = 0;
  const timeline = secs.map((b, i) => {
    cum += b.correct;
    return { second: i + 1, raw: r1((b.keys / 5) * 60), net: r1(cum / 5 / ((i + 1) / 60)), errors: b.errors };
  });
  return {
    mode: modeKey(s.mode, s.source),
    wpm: r1(wpm),
    rawWpm: r1(rawWpm),
    accuracy: r1(accuracy),
    consistency: consistencyOf(timeline.map((t) => t.raw)),
    durationMs,
    keystrokes: s.keystrokes,
    correctWords: s.done.filter((w) => w.correct).length,
    wrongWords: s.done.filter((w) => !w.correct).length,
    extraChars: s.extraChars,
    missedChars: s.missedChars,
    errorKeys: s.errorKeys,
    timeline,
    suspicious: rawWpm >= MAX_PLAUSIBLE_WPM,
  };
}

/** Joriy so‘zning har bir belgisi holati (UI uchun). */
export function wordView(s: TestState, idx: number): { ch: string; state: 'ok' | 'err' | 'extra' | 'todo' | 'missed' }[] {
  const target = s.displayWords[idx] ?? '';
  const canon = s.words[idx] ?? '';
  const typed = idx < s.wordIdx ? (s.done[idx]?.typed ?? '') : idx === s.wordIdx ? s.input : '';
  const past = idx < s.wordIdx;
  // Ekran so‘zi (oʻ → o + ʻ) bilan kanonik so‘z belgilari soni bir xil (apostrof 1 belgi).
  const disp = [...target];
  const out: { ch: string; state: 'ok' | 'err' | 'extra' | 'todo' | 'missed' }[] = disp.map((ch, i) => {
    if (i < typed.length) return { ch, state: typed[i] === canon[i] ? 'ok' : 'err' };
    return { ch, state: past ? 'missed' : 'todo' };
  });
  for (let i = canon.length; i < typed.length; i++) out.push({ ch: typed[i] === "'" ? 'ʼ' : typed[i]!, state: 'extra' });
  return out;
}
