/**
 * So‘zlar o‘xshashligi: Damerau–Levenshtein (optimal string alignment)
 * masofasi — kod nuqtalari bo‘yicha.
 */

import type { LifeWordRules } from './config.js';

/** Ikki satr orasidagi tahrir masofasi (qo‘shish, o‘chirish, almashtirish, qo‘shni o‘rin almashuvi). */
export function editDistance(a: string, b: string): number {
  const s = [...a];
  const t = [...b];
  const n = s.length;
  const m = t.length;
  if (n === 0) return m;
  if (m === 0) return n;
  let prev2: number[] = new Array<number>(m + 1).fill(0);
  let prev: number[] = Array.from({ length: m + 1 }, (_, j) => j);
  let cur: number[] = new Array<number>(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    cur[0] = i;
    for (let j = 1; j <= m; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1]) v = Math.min(v, prev2[j - 2]! + 1);
      cur[j] = v;
    }
    [prev2, prev, cur] = [prev, cur, prev2];
  }
  return prev[m]!;
}

export type SimilarityReason = 'edit_distance' | 'prefix';

/** Ikki kanonik so‘z jon so‘zlari qoidasiga ko‘ra «o‘xshash»mi. Teng so‘zlar bu yerda hisobga olinmaydi. */
export function similarityReason(a: string, b: string, rules: LifeWordRules['similarity']): SimilarityReason | null {
  if (a === b || a.length === 0 || b.length === 0) return null;
  if (rules.forbidPrefix && (a.startsWith(b) || b.startsWith(a))) return 'prefix';
  if (rules.maxEditDistance > 0 && Math.abs([...a].length - [...b].length) <= rules.maxEditDistance) {
    if (editDistance(a, b) <= rules.maxEditDistance) return 'edit_distance';
  }
  return null;
}
