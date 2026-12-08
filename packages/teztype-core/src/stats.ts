/**
 * Hisoblash formulalari (hujjat 8.6).
 */

import type { PlayerState, PlayerStats, PlayerSummary } from './types.js';

const round2 = (x: number) => Math.round(x * 100) / 100;

/** Aniqlik (%) = to‘g‘ri bosilgan ÷ jami bosilgan × 100. Tugma bosilmagan bo‘lsa 0. */
export function accuracyPercent(stats: Pick<PlayerStats, 'correct' | 'keystrokes'>): number {
  return stats.keystrokes === 0 ? 0 : (stats.correct / stats.keystrokes) * 100;
}

/**
 * Aniqlikni yaxlitlashsiz, aniq solishtirish (kasrlarni ko‘paytirib).
 * Musbat — `a` yaxshiroq, manfiy — `b`, 0 — teng.
 */
export function compareAccuracy(
  a: Pick<PlayerStats, 'correct' | 'keystrokes'>,
  b: Pick<PlayerStats, 'correct' | 'keystrokes'>,
): number {
  const an = a.keystrokes === 0 ? 0 : a.correct;
  const ad = a.keystrokes === 0 ? 1 : a.keystrokes;
  const bn = b.keystrokes === 0 ? 0 : b.correct;
  const bd = b.keystrokes === 0 ? 1 : b.keystrokes;
  return an * bd - bn * ad;
}

/** Yalpi WPM = (jami bosilgan ÷ 5) ÷ daqiqa. */
export function grossWpm(keystrokes: number, elapsedMs: number): number {
  return elapsedMs <= 0 ? 0 : keystrokes / 5 / (elapsedMs / 60_000);
}

/** Sof WPM = (xatosiz tugatilgan so‘zlardagi belgilar ÷ 5) ÷ daqiqa. */
export function netWpm(netChars: number, elapsedMs: number): number {
  return elapsedMs <= 0 ? 0 : netChars / 5 / (elapsedMs / 60_000);
}

/** Tirik so‘zlar + qolgan qatlamlar (vaqt tugaganda solishtiriladi). */
export function battleScore(p: PlayerState): { aliveWords: number; layersLeft: number; score: number } {
  const alive = p.words.filter((w) => !w.lost);
  const layersLeft = alive.reduce((s, w) => s + w.layers, 0);
  return { aliveWords: alive.length, layersLeft, score: alive.length + layersLeft };
}

export function summarizePlayer(p: PlayerState, endedAtMs: number): PlayerSummary {
  const elapsed = p.stats.firstKeyAtMs === null ? 0 : endedAtMs - p.stats.firstKeyAtMs;
  const { aliveWords, layersLeft, score } = battleScore(p);
  return {
    playerId: p.id,
    aliveWords,
    layersLeft,
    score,
    accuracy: round2(accuracyPercent(p.stats)),
    grossWpm: round2(grossWpm(p.stats.keystrokes, elapsed)),
    netWpm: round2(netWpm(p.stats.netChars, elapsed)),
    keystrokes: p.stats.keystrokes,
    correct: p.stats.correct,
    errors: p.stats.errors,
    wordsCompleted: p.stats.wordsCompleted,
    layersRestored: p.layersRestored,
    errorKeys: { ...p.stats.errorKeys },
  };
}
