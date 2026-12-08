/**
 * O‘zbek lotin matni normalizatsiyasi (hujjat 4.1–4.2).
 *
 * - Ichki taqqoslash: NFC + barcha tutuq/apostrof variantlari → kanonik belgi
 *   (standart ASCII `'`) + kichik harf.
 * - Ekranda ko‘rsatish: o‘/g‘ uchun ʻ (U+02BB), tutuq uchun ʼ (U+02BC).
 */

import { DEFAULT_CONFIG, type LengthUnit } from './config.js';

export interface NormalizeOptions {
  apostropheVariants: readonly string[];
  canonicalApostrophe: string;
  caseSensitive: boolean;
}

export const DEFAULT_NORMALIZE_OPTIONS: NormalizeOptions = {
  apostropheVariants: DEFAULT_CONFIG.normalization.apostropheVariants,
  canonicalApostrophe: DEFAULT_CONFIG.normalization.canonicalApostrophe,
  caseSensitive: DEFAULT_CONFIG.normalization.caseSensitive,
};

/** Ekranda o‘ va g‘ uchun ishlatiladigan belgi (U+02BB MODIFIER LETTER TURNED COMMA). */
export const DISPLAY_OKINA = 'ʻ';
/** Ekranda tutuq belgisi uchun ishlatiladigan belgi (U+02BC MODIFIER LETTER APOSTROPHE). */
export const DISPLAY_TUTUQ = 'ʼ';

/** Matnni ichki taqqoslash uchun kanonik shaklga keltiradi. */
export function normalizeText(
  input: string,
  opts: NormalizeOptions = DEFAULT_NORMALIZE_OPTIONS,
): string {
  let s = input.normalize('NFC').trim();
  for (const v of opts.apostropheVariants) {
    if (v !== opts.canonicalApostrophe) s = s.split(v).join(opts.canonicalApostrophe);
  }
  if (!opts.caseSensitive) s = s.toLowerCase();
  return s.normalize('NFC');
}

/**
 * Bitta tugma bosilishini normalizatsiya qiladi. Aynan bitta belgi bo‘lmasa
 * (masalan, joylashtirilgan matn yoki "Shift") `null` qaytaradi.
 */
export function normalizeKey(
  key: string,
  opts: NormalizeOptions = DEFAULT_NORMALIZE_OPTIONS,
): string | null {
  if (typeof key !== 'string') return null;
  const nfc = key.normalize('NFC');
  if ([...nfc].length !== 1) return null;
  const n = normalizeText(nfc, opts);
  return [...n].length === 1 ? n : null;
}

/** Ikki matn normalizatsiyadan keyin tengmi. */
export function isSameText(
  a: string,
  b: string,
  opts: NormalizeOptions = DEFAULT_NORMALIZE_OPTIONS,
): boolean {
  return normalizeText(a, opts) === normalizeText(b, opts);
}

/**
 * Kanonik matnni chiroyli ko‘rinishga o‘tkazadi: o' → oʻ, g' → gʻ,
 * boshqa joydagi tutuq → ʼ. Natija NFC.
 */
export function toDisplay(
  canonical: string,
  canonicalApostrophe: string = DEFAULT_NORMALIZE_OPTIONS.canonicalApostrophe,
): string {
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

/**
 * Kanonik so‘zni o‘zbek harflariga ajratadi: oʻ, gʻ, sh, ch, ng bitta harf.
 * Tutuq (o/g dan keyin kelmagan) alohida birlik sifatida qoladi.
 */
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

/** So‘z uzunligi tanlangan o‘lchov birligida. */
export function wordLength(
  canonical: string,
  unit: LengthUnit = 'keystrokes',
  canonicalApostrophe = "'",
): number {
  return unit === 'letters'
    ? splitUzbekLetters(canonical, canonicalApostrophe).length
    : [...canonical].length;
}
