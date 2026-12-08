/**
 * Statistika: darslar va janglar tarixi, tugmalar bo‘yicha xatolar, eng yaxshi
 * natijalar. Sof funksiyalar; holat profil ichida saqlanadi.
 */

import type { ArenaType, PlayerSummary } from '@teztype/core';

export interface SessionRecord {
  kind: 'lesson' | 'battle';
  atMs: number;
  wpm: number;
  accuracy: number;
  durationMs: number;
  stage?: number;
  arena?: ArenaType;
  /** `null` — durang. */
  won?: boolean | null;
}

export interface StatsState {
  history: SessionRecord[];
  /** Kutilgan tugma → xatolar soni. */
  keyErrors: Record<string, number>;
  totals: { lessons: number; battles: number; wins: number; losses: number; draws: number; keystrokes: number };
  best: { wpm: number; accuracy: number };
}

export const HISTORY_LIMIT = 200;
/** Server qoidasi bilan bir xil: ≥250 WPM natija qabul qilinmaydi (anti-cheat). */
export const MAX_PLAUSIBLE_WPM = 250;

export function emptyStats(): StatsState {
  return { history: [], keyErrors: {}, totals: { lessons: 0, battles: 0, wins: 0, losses: 0, draws: 0, keystrokes: 0 }, best: { wpm: 0, accuracy: 0 } };
}

const round1 = (x: number) => Math.round(x * 10) / 10;

function push(s: StatsState, r: SessionRecord): SessionRecord[] {
  const h = [...s.history, r];
  return h.length > HISTORY_LIMIT ? h.slice(h.length - HISTORY_LIMIT) : h;
}

function mergeErrors(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = (out[k] ?? 0) + v;
  return out;
}

export interface LessonOutcome {
  stage: number;
  wpm: number;
  accuracy: number;
  durationMs: number;
  keystrokes: number;
  errorKeys: Record<string, number>;
}

export function addLessonResult(s: StatsState, r: LessonOutcome, atMs: number): StatsState {
  if (!(r.wpm < MAX_PLAUSIBLE_WPM)) return s;
  return {
    history: push(s, { kind: 'lesson', atMs, wpm: round1(r.wpm), accuracy: round1(r.accuracy), durationMs: r.durationMs, stage: r.stage }),
    keyErrors: mergeErrors(s.keyErrors, r.errorKeys),
    totals: { ...s.totals, lessons: s.totals.lessons + 1, keystrokes: s.totals.keystrokes + r.keystrokes },
    best: { wpm: Math.max(s.best.wpm, round1(r.wpm)), accuracy: Math.max(s.best.accuracy, round1(r.accuracy)) },
  };
}

export function addBattleResult(s: StatsState, me: PlayerSummary, won: boolean | null, arena: ArenaType, durationMs: number, atMs: number): StatsState {
  if (!(me.grossWpm < MAX_PLAUSIBLE_WPM)) return s;
  const t = s.totals;
  return {
    history: push(s, { kind: 'battle', atMs, wpm: round1(me.netWpm), accuracy: round1(me.accuracy), durationMs, arena, won }),
    keyErrors: mergeErrors(s.keyErrors, me.errorKeys),
    totals: {
      ...t,
      battles: t.battles + 1,
      wins: t.wins + (won === true ? 1 : 0),
      losses: t.losses + (won === false ? 1 : 0),
      draws: t.draws + (won === null ? 1 : 0),
      keystrokes: t.keystrokes + me.keystrokes,
    },
    best: { wpm: Math.max(s.best.wpm, round1(me.netWpm)), accuracy: me.keystrokes >= 20 ? Math.max(s.best.accuracy, round1(me.accuracy)) : s.best.accuracy },
  };
}

export interface StatsSummary {
  recentWpm: number;
  recentAccuracy: number;
  sessions7d: number;
  weakKeys: { key: string; errors: number }[];
  winRate: number | null;
}

const DAY = 86_400_000;

export function summarizeStats(s: StatsState, nowMs: number): StatsSummary {
  const recent = s.history.slice(-10);
  const avg = (f: (r: SessionRecord) => number) => (recent.length === 0 ? 0 : round1(recent.reduce((a, r) => a + f(r), 0) / recent.length));
  const decided = s.totals.wins + s.totals.losses;
  return {
    recentWpm: avg((r) => r.wpm),
    recentAccuracy: avg((r) => r.accuracy),
    sessions7d: s.history.filter((r) => r.atMs >= nowMs - 7 * DAY).length,
    weakKeys: Object.entries(s.keyErrors)
      .map(([key, errors]) => ({ key, errors }))
      .sort((a, b) => b.errors - a.errors || a.key.localeCompare(b.key))
      .slice(0, 5),
    winRate: decided === 0 ? null : Math.round((s.totals.wins / decided) * 100),
  };
}

const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** localStorage dan kelgan qiymatni tekshirib tozalaydi; yaroqsiz qismlar tashlanadi. */
export function sanitizeStats(v: unknown): StatsState | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const base = emptyStats();
  const history = Array.isArray(o.history)
    ? (o.history as unknown[]).filter((r): r is SessionRecord => {
        if (typeof r !== 'object' || r === null) return false;
        const x = r as Record<string, unknown>;
        return (x.kind === 'lesson' || x.kind === 'battle') && fin(x.atMs) && fin(x.wpm) && fin(x.accuracy) && fin(x.durationMs);
      }).slice(-HISTORY_LIMIT)
    : [];
  const keyErrors: Record<string, number> = {};
  if (typeof o.keyErrors === 'object' && o.keyErrors !== null) {
    for (const [k, n] of Object.entries(o.keyErrors as Record<string, unknown>)) if (k.length <= 2 && fin(n) && n >= 0) keyErrors[k] = n;
  }
  const t = (typeof o.totals === 'object' && o.totals !== null ? o.totals : {}) as Record<string, unknown>;
  const totals = { ...base.totals };
  for (const k of Object.keys(totals) as Array<keyof StatsState['totals']>) if (fin(t[k]) && (t[k] as number) >= 0) totals[k] = t[k] as number;
  const b = (typeof o.best === 'object' && o.best !== null ? o.best : {}) as Record<string, unknown>;
  return { history, keyErrors, totals, best: { wpm: fin(b.wpm) ? b.wpm : 0, accuracy: fin(b.accuracy) ? b.accuracy : 0 } };
}
