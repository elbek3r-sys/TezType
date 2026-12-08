/**
 * @teztype/dictionary sozlamalari.
 *
 * `normalization` va `lifeWords` bo‘limlaridagi qiymatlar @teztype/core
 * `DEFAULT_CONFIG` bilan aynan bir xil (moslik testlarda tekshiriladi).
 * Yadro sozlamasi o‘zgartirilsa, `fromCoreConfig()` orqali shu modulga ham
 * o‘tkaziladi — ikkala paket bir xil qoidada ishlaydi.
 */

/** Yosh guruhlari (hujjat 7.1): kids 6–12, teen 13–17, pro 18+. */
export type AgeGroup = 'kids' | 'teen' | 'pro';
export const AGE_GROUPS: readonly AgeGroup[] = Object.freeze(['kids', 'teen', 'pro']);

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = Object.freeze(['easy', 'medium', 'hard']);

/** Uzunlik birligi (yadrodagi `LengthUnit` bilan bir xil). */
export type LengthUnit = 'keystrokes' | 'letters';

export interface NormalizationConfig {
  /** Kanonik belgiga keltiriladigan apostrof/tutuq variantlari. */
  apostropheVariants: readonly string[];
  /** Ichki taqqoslash uchun kanonik belgi. */
  canonicalApostrophe: string;
  /** Katta-kichik harf farqlanadimi. */
  caseSensitive: boolean;
}

export interface LifeWordRules {
  count: number;
  minLength: number;
  maxLength: number;
  minTotalLength: number;
  maxTotalLength: number;
  lengthUnit: LengthUnit;
  maxSameCharRun: number;
  minDistinctLetters: number;
  requireUnique: boolean;
  allowedChars: string;
  /** Yadroda yo‘q, qo‘shimcha: 5 ta so‘z bir-biriga «o‘xshash» bo‘lmasligi. */
  similarity: {
    /** Tahrir masofasi (Damerau–Levenshtein) shu qiymatdan oshmasa — o‘xshash. 0 — o‘chirilgan. */
    maxEditDistance: number;
    /** Bir so‘z boshqasining boshlanishi bo‘lsa (kitob / kitoblar) — o‘xshash. */
    forbidPrefix: boolean;
  };
}

export interface DifficultyConfig {
  /** score <= easyMax → easy; score <= mediumMax → medium; aks holda hard. */
  easyMax: number;
  mediumMax: number;
  weights: {
    keystroke: number;
    /** sh, ch, ng, oʻ, gʻ birikmalari. */
    digraph: number;
    /** Alohida tutuq belgisi (maʼno). */
    tutuq: number;
    /** Ketma-ket ikki tugma bir barmoq bilan (masalan, "ed", "ju"). */
    sameFinger: number;
    /** Yuqori ↔ pastki qator sakrashi. */
    rowJump: number;
    /** Jimjiloq tugmalari (a dan tashqari): q, z, p, '. */
    pinky: number;
    /** Asosiy qatordan tashqaridagi tugma. */
    offHome: number;
  };
}

export interface DeckConfig {
  /**
   * Yosh guruhi bo‘yicha qiyinlik «profili» (yumshoq talab: avval shu
   * profilga mos to‘plam izlanadi, topilmasa profilsiz).
   */
  difficultyProfile: Record<AgeGroup, readonly Difficulty[]>;
  /** Bitta seed uchun urinishlar soni. */
  maxAttempts: number;
}

export interface DictionaryConfig {
  normalization: NormalizationConfig;
  lifeWords: LifeWordRules;
  difficulty: DifficultyConfig;
  deck: DeckConfig;
  /** Lug‘atga kiritiladigan so‘zlar chegarasi (tugmalarda). */
  lexicon: { minKeystrokes: number; maxKeystrokes: number };
}

export const DEFAULT_DICTIONARY_CONFIG: DictionaryConfig = deepFreeze({
  normalization: {
    apostropheVariants: ["'", '‘', '’', 'ʻ', 'ʼ', '`', '´'],
    canonicalApostrophe: "'",
    caseSensitive: false,
  },
  lifeWords: {
    count: 5,
    minLength: 5,
    maxLength: 10,
    minTotalLength: 30,
    maxTotalLength: 40,
    lengthUnit: 'keystrokes',
    maxSameCharRun: 2,
    minDistinctLetters: 3,
    requireUnique: true,
    allowedChars: "abcdefghijklmnopqrstuvwxyz'",
    similarity: { maxEditDistance: 1, forbidPrefix: true },
  },
  difficulty: {
    easyMax: 9,
    mediumMax: 13,
    weights: {
      keystroke: 1,
      digraph: 0.5,
      tutuq: 1,
      sameFinger: 1.5,
      rowJump: 1,
      pinky: 0.75,
      offHome: 0.25,
    },
  },
  deck: {
    difficultyProfile: {
      kids: ['easy', 'easy', 'medium', 'medium', 'medium'],
      teen: ['easy', 'medium', 'medium', 'medium', 'hard'],
      pro: ['easy', 'medium', 'medium', 'hard', 'hard'],
    },
    maxAttempts: 200,
  },
  lexicon: { minKeystrokes: 2, maxKeystrokes: 24 },
} satisfies DictionaryConfig);

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[]
    ? T[K]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

/** Standart sozlamalarga qisman o‘zgartirish qo‘shib, yangi (muzlatilgan) config qaytaradi. */
export function createDictionaryConfig(overrides: DeepPartial<DictionaryConfig> = {}): DictionaryConfig {
  return deepFreeze(deepMerge(DEFAULT_DICTIONARY_CONFIG, overrides) as DictionaryConfig);
}

/** @teztype/core `TezTypeConfig` ning shu modulga kerakli qismi (tuzilmaviy tur). */
export interface CoreConfigLike {
  normalization: NormalizationConfig;
  lifeWords: Omit<LifeWordRules, 'similarity'>;
}

/**
 * Yadro sozlamasidan lug‘at sozlamasini yasaydi: normalizatsiya va jon so‘zi
 * qoidalari yadrodan olinadi, qolgani standart (yoki `overrides`).
 */
export function fromCoreConfig(core: CoreConfigLike, overrides: DeepPartial<DictionaryConfig> = {}): DictionaryConfig {
  const base = createDictionaryConfig({
    normalization: { ...core.normalization, apostropheVariants: [...core.normalization.apostropheVariants] },
    lifeWords: { ...core.lifeWords },
  });
  return deepFreeze(deepMerge(base, overrides) as DictionaryConfig);
}

/** Yosh guruhlari tartibi: kids < teen < pro. */
export function ageRank(g: AgeGroup): number {
  return g === 'kids' ? 0 : g === 'teen' ? 1 : 2;
}

/** `wordGroup` (so‘z mos keladigan eng kichik guruh) `viewer` guruhi uchun mosmi. */
export function isAgeSuitable(wordGroup: AgeGroup, viewer: AgeGroup): boolean {
  return ageRank(wordGroup) <= ageRank(viewer);
}

/** Yadroning `AgeMode` qiymatiga o‘tkazish. */
export function toCoreAgeMode(g: AgeGroup): 'kids' | 'standard' {
  return g === 'kids' ? 'kids' : 'standard';
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function deepMerge(base: unknown, over: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(over)) return over === undefined ? base : over;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (v === undefined) continue;
    out[k] = deepMerge(base[k], v);
  }
  return out;
}

function deepFreeze<T>(obj: T): T {
  if (typeof obj === 'object' && obj !== null && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const v of Object.values(obj)) deepFreeze(v);
  }
  return obj;
}
