/**
 * Deterministik tasodifiy sonlar generatori (seed → bir xil ketma-ketlik).
 * Math.random ishlatilmaydi: brauzer va serverda natija 100% bir xil.
 */

export type Seed = number | string;

/** Seed (son yoki satr) → 32-bitli boshlang‘ich qiymat (cyrb53 xeshi asosida). */
export function hashSeed(seed: Seed): number {
  const str = typeof seed === 'number' ? `n:${Number.isFinite(seed) ? seed : String(seed)}` : `s:${seed}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h1 ^ h2) >>> 0;
}

export interface Rng {
  /** [0, 1) oralig‘ida son. */
  next(): number;
  /** [min, max] oralig‘ida butun son (ikkala chegara kiradi). */
  int(min: number, max: number): number;
  pick<T>(list: readonly T[]): T;
  /** Yangi aralashtirilgan massiv (Fisher–Yates). */
  shuffle<T>(list: readonly T[]): T[];
}

/** mulberry32 asosidagi generator. */
export function createRng(seed: Seed): Rng {
  let a = hashSeed(seed);
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return {
    next,
    int,
    pick: <T>(list: readonly T[]): T => {
      if (list.length === 0) throw new Error('Bo‘sh ro‘yxatdan tanlab bo‘lmaydi.');
      return list[int(0, list.length - 1)]!;
    },
    shuffle: <T>(list: readonly T[]): T[] => {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(0, i);
        [out[i], out[j]] = [out[j]!, out[i]!];
      }
      return out;
    },
  };
}
