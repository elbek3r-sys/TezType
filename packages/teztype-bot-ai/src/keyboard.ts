/**
 * Odamsimon xato: kutilgan tugmaga QWERTY da qo‘shni tugma bosiladi.
 */

const ROWS = ['qwertyuiop', "asdfghjkl;'", 'zxcvbnm,./'];

const NEIGHBORS: Record<string, string[]> = (() => {
  const pos = new Map<string, [number, number]>();
  ROWS.forEach((row, r) => [...row].forEach((ch, c) => pos.set(ch, [r, c])));
  const out: Record<string, string[]> = {};
  for (const [ch, [r, c]] of pos) {
    const n: string[] = [];
    for (const [ch2, [r2, c2]] of pos) {
      if (ch2 === ch) continue;
      // Qator siljishi (~0.5 tugma) hisobga olingan qo‘shnilik.
      const dx = c2 + r2 * 0.5 - (c + r * 0.5);
      if (Math.abs(r2 - r) <= 1 && Math.abs(dx) <= 1.01) n.push(ch2);
    }
    out[ch] = n;
  }
  return out;
})();

/** Kutilgan belgi uchun xato tugma (kutilgandan farqli, harf yoki tinish belgisi). */
export function wrongKeyFor(expected: string, pick: <T>(xs: readonly T[]) => T): string {
  const isApostrophe = expected === "'";
  const base = NEIGHBORS[expected] ?? NEIGHBORS['a']!;
  // Apostrof variantlari kanonik belgiga teng bo‘ladi — ularni xato sifatida bosmaymiz.
  const options = base.filter((k) => k !== expected && k !== "'" && (isApostrophe || /[a-z;]/.test(k)));
  return pick(options.length > 0 ? options : ['q']);
}

export function neighborsOf(ch: string): readonly string[] {
  return NEIGHBORS[ch] ?? [];
}
