/**
 * Jon so‘zlari validatsiyasi (hujjat 3.2).
 */

import { DEFAULT_CONFIG, type AgeMode, type TezTypeConfig } from './config.js';
import type { Dictionary } from './dictionary.js';
import { normalizeText, wordLength, type NormalizeOptions } from './normalize.js';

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
  | 'TOTAL_TOO_LARGE';

export interface LifeWordIssue {
  code: LifeWordIssueCode;
  /** Muammoli so‘z indeksi; butun to‘plamga tegishli bo‘lsa — yo‘q. */
  wordIndex?: number;
  word?: string;
  /** O‘zbekcha tushuntirish (UI da ko‘rsatish mumkin). */
  message: string;
}

export interface LifeWordsValidation {
  ok: boolean;
  /** Kanonik shakldagi so‘zlar (kiritish tartibida). */
  words: string[];
  /** Har bir so‘z uzunligi (config dagi o‘lchov birligida). */
  lengths: number[];
  total: number;
  issues: LifeWordIssue[];
}

export interface ValidateOptions {
  config?: TezTypeConfig;
  ageMode?: AgeMode;
  /** Berilmasa lug‘at va qora ro‘yxat tekshiruvi o‘tkazib yuboriladi. */
  dictionary?: Dictionary;
}

export function normalizeOptionsFromConfig(config: TezTypeConfig): NormalizeOptions {
  return {
    apostropheVariants: config.normalization.apostropheVariants,
    canonicalApostrophe: config.normalization.canonicalApostrophe,
    caseSensitive: config.normalization.caseSensitive,
  };
}

/** Bitta so‘zning o‘ziga xos qoidalarini tekshiradi (to‘plam qoidalarisiz). */
export function validateLifeWord(
  raw: string,
  opts: ValidateOptions = {},
  wordIndex?: number,
): { word: string; length: number; issues: LifeWordIssue[] } {
  const config = opts.config ?? DEFAULT_CONFIG;
  const rules = config.lifeWords;
  const ap = config.normalization.canonicalApostrophe;
  const word = normalizeText(raw, normalizeOptionsFromConfig(config));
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

  if (opts.dictionary) {
    if (opts.dictionary.isBanned(word)) {
      at('BANNED_WORD', 'Bu so‘zdan foydalanib bo‘lmaydi.');
    } else if (opts.ageMode === 'kids') {
      if (!opts.dictionary.isKidsApproved(word)) at('NOT_KIDS_APPROVED', 'Bolalar rejimida so‘z tayyor ro‘yxatdan tanlanadi.');
    } else if (!opts.dictionary.has(word)) {
      at('NOT_IN_DICTIONARY', 'So‘z lug‘atda topilmadi.');
    }
  }

  return { word, length, issues };
}

/** 5 ta jon so‘zini to‘liq tekshiradi (har bir so‘z + to‘plam qoidalari). */
export function validateLifeWords(rawWords: readonly string[], opts: ValidateOptions = {}): LifeWordsValidation {
  const config = opts.config ?? DEFAULT_CONFIG;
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

  return { ok: issues.length === 0, words, lengths, total, issues };
}

export class LifeWordsInvalidError extends Error {
  constructor(
    public readonly playerId: string,
    public readonly issues: LifeWordIssue[],
  ) {
    super(`Jon so‘zlari yaroqsiz (${playerId}): ${issues.map((i) => i.code).join(', ')}`);
    this.name = 'LifeWordsInvalidError';
  }
}
