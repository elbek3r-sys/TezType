/**
 * Balansli jon so‘zlari to‘plami generatori.
 *
 * `generateBalancedDeck(seed)` — bir xil seed + bir xil lug‘at + bir xil
 * sozlama → har doim aynan bir xil 5 talik to‘plam (Math.random yo‘q, lug‘at
 * so‘z bo‘yicha tartiblangan). Qaytarilgan to‘plam har doim
 * `validateLifeWords` dan (va demak @teztype/core tekshiruvidan) o‘tadi;
 * imkoni bo‘lmasa `DeckGenerationError` tashlanadi.
 *
 * Balans: jami uzunlik [30, 40] oralig‘idan seed bo‘yicha tanlanadi va
 * yosh guruhiga mos qiyinlik profili (masalan, pro: easy, medium, medium,
 * hard, hard) bo‘yicha so‘zlar olinadi.
 */

import { DEFAULT_DICTIONARY_CONFIG, type AgeGroup, type Difficulty, type DictionaryConfig } from './config.js';
import { getDefaultLexicon, type Lexicon, type WordEntry } from './lexicon.js';
import { createRng, type Seed } from './rng.js';
import { similarityReason } from './similarity.js';
import { validateLifeWord, validateLifeWords, type LifeWordsValidation } from './validation.js';

export interface DeckOptions {
  /** Standart: `pro`. */
  ageGroup?: AgeGroup;
  lexicon?: Lexicon;
  config?: DictionaryConfig;
  /** Faqat shu teglardagi so‘zlar (masalan, ['hayvonlar', 'mevalar']). */
  tags?: readonly string[];
  /** Qiyinlik profilini almashtirish (uzunligi `lifeWords.count` ga teng). */
  difficultyProfile?: readonly Difficulty[];
}

export interface BalancedDeck {
  seed: string;
  ageGroup: AgeGroup;
  /** Kanonik so‘zlar (yadroga beriladi). */
  words: string[];
  /** Ekran ko‘rinishi (oʻ, gʻ, ʼ). */
  display: string[];
  entries: WordEntry[];
  /** Har bir so‘z uzunligi (`lifeWords.lengthUnit` bo‘yicha). */
  lengths: number[];
  total: number;
  difficulties: Difficulty[];
  /** Profil bajarildimi (yo‘q bo‘lsa — profilsiz zaxira yo‘l bilan topilgan). */
  profileMatched: boolean;
  /** Nechanchi urinishda topildi (diagnostika). */
  attempts: number;
  validation: LifeWordsValidation;
}

export class DeckGenerationError extends Error {
  constructor(
    message: string,
    public readonly poolSize: number,
  ) {
    super(message);
    this.name = 'DeckGenerationError';
  }
}

const poolCache = new WeakMap<Lexicon, WeakMap<DictionaryConfig, Map<string, readonly WordEntry[]>>>();

/**
 * Jon so‘zi sifatida yaroqli nomzodlar (tekshiruvdan o‘tgan, tartiblangan).
 * Natija lug‘at + sozlama + yosh guruhi + teglar bo‘yicha keshlanadi
 * (lug‘at o‘zgarmas, shuning uchun kesh xavfsiz).
 */
export function deckCandidatePool(opts: DeckOptions = {}): readonly WordEntry[] {
  const config = opts.config ?? DEFAULT_DICTIONARY_CONFIG;
  const lexicon = opts.lexicon ?? getDefaultLexicon();
  const ageGroup = opts.ageGroup ?? 'pro';
  const key = `${ageGroup}|${opts.tags ? [...opts.tags].sort().join(',') : '*'}`;
  let byConfig = poolCache.get(lexicon);
  if (!byConfig) poolCache.set(lexicon, (byConfig = new WeakMap()));
  let byKey = byConfig.get(config);
  if (!byKey) byConfig.set(config, (byKey = new Map()));
  const cached = byKey.get(key);
  if (cached) return cached;
  const base = lexicon.lifeWordChoices(ageGroup, opts.tags ? { tags: opts.tags } : {});
  const pool = Object.freeze(base.filter((e) => validateLifeWord(e.word, { config, ageGroup, lexicon }).issues.length === 0));
  byKey.set(key, pool);
  return pool;
}

export function generateBalancedDeck(seed: Seed, opts: DeckOptions = {}): BalancedDeck {
  const config = opts.config ?? DEFAULT_DICTIONARY_CONFIG;
  const lexicon = opts.lexicon ?? getDefaultLexicon();
  const ageGroup = opts.ageGroup ?? 'pro';
  const rules = config.lifeWords;
  const count = rules.count;
  const lenOf = (e: WordEntry) => (rules.lengthUnit === 'letters' ? e.letters : e.keystrokes);

  const pool = deckCandidatePool({ ...opts, config, lexicon, ageGroup });
  if (pool.length < count) {
    throw new DeckGenerationError(`Jon so‘zlari uchun nomzodlar yetarli emas (${pool.length} < ${count}).`, pool.length);
  }
  const lengths = pool.map(lenOf);
  const minL = Math.min(...lengths);
  const maxL = Math.max(...lengths);
  const lo = Math.max(rules.minTotalLength, count * minL);
  const hi = Math.min(rules.maxTotalLength, count * maxL);
  if (lo > hi) {
    throw new DeckGenerationError(`Nomzodlar uzunligi bilan jami ${rules.minTotalLength}–${rules.maxTotalLength} byudjetga yetib bo‘lmaydi.`, pool.length);
  }

  const profile = opts.difficultyProfile ?? config.deck.difficultyProfile[ageGroup];
  const rng = createRng(seed);
  const maxAttempts = config.deck.maxAttempts;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    // Birinchi yarmida qiyinlik profili talab qilinadi, keyin — yo‘q.
    const useProfile = profile.length === count && attempt <= Math.ceil(maxAttempts / 2);
    const target = rng.int(lo, hi);
    const slotDiffs = useProfile ? rng.shuffle(profile) : [];
    const chosen: WordEntry[] = [];
    let sum = 0;
    for (let slot = 0; slot < count; slot++) {
      const left = count - slot - 1;
      const need = target - sum;
      const cands = pool.filter((e) => {
        const L = lenOf(e);
        const rest = need - L;
        if (rest < left * minL || rest > left * maxL) return false;
        if (left === 0 && rest !== 0) return false;
        if (useProfile && e.difficulty !== slotDiffs[slot]) return false;
        return chosen.every((c) => c.word !== e.word && similarityReason(c.word, e.word, rules.similarity) === null);
      });
      if (cands.length === 0) break;
      const pick = rng.pick(cands);
      chosen.push(pick);
      sum += lenOf(pick);
    }
    if (chosen.length !== count) continue;
    const words = chosen.map((e) => e.word);
    const validation = validateLifeWords(words, { config, ageGroup, lexicon });
    if (!validation.ok) continue;
    return {
      seed: String(seed),
      ageGroup,
      words,
      display: chosen.map((e) => e.displayWord),
      entries: chosen,
      lengths: validation.lengths,
      total: validation.total,
      difficulties: chosen.map((e) => e.difficulty),
      profileMatched: useProfile,
      attempts: attempt,
      validation,
    };
  }
  throw new DeckGenerationError(`${maxAttempts} urinishda yaroqli to‘plam topilmadi (nomzodlar: ${pool.length}).`, pool.length);
}
