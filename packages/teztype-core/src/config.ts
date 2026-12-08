/**
 * TezType jang yadrosining markazlashgan sozlamalari.
 *
 * Barcha raqamli qiymatlar loyiha hujjati (v2.0, 3.9-bo‘lim) dagi boshlang‘ich
 * qiymatlardir va playtestdan keyin shu fayl orqali o‘zgartiriladi.
 * «QAROR» deb belgilangan joylar — hujjatda ochiq qolgan, yadroda qabul
 * qilingan talqinlar.
 */

export type ArenaType = 'bot' | 'public' | 'friends';
export type AgeMode = 'standard' | 'kids';

/** Jon so‘zi uzunligi qanday o‘lchanadi. */
export type LengthUnit =
  /** Har bir tugma bosilishi = 1 (o‘ = o + ' = 2). Hujjat 4.2 bilan mos. */
  | 'keystrokes'
  /** O‘zbek harfi = 1 (oʻ, gʻ, sh, ch, ng — bittadan). */
  | 'letters';

export interface TezTypeConfig {
  lifeWords: {
    /** Har bir o‘yinchidagi jon so‘zlari soni (bolalar rejimida ham). */
    count: number;
    minLength: number;
    maxLength: number;
    /** 5 ta so‘zning umumiy harf byudjeti. */
    minTotalLength: number;
    maxTotalLength: number;
    lengthUnit: LengthUnit;
    /** Bir xil belgi ketma-ket ko‘pi bilan necha marta kelishi mumkin. */
    maxSameCharRun: number;
    /** So‘zda kamida nechta har xil harf bo‘lishi kerak. */
    minDistinctLetters: number;
    /** 5 ta so‘z bir-biridan farq qilishi shartmi. */
    requireUnique: boolean;
    /** Ruxsat etilgan belgilar (normalizatsiyadan keyin, kanonik apostrof bilan). */
    allowedChars: string;
  };
  /** Har bir jon so‘zidagi zirh qatlamlari soni. */
  layers: Record<AgeMode, number>;
  restore: {
    /** 1 qatlamni tiklash uchun o‘z so‘zini necha marta ketma-ket xatosiz yozish kerak. */
    cleanTypingsPerLayer: number;
    /** Bir jangda tiklanadigan qatlamlar chegarasi. */
    maxLayersPerBattle: number;
    /**
     * QAROR: ketma-ket xatosiz yozish hisoblagichi faqat joriy so‘z uchun
     * yuritiladi va rejim almashtirilganda nolga tushadi.
     */
    resetStreakOnModeSwitch: boolean;
  };
  modeSwitch: {
    /** Rejim almashtirgandan keyin qayta almashtirib bo‘lmaydigan vaqt. */
    cooldownMs: number;
    /** Yarim yozilgan so‘z rejim almashganda qancha vaqt saqlanadi. */
    partialHoldMs: number;
  };
  shadow: {
    /** Raqib xato qilganda yoki rejim almashtirganda soya qancha vaqtda yo‘qoladi. */
    fadeMs: number;
  };
  errors: {
    /**
     * Xatodan keyingi vaqt jazosi: shu muddat ichida bosilgan tugmalar qabul
     * qilinmaydi. QAROR: hujjatda qiymat berilmagan, 250 ms boshlang‘ich qiymat.
     * Bolalar rejimida 0 (o‘chirilgan).
     */
    penaltyMs: Record<AgeMode, number>;
  };
  /** Jang vaqti (ms). `null` — cheksiz. */
  timeLimitMs: Record<ArenaType, number | null>;
  /** Bolalar rejimida vaqt chegarasi o‘chiriladimi. */
  kidsUnlimitedTime: boolean;
  disconnect: {
    /** Shundan ortiq uzilish — texnik mag‘lubiyat. */
    timeoutMs: number;
  };
  normalization: {
    /** Kanonik apostrof/tutuq belgisiga keltiriladigan variantlar. */
    apostropheVariants: readonly string[];
    /** Ichki taqqoslash uchun kanonik belgi. */
    canonicalApostrophe: string;
    /** Katta-kichik harf farqlanadimi (standartda yo‘q). */
    caseSensitive: boolean;
  };
}

export const DEFAULT_CONFIG: TezTypeConfig = deepFreeze({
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
    // Lotin a–z (o‘zbek alifbosi va o‘zlashma so‘zlar) + kanonik tutuq.
    allowedChars: "abcdefghijklmnopqrstuvwxyz'",
  },
  layers: { standard: 3, kids: 2 },
  restore: {
    cleanTypingsPerLayer: 2,
    maxLayersPerBattle: 4,
    resetStreakOnModeSwitch: true,
  },
  modeSwitch: { cooldownMs: 1000, partialHoldMs: 3000 },
  shadow: { fadeMs: 3000 },
  errors: { penaltyMs: { standard: 250, kids: 0 } },
  timeLimitMs: { bot: 3 * 60_000, public: 4 * 60_000, friends: 4 * 60_000 },
  kidsUnlimitedTime: true,
  disconnect: { timeoutMs: 15_000 },
  normalization: {
    apostropheVariants: ["'", '‘', '’', 'ʻ', 'ʼ', '`', '´'],
    canonicalApostrophe: "'",
    caseSensitive: false,
  },
});

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[]
    ? T[K]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

/** Standart sozlamalarga qisman o‘zgartirishlarni qo‘shib, yangi config qaytaradi. */
export function createConfig(overrides: DeepPartial<TezTypeConfig> = {}): TezTypeConfig {
  return deepFreeze(deepMerge(DEFAULT_CONFIG, overrides) as TezTypeConfig);
}

/**
 * Bitta jang uchun yakuniy (tekis) qoidalar. Jang holatiga saqlanadi,
 * shuning uchun holat JSON sifatida to‘liq serializatsiya qilinadi.
 */
export interface BattleRules {
  arena: ArenaType;
  ageMode: AgeMode;
  lifeWordCount: number;
  layersPerWord: number;
  restoreTypingsPerLayer: number;
  restoreLimit: number;
  resetStreakOnModeSwitch: boolean;
  modeSwitchCooldownMs: number;
  partialHoldMs: number;
  shadowFadeMs: number;
  errorPenaltyMs: number;
  timeLimitMs: number | null;
  disconnectTimeoutMs: number;
  apostropheVariants: string[];
  canonicalApostrophe: string;
  caseSensitive: boolean;
}

export function resolveRules(
  config: TezTypeConfig,
  arena: ArenaType,
  ageMode: AgeMode,
): BattleRules {
  const kids = ageMode === 'kids';
  return {
    arena,
    ageMode,
    lifeWordCount: config.lifeWords.count,
    layersPerWord: config.layers[ageMode],
    restoreTypingsPerLayer: config.restore.cleanTypingsPerLayer,
    restoreLimit: config.restore.maxLayersPerBattle,
    resetStreakOnModeSwitch: config.restore.resetStreakOnModeSwitch,
    modeSwitchCooldownMs: config.modeSwitch.cooldownMs,
    partialHoldMs: config.modeSwitch.partialHoldMs,
    shadowFadeMs: config.shadow.fadeMs,
    errorPenaltyMs: config.errors.penaltyMs[ageMode],
    timeLimitMs: kids && config.kidsUnlimitedTime ? null : config.timeLimitMs[arena],
    disconnectTimeoutMs: config.disconnect.timeoutMs,
    apostropheVariants: [...config.normalization.apostropheVariants],
    canonicalApostrophe: config.normalization.canonicalApostrophe,
    caseSensitive: config.normalization.caseSensitive,
  };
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
