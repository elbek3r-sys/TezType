/**
 * O‘zbek birikmalari: oʻ, gʻ, sh, ch, ng — har biri 2 tugma (kanonik apostrof `'`).
 * Kalibratsiya birikma ichidagi (birinchi → ikkinchi tugma) oraliqni alohida o‘lchaydi.
 */

export const DIGRAPHS = ["o'", "g'", 'sh', 'ch', 'ng'] as const;
export type Digraph = (typeof DIGRAPHS)[number];

const SET: ReadonlySet<string> = new Set(DIGRAPHS);

/** `prev` + `cur` kanonik belgilar birikma hosil qiladimi (`cur` — ikkinchi tugma). */
export function isDigraphPair(prev: string, cur: string): boolean {
  return SET.has(prev + cur);
}

/** So‘zdagi birikmalar soni (kanonik shakl). Masalan, `o'qituvchi` → 2 (oʻ, ch). */
export function countDigraphs(word: string): number {
  const chars = [...word];
  let n = 0;
  for (let i = 1; i < chars.length; i++) if (isDigraphPair(chars[i - 1]!, chars[i]!)) n++;
  return n;
}
