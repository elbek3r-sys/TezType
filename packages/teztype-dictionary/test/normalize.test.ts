import { describe, expect, it } from 'vitest';
import {
  accuracy, canonicalizeApostrophes, countKeystrokes, countLetters, expectedTypingMs, isSameText, measureText,
  normalizeKey, normalizeText, segmentUzbekLetters, splitUzbekLetters, toDisplay, wordLength, wpm,
} from '../src/index.js';

describe('kanonik normalizatsiya', () => {
  it.each(["o'qituvchi", 'o‘qituvchi', 'o’qituvchi', 'oʻqituvchi', 'oʼqituvchi', 'o`qituvchi'])('%s → o\'qituvchi', (v) => {
    expect(normalizeText(v)).toBe("o'qituvchi");
  });

  it('NFC: ajratilgan (NFD) diakritika birlashtiriladi', () => {
    const nfd = 'café';
    expect(normalizeText(nfd)).toBe('café'.normalize('NFC'));
    expect(normalizeText(nfd).length).toBe(4);
  });

  it('katta harf, bo‘shliqlar', () => {
    expect(normalizeText('  G‘ALABA ')).toBe("g'alaba");
    expect(normalizeText('MAʼNO')).toBe("ma'no");
  });

  it('normalizeKey: istalgan apostrof varianti bitta tugma', () => {
    for (const v of ["'", '‘', '’', 'ʻ', 'ʼ', '`']) expect(normalizeKey(v)).toBe("'");
    expect(normalizeKey('Q')).toBe('q');
    expect(normalizeKey('ab')).toBeNull();
    expect(normalizeKey('Shift')).toBeNull();
    expect(normalizeKey('')).toBeNull();
  });

  it('isSameText va canonicalizeApostrophes (katta harf saqlanadi)', () => {
    expect(isSameText("Bog'", 'BOGʻ')).toBe(true);
    expect(canonicalizeApostrophes('Oʻzbekiston ’')).toBe("O'zbekiston '");
  });

  it('ekran ko‘rinishi: oʻ/gʻ — U+02BB, tutuq — U+02BC', () => {
    expect(toDisplay("o'qituvchi")).toBe('oʻqituvchi');
    expect(toDisplay("tog'")).toBe('togʻ');
    expect(toDisplay("ma'no")).toBe('maʼno');
    expect(toDisplay("O'zbekiston")).toBe('Oʻzbekiston');
  });
});

describe('tugma va harf sanash', () => {
  it.each([
    ["o'qituvchi", 10, 8],
    ['shamol', 6, 5],
    ['choynak', 7, 6],
    ['dengiz', 6, 5],
    ["g'alaba", 7, 6],
    ["ma'no", 5, 5],
    ['kitob', 5, 5],
    ["qo'ng'iroq", 10, 8],
    ['shaxmat', 7, 6],
  ] as const)('%s: %i tugma, %i harf', (w, ks, letters) => {
    expect(countKeystrokes(w)).toBe(ks);
    expect(wordLength(normalizeText(w))).toBe(ks);
    expect(countLetters(w)).toBe(letters);
    expect(wordLength(normalizeText(w), 'letters')).toBe(letters);
  });

  it('apostrof varianti tugmalar sonini o‘zgartirmaydi', () => {
    expect(countKeystrokes('oʻqituvchi')).toBe(countKeystrokes("o'qituvchi"));
    expect(countKeystrokes('o‘qituvchi')).toBe(10);
  });

  it('splitUzbekLetters', () => {
    // yadro bilan bir xil (ng' → ng + '); to‘g‘ri bo‘linish segmentUzbekLetters da, soni bir xil
    expect(splitUzbekLetters("qo'ng'iroq")).toEqual(['q', "o'", 'ng', "'", 'i', 'r', 'o', 'q']);
    expect(segmentUzbekLetters("qo'ng'iroq")).toEqual(['q', "o'", 'n', "g'", 'i', 'r', 'o', 'q']);
    expect(measureText("qo'ng'iroq").digraphs).toEqual({ "o'": 1, "g'": 1, sh: 0, ch: 0, ng: 0 });
    expect(measureText("qo'ng'iroq").tutuq).toBe(0);
    expect(splitUzbekLetters('chumchuq')).toEqual(['ch', 'u', 'm', 'ch', 'u', 'q']);
  });

  it('measureText: birikmalar, tutuq, bo‘shliq va tinish belgilari', () => {
    const m = measureText("Bog'da shirin olcha pishdi, ma'qulmi?");
    expect(m.canonical).toBe("bog'da shirin olcha pishdi, ma'qulmi?");
    expect(m.keystrokes).toBe(m.canonical.length);
    expect(m.digraphs).toEqual({ "o'": 0, "g'": 1, sh: 2, ch: 1, ng: 0 });
    expect(m.digraphCount).toBe(4);
    expect(m.tutuq).toBe(1);
    expect(m.words).toBe(5);
    // harflar: bo‘shliq (4), vergul va so‘roq belgisi sanalmaydi
    expect(m.letters).toBe(m.units.length - 4 - 2);
    expect(m.display).toBe('bogʻda shirin olcha pishdi, maʼqulmi?');
  });

  it('WPM / aniqlik formulalari (hujjat 8.6)', () => {
    expect(wpm(250, 60_000)).toBe(50);
    expect(wpm(10, 0)).toBe(0);
    expect(accuracy(95, 100)).toBe(95);
    expect(accuracy(0, 0)).toBe(0);
    expect(expectedTypingMs("o'qituvchi", 60)).toBeCloseTo(2000);
  });
});
