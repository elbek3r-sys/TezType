/**
 * Juftlashtirish va mahorat modelining barcha sozlamalari (hujjat 13.6).
 * «QAROR» — hujjatda ochiq qolgan joylar uchun tanlangan talqin.
 */

export type AgeGroup = 'kids' | 'teen' | 'pro';

export type LeagueId = 'yogoch' | 'bronza' | 'kumush' | 'oltin' | 'platina' | 'afsona';

export interface MatchmakingConfig {
  glicko: {
    /** Boshlang‘ich reyting μ. */
    initialRating: number;
    /** Boshlang‘ich noaniqlik RD. */
    initialRd: number;
    /** Boshlang‘ich volatillik σ (Glickman tavsiyasi 0.06). */
    initialVolatility: number;
    /** Tizim konstantasi τ (volatillik o‘zgarishini cheklaydi, 0.3–1.2). */
    tau: number;
    /** Illinois algoritmi aniqligi. */
    epsilon: number;
    /** RD bundan oshmaydi. */
    maxRd: number;
    /** RD bundan kamaymaydi (reyting «qotib» qolmasin). */
    minRd: number;
  };
  /** MB = μ − k·RD. */
  skillK: number;
  matching: {
    /** E bundan kichik yoki (1 − bundan) katta juftlik taqiqlanadi. */
    minExpected: number;
    maxExpected: number;
    /** Boshlang‘ich ruxsat etilgan MB farqi. */
    initialWindow: number;
    /** Har `widenEveryMs` kutishda oyna shuncha kengayadi. */
    widenStep: number;
    widenEveryMs: number;
    /** Shuncha kutgandan keyin mos raqib bo‘lmasa — bot taklif qilinadi. */
    botOfferAfterMs: number;
    /**
     * QAROR: oyna qaysi o‘yinchinikidan olinadi.
     * 'either' — ikkalasidan kattarog‘i (uzoq kutgan o‘yinchi raqibni qabul qiladi,
     * E chegarasi baribir ikkalasini himoya qiladi); 'both' — kichigi.
     */
    windowPolicy: 'either' | 'both';
  };
  protection: {
    /** Dastlabki shuncha jang — yangi o‘yinchi himoyasi. */
    newPlayerGames: number;
    /** Himoyadagi o‘yinchi faqat MB shundan past yoki o‘zi ham yangi raqib bilan o‘ynaydi. */
    newPlayerMaxOpponentMb: number;
    /** Takroriylik: so‘nggi `repeatWindow` jangda bir xil raqib ko‘pi bilan `repeatMax` marta. */
    repeatWindow: number;
    repeatMax: number;
  };
  pools: {
    /** Bolalar umumiy arenaga faqat ota-ona roziligi bilan chiqadi. */
    kidsRequireParentalConsent: boolean;
    /** Anti-cheat belgilagan hisoblar maktab hovuzida ham o‘ynamaydi. */
    flaggedExcludedFromSchoolPools: boolean;
  };
  quality: {
    /** Tirik so‘zlar farqi shundan kam bo‘lmasa (0:5) — «sifatsiz» jang. */
    poorMarginWords: number;
    /** Sifatsiz jangdan so‘ng RD darhol shuncha oshiriladi (qo‘shiluvchi, MB birligida). */
    poorRdBoost: number;
    /**
     * Sifatsiz jangdan so‘ng RD ko‘paytiruvchisi (1 — o‘chiq). `poorRdBoost` dan
     * keyin qo‘llanadi. v0.6 hujjatidagi «RD +15%» = 1.15.
     */
    poorRdBoostFactor: number;
    /** Tez moslashish janglarida yangilanish oldidan RD shu ko‘paytiruvchi bilan oshiriladi (1 — o‘chiq). */
    fastAdaptRdFactor: number;
    /** Sifatsiz jangdan keyingi shuncha jang «tez moslashish» rejimida. */
    fastAdaptGames: number;
    /** Tez moslashishda yangilanish oldidan RD kamida shuncha bo‘ladi. */
    fastAdaptMinRd: number;
    /** Ketma-ket shuncha sifatsiz jang — qayta baholash. */
    recalibrateAfterPoorStreak: number;
    /** Qayta baholashda RD kamida shuncha. */
    recalibrationRd: number;
    /** Qayta baholashda σ kamida shuncha. */
    recalibrationVolatility: number;
    /** Qayta baholash necha reytingli jang davom etadi. */
    recalibrationGames: number;
    /** Shubhali/past sifatli g‘alabada MB o‘sishining mutlaq chegarasi (MB). */
    lowQualityWinMaxMbGain: number;
    /**
     * Shubhali/past sifatli g‘alabada MB o‘sishi tabiiy o‘sishning shu ulushidan
     * oshmaydi (`null` — o‘chiq). Ikkala chegara bo‘lsa — kichigi. v0.6: 0.25.
     */
    lowQualityWinMaxMbGainRatio: number | null;
    /**
     * Anti-cheat shubhali deb topgan o‘yinchining raqibi bu jangda MB yo‘qotmaydi
     * (v1.0 audit: firibgar bilan o‘ynagan halol o‘yinchi jazolanmasin).
     */
    protectOpponentsOfSuspicious: boolean;
    /** G‘olib aniqligi bundan past bo‘lsa — past sifatli g‘alaba. */
    lowQualityMinAccuracy: number;
    /** G‘olibning sof WPM i so‘nggi o‘rtachadan shu ulushdan past bo‘lsa — past sifatli. */
    lowQualityWpmRatio: number;
    /** O‘rtacha WPM ishonchli bo‘lishi uchun kerakli so‘nggi janglar soni. */
    minRecentForBehavior: number;
    /** Anti-cheat (hujjat 8.5): yalpi WPM shundan yuqori — shubhali. */
    suspiciousGrossWpm: number;
    /** Xulq-atvor ko‘rsatkichlari uchun saqlanadigan so‘nggi janglar soni. */
    recentBattles: number;
  };
  /** MB → liga. `min` — quyi chegara (shu qiymat ham ligaga kiradi). */
  leagues: { id: LeagueId; name: string; min: number }[];
  /** Pastga tushishdagi bufer: ko‘rinadigan liga chegarada «lipillamasin». */
  leagueDemotionBuffer: number;
  /** Bot darajasini MB bo‘yicha tanlash: shu qiymatdan past bo‘lsa i+1-daraja. */
  botLevelMbBands: number[];
  /** Bot darajalari WPM qiymati (bot-ai jadvali bilan bir xil, hujjat 3.10). */
  botLevelWpm: number[];
  /** Bolalar uchun ruxsat etilgan eng yuqori bot darajasi. */
  kidsMaxBotLevel: number;
  season: {
    /** Mavsum oxirida μ boshlang‘ichga shu ulushda yaqinlashadi. */
    pullToInitial: number;
    /** Mavsum boshida RD kamida shuncha. */
    minRdAfterReset: number;
  };
}

export const DEFAULT_MATCHMAKING_CONFIG: MatchmakingConfig = deepFreeze({
  glicko: {
    initialRating: 1000,
    initialRd: 350,
    initialVolatility: 0.06,
    tau: 0.5,
    epsilon: 0.000001,
    maxRd: 350,
    minRd: 30,
  },
  skillK: 1,
  matching: {
    minExpected: 0.15,
    maxExpected: 0.85,
    initialWindow: 50,
    widenStep: 25,
    widenEveryMs: 10_000,
    botOfferAfterMs: 35_000,
    windowPolicy: 'either',
  },
  protection: {
    newPlayerGames: 10,
    newPlayerMaxOpponentMb: 1000,
    repeatWindow: 5,
    repeatMax: 2,
  },
  pools: {
    kidsRequireParentalConsent: true,
    flaggedExcludedFromSchoolPools: true,
  },
  quality: {
    poorMarginWords: 5,
    // v1.0: v0.6 hujjatidagi qiymatlar (simulyatsiya: joriy +40 MB / 250 bilan farq shovqin ichida,
    // tez o‘sgan o‘yinchini topishda biroz yaxshiroq — tools/sim, docs/release/).
    poorRdBoost: 0,
    poorRdBoostFactor: 1.15,
    fastAdaptRdFactor: 1.15,
    fastAdaptGames: 5,
    fastAdaptMinRd: 0,
    recalibrateAfterPoorStreak: 3,
    recalibrationRd: 350,
    recalibrationVolatility: 0.09,
    recalibrationGames: 5,
    // Ikkalasidan kichigi: tajribali o‘yinchida «25%» (v0.6) hal qiladi; yangi hisobda (RD katta,
    // tabiiy o‘sish 200+ MB) mutlaq +8 — texnik/kelishilgan g‘alaba bilan tez ko‘tarilish yopiq.
    lowQualityWinMaxMbGain: 8,
    lowQualityWinMaxMbGainRatio: 0.25,
    protectOpponentsOfSuspicious: true,
    lowQualityMinAccuracy: 80,
    lowQualityWpmRatio: 0.6,
    minRecentForBehavior: 3,
    suspiciousGrossWpm: 250,
    recentBattles: 10,
  },
  leagues: [
    { id: 'yogoch', name: 'Yog‘och', min: -Infinity },
    { id: 'bronza', name: 'Bronza', min: 800 },
    { id: 'kumush', name: 'Kumush', min: 1000 },
    { id: 'oltin', name: 'Oltin', min: 1200 },
    { id: 'platina', name: 'Platina', min: 1400 },
    { id: 'afsona', name: 'Afsona', min: 1600 },
  ],
  leagueDemotionBuffer: 20,
  botLevelMbBands: [700, 850, 1000, 1150, 1300],
  botLevelWpm: [15, 25, 40, 60, 85, 110],
  kidsMaxBotLevel: 3,
  season: { pullToInitial: 0.5, minRdAfterReset: 150 },
});

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K];
};

export function createMatchmakingConfig(overrides: DeepPartial<MatchmakingConfig> = {}): MatchmakingConfig {
  return deepFreeze(deepMerge(DEFAULT_MATCHMAKING_CONFIG, overrides) as MatchmakingConfig);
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
