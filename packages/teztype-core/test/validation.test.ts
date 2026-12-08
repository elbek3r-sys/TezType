import { describe, expect, it } from 'vitest';
import { createConfig } from '../src/config.js';
import { createDictionary, sampleDictionary, SAMPLE_KIDS_WORDS, SAMPLE_WORDS } from '../src/dictionary.js';
import { validateLifeWord, validateLifeWords } from '../src/validation.js';
import { wordLength } from '../src/normalize.js';
import { A_WORDS, B_WORDS } from './helpers.js';

const codes = (r: { issues: { code: string }[] }) => r.issues.map((i) => i.code);

describe('jon so‘zlari validatsiyasi', () => {
  it('to‘g‘ri to‘plam o‘tadi (lug‘at bilan)', () => {
    const r = validateLifeWords(A_WORDS, { dictionary: sampleDictionary });
    expect(r.ok).toBe(true);
    expect(r.total).toBe(33);
    expect(validateLifeWords(B_WORDS, { dictionary: sampleDictionary }).ok).toBe(true);
  });

  it('apostrof variantlari normalizatsiya qilinadi', () => {
    const r = validateLifeWords(['kitob', 'maktab', 'daftar', 'quyosh', 'oʻqituvchi'], { dictionary: sampleDictionary });
    expect(r.ok).toBe(true);
    expect(r.words[4]).toBe("o'qituvchi");
  });

  it('soni 5 ta bo‘lishi kerak', () => {
    expect(codes(validateLifeWords(A_WORDS.slice(0, 4)))).toContain('WRONG_COUNT');
  });

  it('uzunlik 5–10', () => {
    expect(codes(validateLifeWord('olma'))).toContain('TOO_SHORT');
    expect(codes(validateLifeWord('qaldirg‘och'))).toContain('TOO_LONG'); // 11 tugma
  });

  it('umumiy byudjet 30–40', () => {
    expect(codes(validateLifeWords(['kitob', 'qalam', 'bahor', 'osmon', 'bulut']))).toContain('TOTAL_TOO_SMALL');
    expect(codes(validateLifeWords(['klaviatura', 'kompyuter', 'velosiped', "o'qituvchi", 'mamlakat']))).toContain('TOTAL_TOO_LARGE');
  });

  it('bir xil harf ketma-ket 2 martadan ko‘p emas', () => {
    expect(codes(validateLifeWord('aaabcd'))).toContain('REPEATED_CHAR_RUN');
    expect(codes(validateLifeWord('ammabc'))).not.toContain('REPEATED_CHAR_RUN');
  });

  it('kamida 3 xil harf', () => {
    expect(codes(validateLifeWord('ababab'))).toContain('TOO_FEW_DISTINCT');
  });

  it('so‘zlar takrorlanmasin (apostrof variantlari ham bir xil hisoblanadi)', () => {
    const r = validateLifeWords(['kitob', 'maktab', 'daftar', "o'qituvchi", 'oʻqituvchi']);
    expect(codes(r)).toContain('DUPLICATE_WORD');
  });

  it('raqam va maxsus belgilar taqiqlangan, tutuq mumkin', () => {
    expect(codes(validateLifeWord('kitob1'))).toContain('INVALID_CHAR');
    expect(codes(validateLifeWord('kit-ob'))).toContain('INVALID_CHAR');
    expect(codes(validateLifeWord('kitob!'))).toContain('INVALID_CHAR');
    expect(validateLifeWord("ta'lim").issues).toEqual([]);
    expect(codes(validateLifeWord("'kitob"))).toContain('BAD_APOSTROPHE');
    expect(codes(validateLifeWord("ki''tob"))).toContain('BAD_APOSTROPHE');
  });

  it('lug‘at va qora ro‘yxat', () => {
    expect(codes(validateLifeWord('qwert', { dictionary: sampleDictionary }))).toContain('NOT_IN_DICTIONARY');
    expect(codes(validateLifeWord('ahmoq', { dictionary: sampleDictionary }))).toContain('BANNED_WORD');
    const dict = createDictionary({ words: ['salomlar'], bannedFragments: ['lom'] });
    expect(codes(validateLifeWord('salomlar', { dictionary: dict }))).toContain('BANNED_WORD');
  });

  it('lug‘at berilmasa — lug‘at tekshiruvi o‘tkaziladi', () => {
    expect(validateLifeWord('qwert').issues).toEqual([]);
  });

  it('bolalar rejimi: faqat tayyor ro‘yxatdan', () => {
    expect(codes(validateLifeWord("o'qituvchi", { dictionary: sampleDictionary, ageMode: 'kids' }))).toContain('NOT_KIDS_APPROVED');
    expect(validateLifeWord('kapalak', { dictionary: sampleDictionary, ageMode: 'kids' }).issues).toEqual([]);
  });

  it('config orqali qoidalarni o‘zgartirish', () => {
    const config = createConfig({ lifeWords: { minLength: 4 } });
    expect(codes(validateLifeWord('olma', { config }))).not.toContain('TOO_SHORT');
  });

  it('namunaviy lug‘atdagi barcha so‘zlar 5–10 tugma va yaroqli', () => {
    for (const w of SAMPLE_WORDS) expect(validateLifeWord(w, { dictionary: sampleDictionary }).issues, w).toEqual([]);
    for (const w of SAMPLE_KIDS_WORDS) {
      expect(validateLifeWord(w, { dictionary: sampleDictionary, ageMode: 'kids' }).issues, w).toEqual([]);
      expect(wordLength(w)).toBeGreaterThanOrEqual(5);
    }
  });
});
