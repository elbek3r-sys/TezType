/**
 * v1.0 lingvistik audit: oʻ/gʻ harflari va tutuq belgisi (1995-yilgi lotin alifbosi qoidalari).
 */
import { describe, expect, it } from 'vitest';
import {
  DISPLAY_OKINA, DISPLAY_TUTUQ, getDefaultLexicon, hasOrthographyErrors, measureText, normalizeText, orthographyIssues,
  segmentUzbekLetters, toDisplay, validateLifeWords,
} from '../src/index.js';

// Har bir so‘z uchun foydalanuvchi yozishi mumkin bo‘lgan barcha belgi variantlari.
const MARKS = ["'", '‘', '’', 'ʻ', 'ʼ', '`', '´'];

const CASES = [
  // [kanonik, ekranda, harflar soni (alifbo), tugmalar soni]
  ["tog'", 'togʻ', 3, 4],
  ["bog'", 'bogʻ', 3, 4],
  ["ta'lim", 'taʼlim', 6, 6],
  ["san'at", 'sanʼat', 6, 6],
  ["o'quvchi", 'oʻquvchi', 6, 8],
  ["g'isht", 'gʻisht', 4, 6],
  ["ma'no", 'maʼno', 5, 5],
  ["qal'a", 'qalʼa', 5, 5],
  ["mo'jiza", 'moʻjiza', 6, 7],
  ["qo'ng'iroq", 'qoʻngʻiroq', 8, 10],
] as const;

describe('oʻ/gʻ va tutuq: barcha kiritish variantlari bir kanonik shaklga tushadi', () => {
  for (const [canonical, display, letters, keys] of CASES) {
    it(`${display}`, () => {
      for (const m of MARKS) {
        const typed = canonical.replace(/'/g, m);
        expect(normalizeText(typed), `${typed}`).toBe(canonical);
        expect(normalizeText(typed.toUpperCase())).toBe(canonical);
      }
      expect(toDisplay(canonical)).toBe(display);
      expect(measureText(canonical).letters).toBe(letters);
      expect(measureText(canonical).keystrokes).toBe(keys);
    });
  }

  it('ekranda oʻ/gʻ — U+02BB, tutuq — U+02BC (ikkalasi farqlanadi)', () => {
    expect(DISPLAY_OKINA.codePointAt(0)).toBe(0x02bb);
    expect(DISPLAY_TUTUQ.codePointAt(0)).toBe(0x02bc);
    expect(toDisplay("tog'")).not.toBe(toDisplay("tog'").replace(DISPLAY_OKINA, DISPLAY_TUTUQ));
  });

  it('qoʻngʻiroq: n + gʻ ajratiladi (ng emas)', () => {
    expect(segmentUzbekLetters("qo'ng'iroq")).toEqual(['q', "o'", 'n', "g'", 'i', 'r', 'o', 'q']);
  });

  it('jon so‘zi sifatida ´ (U+00B4) bilan yozilgan so‘z ham qabul qilinadi', () => {
    const lex = getDefaultLexicon();
    const words = ['olma', 'kitob', "tog´", "ta´lim", 'quyosh'].map((w) => normalizeText(w));
    expect(words).toContain("tog'");
    const r = validateLifeWords(words, { ageGroup: 'pro', lexicon: lex });
    expect(r.issues.filter((i) => i.code === 'INVALID_CHAR')).toEqual([]);
  });
});

describe('orthographyIssues — manba matni sifati (import/moderatsiya)', () => {
  it('to‘g‘ri glif bilan yozilgan so‘zlarda muammo yo‘q', () => {
    for (const [, display] of CASES) expect(orthographyIssues(display), display).toEqual([]);
  });

  it('tutuq o‘rnida ʻ — xato, taklif bilan', () => {
    const i = orthographyIssues('taʻlim');
    expect(i).toEqual([{ code: 'okina_as_tutuq', index: 2, suggestion: 'taʼlim' }]);
    expect(hasOrthographyErrors('sanʻat')).toBe(true);
  });

  it('oʻ/gʻ da ʼ — xato, taklif bilan', () => {
    expect(orthographyIssues('togʼ')).toEqual([{ code: 'tutuq_as_okina', index: 3, suggestion: 'togʻ' }]);
    expect(orthographyIssues('boʼri')[0]).toMatchObject({ code: 'tutuq_as_okina', suggestion: 'boʻri' });
    expect(hasOrthographyErrors('bogʼ')).toBe(true);
  });

  it("ASCII ' va ` — xato emas, faqat ma’lumot", () => {
    expect(orthographyIssues("ta'lim")).toEqual([{ code: 'ascii_substitute', index: 2, suggestion: 'taʼlim' }]);
    expect(orthographyIssues("tog`")[0]).toMatchObject({ code: 'ascii_substitute', suggestion: 'togʻ' });
    expect(hasOrthographyErrors("ta'lim")).toBe(false);
  });

  it('chetdagi, ikki marta va aralash yozuv', () => {
    expect(orthographyIssues("'olma").map((i) => i.code)).toContain('edge_apostrophe');
    expect(orthographyIssues("ta''lim").map((i) => i.code)).toContain('double_apostrophe');
    expect(orthographyIssues('kitоb').map((i) => i.code)).toContain('mixed_script'); // kirill «о»
  });

  it('standart lug‘atdagi barcha so‘zlarning ekran ko‘rinishi imlo tekshiruvidan o‘tadi', () => {
    const bad = getDefaultLexicon().entries().filter((e) => hasOrthographyErrors(e.displayWord));
    expect(getDefaultLexicon().entries().length).toBeGreaterThan(300);
    expect(bad.map((e) => e.displayWord)).toEqual([]);
  });
});

describe('import: imlo ogohlantirishlari statistikasi', async () => {
  const { LexiconImporter } = await import('../src/index.js');
  it('noto‘g‘ri glif hisoblanadi, so‘z baribir kanonik shaklda qabul qilinadi', () => {
    const imp = new LexiconImporter();
    imp.addText('taʻlim togʼ sanʼat bogʻ');
    expect(imp.stats.orthography.words).toBe(2);
    expect(imp.stats.orthography.byCode).toEqual({ okina_as_tutuq: 1, tutuq_as_okina: 1 });
    expect(imp.stats.added).toBe(4);
  });
});
