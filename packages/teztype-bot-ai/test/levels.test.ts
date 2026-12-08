import { createBattle, validateLifeWords } from '@teztype/core';
import { generateBalancedDeck } from '@teztype/dictionary';
import { describe, expect, it } from 'vitest';
import {
  allowedBotLevels, BOT_LEVELS, botDeck, BotLevelNotAllowedError, BotPlayer, createBotPlayer, isBotLevelAllowed,
} from '../src/index.js';
import { lexicon } from './helpers.js';

describe('Bot darajalari jadvali (hujjat 3.10)', () => {
  it('6 daraja: tezlik, xato ehtimoli va tiklash xulqi', () => {
    const rows = Object.values(BOT_LEVELS).map((l) => [l.level, l.name, l.wpm, l.wordErrorRate, l.restore]);
    expect(rows).toEqual([
      [1, 'Yangi', 15, 0.25, 'never'],
      [2, 'Boshlang‘ich', 25, 0.18, 'rare'],
      [3, 'O‘rta', 40, 0.12, 'basic'],
      [4, 'Kuchli', 60, 0.07, 'basic'],
      [5, 'Usta', 85, 0.04, 'smart'],
      [6, 'Afsona', 110, 0.02, 'smart'],
    ]);
  });

  it('jadval o‘zgartirilmaydi (frozen)', () => {
    expect(Object.isFrozen(BOT_LEVELS)).toBe(true);
  });
});

describe('Yosh guruhi cheklovi', () => {
  it('bolalar rejimida faqat 1–3 daraja', () => {
    expect(allowedBotLevels('kids')).toEqual([1, 2, 3]);
    expect(allowedBotLevels('standard')).toEqual([1, 2, 3, 4, 5, 6]);
    expect(allowedBotLevels('teen')).toEqual([1, 2, 3, 4, 5, 6]);
    expect(isBotLevelAllowed(3, 'kids')).toBe(true);
    expect(isBotLevelAllowed(4, 'kids')).toBe(false);
  });

  it('bolalar uchun 4–6 darajali bot yaratib bo‘lmaydi', () => {
    for (const level of [4, 5, 6]) {
      expect(() => createBotPlayer({ id: 'b', level, seed: 1, age: 'kids' })).toThrow(BotLevelNotAllowedError);
    }
    expect(() => createBotPlayer({ id: 'b', level, seed: 1, age: 'kids' })).toThrow(/1–3/);
  });

  it('noto‘g‘ri daraja (0, 7, 2.5) rad etiladi', () => {
    for (const level of [0, 7, 2.5]) expect(() => createBotPlayer({ id: 'b', level, seed: 1 })).toThrow(BotLevelNotAllowedError);
  });
});

const level = 4;

describe('Bot jon so‘zlari — generateBalancedDeck', () => {
  it('so‘zlar @teztype/dictionary dan, seed bilan takrorlanadi', () => {
    const a = createBotPlayer({ id: 'b', level: 3, seed: 'm_1' });
    const b = createBotPlayer({ id: 'b', level: 3, seed: 'm_1' });
    expect(a.words).toEqual(b.words);
    expect(a.words).toEqual(generateBalancedDeck('m_1:deck', { ageGroup: 'pro' }).words);
  });

  it('turli seedlarda turli to‘plamlar', () => {
    const decks = new Set(Array.from({ length: 30 }, (_, i) => createBotPlayer({ id: 'b', level: 2, seed: i }).words.join(',')));
    expect(decks.size).toBeGreaterThan(20);
  });

  it('har doim yadro validatsiyasidan o‘tadi (100 seed × 3 yosh guruhi, lug‘at bilan)', () => {
    for (const age of ['kids', 'teen', 'standard'] as const) {
      for (let i = 0; i < 100; i++) {
        const words = botDeck(`seed${i}`, age);
        const ageMode = age === 'kids' ? 'kids' : 'standard';
        const v = validateLifeWords(words, { ageMode, dictionary: lexicon });
        expect(v.ok, `${age}/${i}: ${JSON.stringify(v)}`).toBe(true);
      }
    }
  });

  it('bolalar boti bolalar to‘plamidan oladi va bolalar jangini yaratadi', () => {
    const bot = createBotPlayer({ id: 'bot', level: 2, seed: 'k1', age: 'kids' });
    expect(bot.words).toEqual(generateBalancedDeck('k1:deck', { ageGroup: 'kids' }).words);
    const kidWords = botDeck('k2', 'kids');
    expect(() =>
      createBattle({ matchId: 'k', arena: 'bot', ageMode: 'kids', players: [{ id: 'h', words: kidWords }, { id: 'bot', words: bot.words }], nowMs: 0, dictionary: lexicon }),
    ).not.toThrow();
  });

  it('maxsus generator yoki tayyor so‘zlar berilishi mumkin', () => {
    const calls: unknown[] = [];
    const bot = createBotPlayer({
      id: 'b', level: 1, seed: 7,
      deckGenerator: (seed, o) => { calls.push([seed, o]); return ['bahor', 'yulduz', 'osmon', 'kapalak', 'olmaxon']; },
    });
    expect(calls).toEqual([['7:deck', { ageGroup: 'pro' }]]);
    expect(bot.words[0]).toBe('bahor');
    expect(createBotPlayer({ id: 'b', level, seed: 1, words: ['a1'] }).words).toEqual(['a1']);
  });

  it('serialize/restore so‘zlarni saqlaydi', () => {
    const b = createBotPlayer({ id: 'b', level: 5, seed: 's' });
    expect(BotPlayer.restore(b.serialize()).words).toEqual(b.words);
  });
});
