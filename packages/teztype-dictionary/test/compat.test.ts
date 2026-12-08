/**
 * @teztype/core bilan 100% moslik testlari.
 *
 * Yadro manbasi standart bo‘yicha ../teztype-core/src dan olinadi
 * (monorepo: packages/core va packages/dictionary yonma-yon). Boshqa joyda
 * bo‘lsa: TEZTYPE_CORE_SRC=/yo‘l/teztype-core/src npm test.
 * Yadro topilmasa testlar o‘tkazib yuboriladi va ogohlantirish chiqadi.
 */
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as dict from '../src/index.js';

const coreSrc = resolve(process.env.TEZTYPE_CORE_SRC ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../teztype-core/src'), 'index.ts');
const available = existsSync(coreSrc);
if (!available) console.warn(`[compat] @teztype/core topilmadi (${coreSrc}) — moslik testlari o‘tkazib yuborildi.`);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Core = any;
const loadCore = async (): Promise<Core> => import(/* @vite-ignore */ coreSrc);

function fuzzStrings(n: number): string[] {
  const rng = dict.createRng('compat-fuzz');
  const alphabet = [..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'‘’ʻʼ`", ' ', '  ', 'é', 'é', 'ʻʻ', 'ç', '1', '0', '-', 'ş', 'Ş', 'İ', 'ı', '\t', 'ö', 'ö', 'ŉ', 'ǆ'];
  const out = ["o'qituvchi", 'O‘ZBEKISTON', '  shamol ', "qo'ng'iroq", "'ahmoq", "ma''no", '', ' ', 'İstanbul', 'ǅemal'];
  for (let i = 0; i < n; i++) {
    const len = rng.int(0, 14);
    let s = '';
    for (let j = 0; j < len; j++) s += rng.pick(alphabet);
    out.push(s);
  }
  return out;
}

describe.skipIf(!available)('@teztype/core bilan moslik', () => {
  const inputs = fuzzStrings(5000);

  it('sozlamalar: normalizatsiya va jon so‘zi qoidalari yadro DEFAULT_CONFIG bilan bir xil', async () => {
    const core = await loadCore();
    expect(dict.DEFAULT_DICTIONARY_CONFIG.normalization).toEqual(core.DEFAULT_CONFIG.normalization);
    const { similarity, ...rules } = dict.DEFAULT_DICTIONARY_CONFIG.lifeWords;
    void similarity;
    expect(rules).toEqual(core.DEFAULT_CONFIG.lifeWords);
    expect(dict.fromCoreConfig(core.DEFAULT_CONFIG)).toEqual(dict.DEFAULT_DICTIONARY_CONFIG);
  });

  it('normalizeText / normalizeKey / isSameText — 5000 tasodifiy satrda bir xil', async () => {
    const core = await loadCore();
    for (const s of inputs) {
      expect(dict.normalizeText(s)).toBe(core.normalizeText(s));
      expect(dict.normalizeKey(s)).toBe(core.normalizeKey(s));
      expect(dict.isSameText(s, s.toUpperCase())).toBe(core.isSameText(s, s.toUpperCase()));
    }
  });

  it('toDisplay / splitUzbekLetters / wordLength — bir xil', async () => {
    const core = await loadCore();
    for (const s of inputs) {
      const c = core.normalizeText(s);
      expect(dict.toDisplay(c)).toBe(core.toDisplay(c));
      expect(dict.toDisplay(s)).toBe(core.toDisplay(s));
      expect(dict.splitUzbekLetters(c)).toEqual(core.splitUzbekLetters(c));
      expect(dict.wordLength(c)).toBe(core.wordLength(c));
      expect(dict.wordLength(c, 'letters')).toBe(core.wordLength(c, 'letters'));
    }
  });

  it('boshqa kanonik belgi va caseSensitive sozlamasi bilan ham bir xil', async () => {
    const core = await loadCore();
    const opts = { apostropheVariants: ["'", '‘', '’', 'ʻ', 'ʼ', '`'], canonicalApostrophe: 'ʼ', caseSensitive: true };
    for (const s of inputs.slice(0, 1000)) {
      expect(dict.normalizeText(s, opts)).toBe(core.normalizeText(s, opts));
      expect(dict.normalizeKey(s, opts)).toBe(core.normalizeKey(s, opts));
    }
  });

  it('validateLifeWords: yadro rad etgan to‘plamni lug‘at moduli ham rad etadi (ustki to‘plam)', async () => {
    const core = await loadCore();
    const lexicon = dict.getDefaultLexicon();
    const rng = dict.createRng('compat-validate');
    const words = lexicon.entries().map((e) => e.word);
    const noise = ['aaaaa', 'qwert', 'ahmoq', 'ahm0q', 'kitob1', "'kitob", "ma''no", 'kitoblar', 'kitobb', 'ab', 'sh', 'abcdefghijk'];
    const decks: string[][] = [];
    for (let i = 0; i < 1500; i++) {
      const n = rng.next() < 0.9 ? 5 : rng.int(0, 7);
      decks.push(Array.from({ length: n }, () => (rng.next() < 0.15 ? rng.pick(noise) : rng.pick(words))));
    }
    const structural = new Set(['WRONG_COUNT', 'EMPTY', 'TOO_SHORT', 'TOO_LONG', 'INVALID_CHAR', 'BAD_APOSTROPHE', 'REPEATED_CHAR_RUN', 'TOO_FEW_DISTINCT', 'DUPLICATE_WORD', 'TOTAL_TOO_SMALL', 'TOTAL_TOO_LARGE']);
    for (const g of ['kids', 'teen', 'pro'] as const) {
      for (const d of decks) {
        const c = core.validateLifeWords(d, { dictionary: lexicon, ageMode: dict.toCoreAgeMode(g) });
        const o = dict.validateLifeWords(d, { ageGroup: g, lexicon });
        if (!c.ok) expect(o.ok).toBe(false);
        expect(o.words).toEqual(c.words);
        expect(o.lengths).toEqual(c.lengths);
        expect(o.total).toBe(c.total);
        const ours = new Set(o.issues.map((x) => `${x.code}#${x.wordIndex ?? ''}`));
        for (const x of c.issues) if (structural.has(x.code)) expect(ours.has(`${x.code}#${x.wordIndex ?? ''}`)).toBe(true);
        // bir xil kod — bir xil o‘zbekcha xabar
        for (const x of c.issues) {
          const m = o.issues.find((y) => y.code === x.code && y.wordIndex === x.wordIndex);
          if (m && structural.has(x.code)) expect(m.message).toBe(x.message);
        }
      }
    }
  });

  it('Lexicon yadroning Dictionary interfeysi sifatida ishlaydi (createBattle)', async () => {
    const core = await loadCore();
    const lexicon = dict.getDefaultLexicon();
    const a = dict.generateBalancedDeck('p1', { ageGroup: 'kids' });
    const b = dict.generateBalancedDeck('p2', { ageGroup: 'kids' });
    const { state, events } = core.createBattle({
      matchId: 'm_compat',
      arena: 'bot',
      ageMode: 'kids',
      players: [{ id: 'u1', words: a.display }, { id: 'u2', words: b.words }],
      nowMs: 0,
      dictionary: lexicon,
    });
    expect(events[0].type).toBe('SESSION_START');
    expect(state.players.map((p: { words: { text: string }[] }) => p.words.map((w) => w.text))).toEqual([a.words, b.words]);
    // yadroning qora ro‘yxati (axmoq ham) bizning filtrimizda bloklanadi
    for (const w of core.SAMPLE_BANNED_WORDS) expect(lexicon.isBanned(w)).toBe(true);
  });

  it('generateBalancedDeck — 300 seed × 3 yosh guruhi, hammasi yadro tekshiruvidan o‘tadi', async () => {
    const core = await loadCore();
    const lexicon = dict.getDefaultLexicon();
    for (const g of ['kids', 'teen', 'pro'] as const) {
      for (let s = 0; s < 300; s++) {
        const deck = dict.generateBalancedDeck(s, { ageGroup: g });
        const r = core.validateLifeWords(deck.words, { dictionary: lexicon, ageMode: dict.toCoreAgeMode(g) });
        expect(r.issues).toEqual([]);
        // yadroning namunaviy lug‘ati bilan emas — faqat tuzilma qoidalari
        expect(core.validateLifeWords(deck.display).ok).toBe(true);
      }
    }
  });
});

describe('segmentUzbekLetters', () => {
  it('birliklar soni har doim splitUzbekLetters (yadro algoritmi) bilan bir xil', () => {
    for (const s of fuzzStrings(5000)) {
      const c = dict.normalizeText(s);
      expect(dict.segmentUzbekLetters(c).length).toBe(dict.splitUzbekLetters(c).length);
      expect(dict.segmentUzbekLetters(c).join('')).toBe(c);
    }
  });
});
