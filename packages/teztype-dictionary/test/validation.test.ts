import { describe, expect, it } from 'vitest';
import { createDictionaryConfig, createLexicon, getDefaultLexicon, validateLifeWord, validateLifeWords } from '../src/index.js';

const codes = (r: { issues: { code: string }[] }) => r.issues.map((i) => i.code);
const GOOD = ['kitob', 'maktab', 'daftar', 'quyosh', "o'qituvchi"]; // 5+6+6+6+10 = 33

describe('validateLifeWords', () => {
  it('to‘g‘ri to‘plam (har qanday apostrof varianti bilan)', () => {
    const r = validateLifeWords(['Kitob', 'maktab', 'daftar', 'quyosh', 'oʻqituvchi']);
    expect(r.ok).toBe(true);
    expect(r.words).toEqual(GOOD);
    expect(r.lengths).toEqual([5, 6, 6, 6, 10]);
    expect(r.total).toBe(33);
  });

  it('WRONG_COUNT', () => expect(codes(validateLifeWords(GOOD.slice(0, 4)))).toContain('WRONG_COUNT'));

  it.each([
    ['', 'EMPTY'],
    ['olma', 'TOO_SHORT'],
    ['makkajo\'xori', 'TOO_LONG'],
    ['kitob1', 'INVALID_CHAR'],
    ['мактаб', 'INVALID_CHAR'],
    ['kit ob', 'INVALID_CHAR'],
    ["'kitob", 'BAD_APOSTROPHE'],
    ["ma''no", 'BAD_APOSTROPHE'],
    ['kitooob', 'REPEATED_CHAR_RUN'],
    ['ababab', 'TOO_FEW_DISTINCT'],
    ['qwerty', 'NOT_IN_DICTIONARY'],
    ['ahmoqlar', 'BANNED_WORD'],
    ['AXM0Q', 'BANNED_WORD'],
    ['ahmooq', 'BANNED_WORD'],
    ["t'entak", 'BANNED_WORD'],
  ])('%s → %s', (w, code) => {
    expect(codes(validateLifeWord(w))).toContain(code);
  });

  it('5–10 harf: tugmalar bo‘yicha (oʻ, sh = 2)', () => {
    expect(validateLifeWord("o'rik").length).toBe(5);
    expect(codes(validateLifeWord("o'rik"))).toEqual([]);
    expect(validateLifeWord('qilich').length).toBe(6);
  });

  it('DUPLICATE_WORD — apostrof variantlari ham bir xil so‘z', () => {
    const r = validateLifeWords(['oʻrmon', "o'rmon", 'maktab', 'quyosh', "o'qituvchi"]);
    expect(r.issues.find((i) => i.code === 'DUPLICATE_WORD')).toMatchObject({ wordIndex: 1 });
  });

  it('SIMILAR_WORDS: tahrir masofasi 1 va prefiks', () => {
    const lex = createLexicon(['kitob', 'kitoblar', 'maktab', 'maktabd', 'quyosh', 'quyosht', 'daftar', 'dafter', 'bahor'].map((word) => ({ word })));
    const r = validateLifeWords(['kitob', 'kitoblar', 'daftar', 'dafter', 'bahor'], { lexicon: lex });
    const sim = r.issues.filter((i) => i.code === 'SIMILAR_WORDS');
    expect(sim.map((i) => [i.otherIndex, i.wordIndex])).toEqual([[0, 1], [2, 3]]);
    expect(sim[0]!.message).toMatch(/boshi/);
    expect(sim[1]!.message).toMatch(/o‘xshash/);
  });

  it('o‘xshashlikni sozlamada o‘chirish mumkin', () => {
    const cfg = createDictionaryConfig({ lifeWords: { similarity: { maxEditDistance: 0, forbidPrefix: false } } });
    const lex = createLexicon(['kitob', 'kitoblar', 'daftar', 'dafter', 'bahor'].map((word) => ({ word })), { config: cfg });
    expect(validateLifeWords(['kitob', 'kitoblar', 'daftar', 'dafter', 'bahor'], { lexicon: lex, config: cfg }).ok).toBe(true);
  });

  it('jami harf byudjeti 30–40', () => {
    expect(codes(validateLifeWords(['kitob', 'qalam', 'bahor', 'gilos', 'osmon']))).toContain('TOTAL_TOO_SMALL'); // 25
    expect(codes(validateLifeWords(['klaviatura', 'velosiped', 'kutubxona', "o'qituvchi", 'kompyuter']))).toContain('TOTAL_TOO_LARGE'); // 47
  });

  it('yosh guruhlari: kids — faqat bolalar to‘plami; teen — pro so‘zlari emas', () => {
    const kids = validateLifeWords(['kitob', 'maktab', 'daftar', 'algoritm', "o'qituvchi"], { ageGroup: 'kids' });
    expect(kids.issues).toEqual([expect.objectContaining({ code: 'NOT_KIDS_APPROVED', wordIndex: 3 })]);
    const teen = validateLifeWords(['kitob', 'maktab', 'daftar', 'algoritm', 'tafakkur'], { ageGroup: 'teen' });
    expect(teen.issues).toEqual([expect.objectContaining({ code: 'NOT_AGE_APPROPRIATE', wordIndex: 4 })]);
    expect(validateLifeWords(['kitob', 'maktab', 'daftar', 'algoritm', 'tafakkur'], { ageGroup: 'pro' }).ok).toBe(true);
  });

  it('bolalar rejimida taqiqlangan so‘z BANNED_WORD (NOT_KIDS_APPROVED emas)', () => {
    expect(codes(validateLifeWord('ahmoqlar', { ageGroup: 'kids' }))).toEqual(['BANNED_WORD']);
  });

  it('lexicon: null — lug‘at tekshiruvisiz, lekin filtr ishlaydi', () => {
    expect(validateLifeWords(['qwerty', 'asdfgh', 'zxcvbn', 'poiuyt', 'lkjhgfd'], { lexicon: null }).ok).toBe(true);
    expect(codes(validateLifeWord('ahmoqlar', { lexicon: null }))).toContain('BANNED_WORD');
  });

  it('o‘zbekcha xabarlar', () => {
    const r = validateLifeWord('olma', {}, 2);
    expect(r.issues[0]).toMatchObject({ code: 'TOO_SHORT', wordIndex: 2, message: 'So‘z kamida 5 harf bo‘lishi kerak (hozir 4).' });
  });

  it('letters birligi bilan (sozlama)', () => {
    const cfg = createDictionaryConfig({ lifeWords: { lengthUnit: 'letters' } });
    expect(validateLifeWord("o'qituvchi", { config: cfg, lexicon: getDefaultLexicon() }).length).toBe(8);
    expect(codes(validateLifeWord('shamol', { config: cfg }))).toEqual([]); // 5 harf
  });
});
