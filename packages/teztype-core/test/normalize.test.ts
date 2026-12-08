import { describe, expect, it } from 'vitest';
import { isSameText, normalizeKey, normalizeText, splitUzbekLetters, toDisplay, wordLength } from '../src/normalize.js';

describe('normalizatsiya', () => {
  it.each(["o'qituvchi", 'o‘qituvchi', 'o’qituvchi', 'oʻqituvchi', 'oʼqituvchi', 'o`qituvchi'])(
    '%s → kanonik shakl',
    (v) => expect(normalizeText(v)).toBe("o'qituvchi"),
  );

  it('katta harflar kichikka, NFC va bo‘shliqlar', () => {
    expect(normalizeText('  G‘ALABA ')).toBe("g'alaba");
    expect(normalizeText('café')).toBe('café'.normalize('NFC'));
  });

  it('har qanday apostrof varianti bitta tugma sifatida qabul qilinadi', () => {
    // ´ (U+00B4) — ba’zi klaviatura/telefonlarda apostrof o‘rnida (v1.0 audit).
    for (const v of ["'", '‘', '’', 'ʻ', 'ʼ', '`', '´']) expect(normalizeKey(v)).toBe("'");
    expect(normalizeKey('Q')).toBe('q');
    expect(normalizeKey('ab')).toBeNull();
    expect(normalizeKey('')).toBeNull();
    expect(normalizeKey('Shift')).toBeNull();
  });

  it('isSameText', () => {
    expect(isSameText("ma'no", 'maʼno')).toBe(true);
    expect(isSameText('kitob', 'kitab')).toBe(false);
  });

  it('ekran ko‘rinishi: oʻ/gʻ uchun U+02BB, tutuq uchun U+02BC', () => {
    expect(toDisplay("o'qituvchi")).toBe('oʻqituvchi');
    expect(toDisplay("g'alaba")).toBe('gʻalaba');
    expect(toDisplay("ma'no")).toBe('maʼno');
  });

  it('uzunlik: tugmalar va o‘zbek harflari bo‘yicha', () => {
    expect(wordLength("o'qituvchi")).toBe(10);
    expect(splitUzbekLetters("o'qituvchi")).toEqual(["o'", 'q', 'i', 't', 'u', 'v', 'ch', 'i']);
    expect(wordLength("o'qituvchi", 'letters')).toBe(8);
    expect(wordLength('shamol', 'letters')).toBe(5);
  });
});
