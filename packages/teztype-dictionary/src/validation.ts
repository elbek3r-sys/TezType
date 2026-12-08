/**
 * Jon so‘zlari tekshiruvi (hujjat 3.2).
 *
 * @teztype/core `validateLifeWords` ning USTKI TO‘PLAMI: yadrodagi barcha
 * qoidalar (bir xil kodlar va xabarlar) + qo‘shimcha:
 *  - SIMILAR_WORDS — 5 ta so‘z bir-biriga o‘xshash bo‘lmasin (tahrir masofasi ≤ 1
 *    yoki biri ikkinchisining boshlanishi);
 *  - NOT_AGE_APPROPRIATE — so‘z yosh guruhiga mos emas (teen uchun pro so‘zi);
 *  - BANNED_WORD — obfuskatsiyaga chidamli filtr (leet, takror harf, apostrof,
 *    kirill harflari).
 * Shu sababli bu yerdan o‘tgan to‘plam yadro tekshiruvidan ham albatta o‘tadi.
 */

import { DEFAULT_DICTIONARY_CONFIG, type AgeGroup, type DictionaryConfig } from './config.js';
import type { Moderator } from './blocklist.js';
import { getDefaultLexicon, type Lexicon } from './lexicon.js';
import { normalizeText, wordLength } from './normalize.js';
import { similarityReason } from './similarity.js';

export type LifeWordIssueCode =
  | 'WRONG_COUNT'
  | 'EMPTY'
  | 'TOO_SHORT'
  | 'TOO_LONG'
  | 'INVALID_CHAR'
  | 'BAD_APOSTROPHE'
  | 'REPEATED_CHAR_RUN'
  | 'TOO_FEW_DISTINCT'
  | 'DUPLICATE_WORD'
  | 'BANNED_WORD'
  | 'NOT_IN_DICTIONARY'
  | 'NOT_KIDS_APPROVED'
  | 'TOTAL_TOO_SMALL'
  | 'TOTAL_TOO_LARGE'
  // yadroda yo‘q:
  | 'SIMILAR_WORDS'
  | 'NOT_AGE_APPROPRIATE';

export interface LifeWordIssue {
  code: LifeWordIssueCode;
  wordIndex?: number;
  word?: string;
  /** SIMILAR_WORDS uchun: o‘xshash so‘z indeksi. */
  otherIndex?: number;
  message: string;
}

export interface LifeWordsValidation {
  ok: boolean;
  words: string[];
  lengths: number[];
  total: number;
  issues: LifeWordIssue[];
}

export interface ValidateLifeWordsOptions {
  config?: DictionaryConfig;
  /** Standart: `pro`. */
  ageGroup?: AgeGroup;
  /**
   * Lug‘at. Berilmasa — boshlang‘ich lug‘at. `null` — lug‘at tekshiruvi
   * o‘tkazilmaydi (moderatsiya filtri baribir ishlaydi).
   */
  lexicon?: Lexicon | null;
  /** Standart: lug‘atning moderatori (lug‘at `null` bo‘lsa — boshlang‘ich lug‘atniki). */
  moderator?: Moderator;
}

/** Bitta so‘zni tekshiradi (to‘plam qoidalarisiz). */
export function validateLifeWord(
  raw: string,
  opts: ValidateLifeWordsOptions = {},
  wordIndex?: number,
): { word: string; length: number; issues: LifeWordIssue[] } {
  const config = opts.config ?? DEFAULT_DICTIONARY_CONFIG;
  const rules = config.lifeWords;
  const ap = config.normalization.canonicalApostrophe;
  const ageGroup = opts.ageGroup ?? 'pro';
  const lexicon = opts.lexicon === undefined ? getDefaultLexicon() : opts.lexicon;
  const moderator = opts.moderator ?? lexicon?.moderator ?? getDefaultLexicon().moderator;

  const word = normalizeText(raw, config.normalization);
  const issues: LifeWordIssue[] = [];
  const at = (code: LifeWordIssueCode, message: string) =>
    issues.push({ code, message, word, ...(wordIndex === undefined ? {} : { wordIndex }) });

  if (word.length === 0) {
    at('EMPTY', 'So‘z bo‘sh bo‘lmasligi kerak.');
    return { word, length: 0, issues };
  }

  const chars = [...word];
  const allowed = new Set([...rules.allowedChars]);
  const bad = [...new Set(chars.filter((c) => !allowed.has(c)))];
  if (bad.length > 0) {
    at('INVALID_CHAR', `Ruxsat etilmagan belgi(lar): ${bad.join(' ')}. Faqat lotin harflari va tutuq belgisi mumkin.`);
  }

  if (chars[0] === ap || chars.some((c, i) => c === ap && chars[i + 1] === ap)) {
    at('BAD_APOSTROPHE', 'Tutuq belgisi so‘z boshida yoki ketma-ket kelmasligi kerak.');
  }

  const length = wordLength(word, rules.lengthUnit, ap);
  if (length < rules.minLength) at('TOO_SHORT', `So‘z kamida ${rules.minLength} harf bo‘lishi kerak (hozir ${length}).`);
  if (length > rules.maxLength) at('TOO_LONG', `So‘z ko‘pi bilan ${rules.maxLength} harf bo‘lishi kerak (hozir ${length}).`);

  let run = 1;
  for (let i = 1; i < chars.length; i++) {
    run = chars[i] === chars[i - 1] ? run + 1 : 1;
    if (run > rules.maxSameCharRun) {
      at('REPEATED_CHAR_RUN', `Bir xil harf ketma-ket ${rules.maxSameCharRun} martadan ko‘p kelmasligi kerak.`);
      break;
    }
  }

  const distinct = new Set(chars.filter((c) => c !== ap)).size;
  if (distinct < rules.minDistinctLetters) {
    at('TOO_FEW_DISTINCT', `So‘zda kamida ${rules.minDistinctLetters} xil harf bo‘lishi kerak.`);
  }

  // Filtr: xom kiritma ham, kanonik shakl ham (leet/raqamli variantlar uchun).
  if (moderator.isBlocked(raw, ageGroup) || moderator.isBlocked(word, ageGroup)) {
    at('BANNED_WORD', 'Bu so‘zdan foydalanib bo‘lmaydi.');
  } else if (lexicon) {
    if (ageGroup === 'kids') {
      if (!lexicon.isKidsApproved(word)) at('NOT_KIDS_APPROVED', 'Bolalar rejimida so‘z tayyor ro‘yxatdan tanlanadi.');
    } else if (!lexicon.has(word)) {
      at('NOT_IN_DICTIONARY', 'So‘z lug‘atda topilmadi.');
    } else if (!lexicon.isAllowedFor(word, ageGroup)) {
      at('NOT_AGE_APPROPRIATE', 'Bu so‘z sizning yosh guruhingiz uchun mos emas.');
    }
  }

  return { word, length, issues };
}

/** 5 ta jon so‘zini to‘liq tekshiradi. */
export function validateLifeWords(rawWords: readonly string[], opts: ValidateLifeWordsOptions = {}): LifeWordsValidation {
  const config = opts.config ?? DEFAULT_DICTIONARY_CONFIG;
  const rules = config.lifeWords;
  const issues: LifeWordIssue[] = [];
  const words: string[] = [];
  const lengths: number[] = [];

  if (rawWords.length !== rules.count) {
    issues.push({ code: 'WRONG_COUNT', message: `Aynan ${rules.count} ta jon so‘zi kerak (hozir ${rawWords.length}).` });
  }

  rawWords.forEach((raw, i) => {
    const r = validateLifeWord(raw, opts, i);
    words.push(r.word);
    lengths.push(r.length);
    issues.push(...r.issues);
  });

  if (rules.requireUnique) {
    const seen = new Map<string, number>();
    words.forEach((w, i) => {
      if (w.length === 0) return;
      if (seen.has(w)) {
        issues.push({ code: 'DUPLICATE_WORD', wordIndex: i, word: w, message: `So‘z takrorlangan (${seen.get(w)! + 1}-so‘z bilan bir xil).` });
      } else {
        seen.set(w, i);
      }
    });
  }

  const total = lengths.reduce((a, b) => a + b, 0);
  if (rawWords.length === rules.count) {
    if (total < rules.minTotalLength) {
      issues.push({ code: 'TOTAL_TOO_SMALL', message: `${rules.count} ta so‘zning jami harfi kamida ${rules.minTotalLength} bo‘lishi kerak (hozir ${total}).` });
    }
    if (total > rules.maxTotalLength) {
      issues.push({ code: 'TOTAL_TOO_LARGE', message: `${rules.count} ta so‘zning jami harfi ko‘pi bilan ${rules.maxTotalLength} bo‘lishi kerak (hozir ${total}).` });
    }
  }

  // O‘xshashlik (har bir juftlik bir marta; teng so‘zlar DUPLICATE_WORD da).
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j < words.length; j++) {
      const reason = similarityReason(words[i]!, words[j]!, rules.similarity);
      if (reason) {
        issues.push({
          code: 'SIMILAR_WORDS',
          wordIndex: j,
          otherIndex: i,
          word: words[j]!,
          message:
            reason === 'prefix'
              ? `${i + 1}- va ${j + 1}-so‘zdan biri ikkinchisining boshi — boshqa so‘z tanlang.`
              : `${j + 1}-so‘z ${i + 1}-so‘zga juda o‘xshash — boshqa so‘z tanlang.`,
        });
      }
    }
  }

  return { ok: issues.length === 0, words, lengths, total, issues };
}
