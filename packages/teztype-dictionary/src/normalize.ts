/**
 * O‘zbek lotin matni normalizatsiyasi va tugma/harf sanash.
 *
 * `normalizeText`, `normalizeKey`, `isSameText`, `toDisplay`,
 * `splitUzbekLetters`, `wordLength` — @teztype/core dagi funksiyalar bilan
 * AYNAN bir xil algoritm (test/compat.test.ts da minglab tasodifiy satrlarda
 * yadroning o‘zi bilan solishtiriladi). Paket yadroga bog‘liq emas, shuning
 * uchun mustaqil ishlaydi.
 *
 * Hisoblash qoidasi (hujjat 4.2):
 *  - tugmalar (keystrokes): har bir belgi = 1 bosish; oʻ = o + ' = 2,
 *    sh / ch / ng = 2. WPM va aniqlik shu bo‘yicha hisoblanadi.
 *  - harflar (letters): o‘zbek alifbosi harfi = 1; oʻ, gʻ, sh, ch, ng — bittadan,
 *    alohida tutuq (ʼ) ham alifboda alohida belgi sifatida 1.
 */

import { DEFAULT_DICTIONARY_CONFIG, type LengthUnit, type NormalizationConfig } from './config.js';

export type NormalizeOptions = NormalizationConfig;

export const DEFAULT_NORMALIZE_OPTIONS: NormalizeOptions = DEFAULT_DICTIONARY_CONFIG.normalization;

/** Ekranda oʻ va gʻ uchun belgi (U+02BB MODIFIER LETTER TURNED COMMA). */
export const DISPLAY_OKINA = 'ʻ';
/** Ekranda tutuq uchun belgi (U+02BC MODIFIER LETTER APOSTROPHE). */
export const DISPLAY_TUTUQ = 'ʼ';

/** Matnni ichki taqqoslash uchun kanonik shaklga keltiradi (yadro bilan bir xil). */
export function normalizeText(input: string, opts: NormalizeOptions = DEFAULT_NORMALIZE_OPTIONS): string {
  let s = input.normalize('NFC').trim();
  for (const v of opts.apostropheVariants) {
    if (v !== opts.canonicalApostrophe) s = s.split(v).join(opts.canonicalApostrophe);
  }
  if (!opts.caseSensitive) s = s.toLowerCase();
  return s.normalize('NFC');
}

/** Bitta tugma bosilishini normalizatsiya qiladi; aynan 1 belgi bo‘lmasa `null` (yadro bilan bir xil). */
export function normalizeKey(key: string, opts: NormalizeOptions = DEFAULT_NORMALIZE_OPTIONS): string | null {
  if (typeof key !== 'string') return null;
  const nfc = key.normalize('NFC');
  if ([...nfc].length !== 1) return null;
  const n = normalizeText(nfc, opts);
  return [...n].length === 1 ? n : null;
}

/** Ikki matn normalizatsiyadan keyin tengmi. */
export function isSameText(a: string, b: string, opts: NormalizeOptions = DEFAULT_NORMALIZE_OPTIONS): boolean {
  return normalizeText(a, opts) === normalizeText(b, opts);
}

/** Kanonik matnni ekran ko‘rinishiga o‘tkazadi: o' → oʻ, g' → gʻ, boshqa tutuq → ʼ (yadro bilan bir xil). */
export function toDisplay(canonical: string, canonicalApostrophe: string = DEFAULT_NORMALIZE_OPTIONS.canonicalApostrophe): string {
  const chars = [...canonical];
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    if (c === canonicalApostrophe) {
      const prev = (chars[i - 1] ?? '').toLowerCase();
      out += prev === 'o' || prev === 'g' ? DISPLAY_OKINA : DISPLAY_TUTUQ;
    } else {
      out += c;
    }
  }
  return out.normalize('NFC');
}

/** Kanonik so‘zni o‘zbek harflariga ajratadi: oʻ, gʻ, sh, ch, ng bitta harf (yadro bilan bir xil). */
export function splitUzbekLetters(canonical: string, canonicalApostrophe = "'"): string[] {
  const chars = [...canonical];
  const out: string[] = [];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    const next = chars[i + 1];
    if ((c === 'o' || c === 'g') && next === canonicalApostrophe) {
      out.push(c + next);
      i++;
    } else if ((c === 's' || c === 'c') && next === 'h') {
      out.push(c + next);
      i++;
    } else if (c === 'n' && next === 'g') {
      out.push(c + next);
      i++;
    } else {
      out.push(c);
    }
  }
  return out;
}

/** So‘z uzunligi tanlangan birlikda (yadro bilan bir xil). */
export function wordLength(canonical: string, unit: LengthUnit = 'keystrokes', canonicalApostrophe = "'"): number {
  return unit === 'letters' ? splitUzbekLetters(canonical, canonicalApostrophe).length : [...canonical].length;
}

// ---------------------------------------------------------------------------
// Qo‘shimcha yordamchilar (yadroda yo‘q)
// ---------------------------------------------------------------------------

/**
 * Lingvistik jihatdan aniqroq bo‘linish: `n` + `gʻ` (qoʻngʻiroq, toʻngʻiz)
 * holatida `ng` emas, `n` va `gʻ` ajratiladi. Birliklar SONI har doim
 * `splitUzbekLetters` (yadro) bilan bir xil — faqat chegaralar farq qiladi,
 * shuning uchun uzunlik hisoblari yadroga mos qoladi.
 */
export function segmentUzbekLetters(canonical: string, canonicalApostrophe = "'"): string[] {
  const chars = [...canonical];
  const out: string[] = [];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    const next = chars[i + 1];
    if ((c === 'o' || c === 'g') && next === canonicalApostrophe) {
      out.push(c + next);
      i++;
    } else if ((c === 's' || c === 'c') && next === 'h') {
      out.push(c + next);
      i++;
    } else if (c === 'n' && next === 'g' && chars[i + 2] !== canonicalApostrophe) {
      out.push(c + next);
      i++;
    } else {
      out.push(c);
    }
  }
  return out;
}

/**
 * Apostrof variantlarini kanonikka keltiradi va NFC qiladi, lekin katta-kichik
 * harfni O‘ZGARTIRMAYDI va bo‘shliqlarni kesmaydi. Gap/matn ko‘rinishi uchun.
 */
export function canonicalizeApostrophes(input: string, opts: NormalizeOptions = DEFAULT_NORMALIZE_OPTIONS): string {
  let s = input.normalize('NFC');
  for (const v of opts.apostropheVariants) {
    if (v !== opts.canonicalApostrophe) s = s.split(v).join(opts.canonicalApostrophe);
  }
  return s.normalize('NFC');
}

/** Matnni yozish uchun tugmalar soni (WPM/aniqlik uchun). Bo‘shliq va tinish belgilari ham tugma. */
export function countKeystrokes(text: string, opts: NormalizeOptions = DEFAULT_NORMALIZE_OPTIONS): number {
  return [...normalizeText(text, opts)].length;
}

/** So‘zning vizual (o‘zbek alifbosi bo‘yicha) harf soni: oʻ, gʻ, sh, ch, ng = 1. */
export function countLetters(text: string, opts: NormalizeOptions = DEFAULT_NORMALIZE_OPTIONS): number {
  return splitUzbekLetters(normalizeText(text, opts), opts.canonicalApostrophe).filter((u) => isLetterUnit(u, opts.canonicalApostrophe)).length;
}

export type DigraphKind = "o'" | "g'" | 'sh' | 'ch' | 'ng';

export interface TextMeasure {
  /** Kanonik shakl. */
  canonical: string;
  /** Ekran ko‘rinishi (oʻ, gʻ, ʼ). */
  display: string;
  /** Tugmalar soni (bo‘shliq va tinish belgilari bilan). */
  keystrokes: number;
  /** O‘zbek harflari soni (bo‘shliq/tinish belgilarisiz; alohida tutuq — 1). */
  letters: number;
  /** Harf birliklari (bo‘shliq va tinish belgilari ham alohida birlik). */
  units: string[];
  /** Har bir birikma turi soni. */
  digraphs: Record<DigraphKind, number>;
  /** Jami birikmalar soni (har biri 2 tugma, 1 harf). */
  digraphCount: number;
  /** Alohida tutuq belgilari (oʻ/gʻ dagisidan tashqari). */
  tutuq: number;
  /** So‘zlar soni (bo‘shliq bo‘yicha). */
  words: number;
}

/** Matn/so‘z uchun barcha o‘lchovlar: tugmalar, harflar, birikmalar. */
export function measureText(text: string, opts: NormalizeOptions = DEFAULT_NORMALIZE_OPTIONS): TextMeasure {
  const ap = opts.canonicalApostrophe;
  const canonical = normalizeText(text, opts);
  const units = segmentUzbekLetters(canonical, ap);
  const digraphs: Record<DigraphKind, number> = { "o'": 0, "g'": 0, sh: 0, ch: 0, ng: 0 };
  let tutuq = 0;
  let letters = 0;
  for (const u of units) {
    if (u === `o${ap}`) digraphs["o'"]++;
    else if (u === `g${ap}`) digraphs["g'"]++;
    else if (u === 'sh' || u === 'ch' || u === 'ng') digraphs[u]++;
    else if (u === ap) tutuq++;
    if (isLetterUnit(u, ap)) letters++;
  }
  const digraphCount = Object.values(digraphs).reduce((a, b) => a + b, 0);
  return {
    canonical,
    display: toDisplay(canonical, ap),
    keystrokes: [...canonical].length,
    letters,
    units,
    digraphs,
    digraphCount,
    tutuq,
    words: canonical.length === 0 ? 0 : canonical.split(/\s+/u).filter(Boolean).length,
  };
}

function isLetterUnit(u: string, ap: string): boolean {
  return u === ap || /^\p{L}/u.test(u);
}

/** Yalpi WPM = (tugmalar ÷ 5) ÷ daqiqa (hujjat 8.6, yadrodagi `grossWpm` bilan bir xil). */
export function wpm(keystrokes: number, elapsedMs: number): number {
  return elapsedMs <= 0 ? 0 : keystrokes / 5 / (elapsedMs / 60_000);
}

/** Aniqlik (%) = to‘g‘ri ÷ jami × 100; tugma bosilmagan bo‘lsa 0 (yadro bilan bir xil). */
export function accuracy(correct: number, total: number): number {
  return total === 0 ? 0 : (correct / total) * 100;
}

/** Matnni berilgan tezlikda (WPM) yozish uchun kerakli vaqt (ms). */
export function expectedTypingMs(text: string, wpmValue: number, opts: NormalizeOptions = DEFAULT_NORMALIZE_OPTIONS): number {
  if (wpmValue <= 0) return Infinity;
  return (countKeystrokes(text, opts) / 5 / wpmValue) * 60_000;
}
