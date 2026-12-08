import { describe, expect, it } from 'vitest';
import {
  createDictionaryConfig, createLexicon, createRng, DeckGenerationError, deckCandidatePool, generateBalancedDeck,
  getDefaultLexicon, hashSeed, validateLifeWords, type AgeGroup,
} from '../src/index.js';

const GROUPS: AgeGroup[] = ['kids', 'teen', 'pro'];

describe('seedli tasodifiy generator', () => {
  it('bir xil seed — bir xil ketma-ketlik; son va satr seed farqlanadi', () => {
    const a = createRng(42);
    const b = createRng(42);
    expect(Array.from({ length: 10 }, () => a.next())).toEqual(Array.from({ length: 10 }, () => b.next()));
    expect(hashSeed(1)).not.toBe(hashSeed('1'));
    expect(hashSeed('abc')).toBe(hashSeed('abc'));
    const r = createRng('x');
    for (let i = 0; i < 1000; i++) {
      const v = r.int(3, 7);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
    }
  });

  it('qayd etilgan qiymat (platformalar orasida bir xilligini qo‘riqlaydi)', () => {
    const r = createRng('teztype');
    expect([r.int(0, 1000), r.int(0, 1000), r.int(0, 1000)]).toMatchSnapshot();
  });
});

describe('generateBalancedDeck', () => {
  it('100% takrorlanadi: bir xil seed → bir xil to‘plam', () => {
    for (const g of GROUPS) {
      for (const seed of [0, 1, 999, 'match_102', 'u_7:2026-12-07']) {
        expect(generateBalancedDeck(seed, { ageGroup: g })).toEqual(generateBalancedDeck(seed, { ageGroup: g }));
      }
    }
  });

  it('lug‘atga so‘zlar qaysi tartibda qo‘shilganiga bog‘liq emas', () => {
    const inputs = getDefaultLexicon().toJSON().entries;
    const reversed = createLexicon([...inputs].reverse());
    expect(generateBalancedDeck('order', { lexicon: reversed }).words).toEqual(generateBalancedDeck('order').words);
  });

  it('qayd etilgan natija (snapshot)', () => {
    expect(GROUPS.map((g) => generateBalancedDeck('teztype', { ageGroup: g }).words)).toMatchSnapshot();
  });

  it('1000 seed × 3 yosh guruhi: har doim validatsiyadan o‘tadi', () => {
    for (const g of GROUPS) {
      for (let s = 0; s < 1000; s++) {
        const d = generateBalancedDeck(s, { ageGroup: g });
        expect(d.words).toHaveLength(5);
        expect(d.total).toBeGreaterThanOrEqual(30);
        expect(d.total).toBeLessThanOrEqual(40);
        expect(validateLifeWords(d.words, { ageGroup: g }).ok).toBe(true);
        if (g === 'kids') for (const w of d.words) expect(getDefaultLexicon().isKidsApproved(w)).toBe(true);
      }
    }
  });

  it('balans: ko‘pchilik to‘plamlar qiyinlik profiliga mos, jami uzunlik butun oraliqqa yoyilgan', () => {
    const totals = new Set<number>();
    let matched = 0;
    for (let s = 0; s < 300; s++) {
      const d = generateBalancedDeck(s, { ageGroup: 'pro' });
      totals.add(d.total);
      if (d.profileMatched) {
        matched++;
        expect([...d.difficulties].sort()).toEqual(['easy', 'hard', 'hard', 'medium', 'medium']);
      }
    }
    expect(matched).toBeGreaterThan(280);
    expect(Math.min(...totals)).toBe(30);
    expect(Math.max(...totals)).toBe(40);
  });

  it('turli seedlar turli to‘plam beradi', () => {
    const set = new Set(Array.from({ length: 200 }, (_, i) => generateBalancedDeck(i).words.join(',')));
    expect(set.size).toBeGreaterThan(195);
  });

  it('teglar bo‘yicha mavzuli to‘plam', () => {
    const d = generateBalancedDeck(5, { ageGroup: 'kids', tags: ['hayvonlar', 'mevalar'] });
    for (const e of d.entries) expect(e.tags.some((t) => t === 'hayvonlar' || t === 'mevalar')).toBe(true);
  });

  it('display — ekran ko‘rinishi', () => {
    const d = generateBalancedDeck(3);
    d.display.forEach((s, i) => expect(s).toBe(d.entries[i]!.displayWord));
  });

  it('nomzodlar yetarli bo‘lmasa — DeckGenerationError', () => {
    const tiny = createLexicon(['kitob', 'qalam', 'daftar'].map((word) => ({ word })));
    expect(() => generateBalancedDeck(1, { lexicon: tiny })).toThrow(DeckGenerationError);
    // 5 ta so‘z bor, lekin jami < 30
    const short = createLexicon(['kitob', 'qalam', 'bahor', 'gilos', 'osmon', 'anjir'].map((word) => ({ word })));
    expect(() => generateBalancedDeck(1, { lexicon: short })).toThrow(/byudjet/);
  });

  it('sozlama o‘zgarsa (masalan, 3 ta so‘z, jami 15–20) shunga moslashadi', () => {
    const cfg = createDictionaryConfig({ lifeWords: { count: 3, minTotalLength: 15, maxTotalLength: 20 }, deck: { difficultyProfile: { pro: ['easy', 'medium', 'hard'] } } });
    const lex = createLexicon(getDefaultLexicon().toJSON(), { config: cfg });
    const d = generateBalancedDeck('c', { lexicon: lex, config: cfg });
    expect(d.words).toHaveLength(3);
    expect(validateLifeWords(d.words, { lexicon: lex, config: cfg }).ok).toBe(true);
  });

  it('nomzodlar keshlanadi', () => {
    expect(deckCandidatePool({ ageGroup: 'teen' })).toBe(deckCandidatePool({ ageGroup: 'teen' }));
  });
});
