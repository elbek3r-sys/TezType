/**
 * Bot darajalari (hujjat 3.10) va yosh guruhi cheklovi (hujjat 7.1).
 */

import type { AgeMode } from '@teztype/core';

export type BotLevel = 1 | 2 | 3 | 4 | 5 | 6;

/**
 * Tiklash xulqi:
 * - `never` — hech qachon tiklamaydi;
 * - `rare` — kamdan-kam (zarar ko‘rganda kichik ehtimol bilan);
 * - `basic` — zarar ko‘rganda tez-tez, «sodda» (eng zaif so‘zni);
 * - `smart` — poyga, vaqt va soya tahdidini hisoblab, faqat foydali bo‘lsa.
 */
export type RestoreBehavior = 'never' | 'rare' | 'basic' | 'smart';

export interface BotLevelProfile {
  level: BotLevel;
  name: string;
  /** Maqsad tezlik (yalpi WPM: tugmalar ÷ 5 ÷ daqiqa). */
  wpm: number;
  /** Har bir so‘z urinishida xato qilish ehtimoli. */
  wordErrorRate: number;
  restore: RestoreBehavior;
  /** `rare`/`basic`: yangi zarar ko‘rganda tiklashga o‘tish ehtimoli. */
  restoreChance: number;
  /** Jang boshidagi reaksiya (ms) oralig‘i. */
  startDelayMs: [number, number];
  /** Rejim almashtirish / nishon tanlashdan keyingi reaksiya (ms). */
  actionDelayMs: [number, number];
  /**
   * Birikma (oʻ, gʻ, sh, ch, ng) ikkinchi tugmasi oralig‘i ÷ oddiy oraliq.
   * Daraja profillarida yo‘q (1); kalibratsiyalangan profilda o‘yinchidan o‘lchanadi.
   */
  digraphFactor?: number;
}

export const BOT_LEVELS: Readonly<Record<BotLevel, BotLevelProfile>> = Object.freeze({
  1: { level: 1, name: 'Yangi', wpm: 15, wordErrorRate: 0.25, restore: 'never', restoreChance: 0, startDelayMs: [1200, 2200], actionDelayMs: [500, 900] },
  2: { level: 2, name: 'Boshlang‘ich', wpm: 25, wordErrorRate: 0.18, restore: 'rare', restoreChance: 0.1, startDelayMs: [1000, 1800], actionDelayMs: [400, 750] },
  3: { level: 3, name: 'O‘rta', wpm: 40, wordErrorRate: 0.12, restore: 'basic', restoreChance: 0.35, startDelayMs: [800, 1400], actionDelayMs: [300, 600] },
  4: { level: 4, name: 'Kuchli', wpm: 60, wordErrorRate: 0.07, restore: 'basic', restoreChance: 0.55, startDelayMs: [600, 1100], actionDelayMs: [250, 450] },
  5: { level: 5, name: 'Usta', wpm: 85, wordErrorRate: 0.04, restore: 'smart', restoreChance: 1, startDelayMs: [450, 900], actionDelayMs: [180, 350] },
  6: { level: 6, name: 'Afsona', wpm: 110, wordErrorRate: 0.02, restore: 'smart', restoreChance: 1, startDelayMs: [350, 700], actionDelayMs: [150, 280] },
});

export const ALL_BOT_LEVELS: readonly BotLevel[] = [1, 2, 3, 4, 5, 6];

/** Bolalar rejimida (6–12 yosh) faqat 1–3 darajali botlar. */
export const KIDS_MAX_BOT_LEVEL: BotLevel = 3;

export type BotAgeGroup = AgeMode | 'kids' | 'teen' | 'pro';

export function allowedBotLevels(age: BotAgeGroup): BotLevel[] {
  return age === 'kids' ? ALL_BOT_LEVELS.filter((l) => l <= KIDS_MAX_BOT_LEVEL) : [...ALL_BOT_LEVELS];
}

export function isBotLevelAllowed(level: number, age: BotAgeGroup): level is BotLevel {
  return (allowedBotLevels(age) as number[]).includes(level);
}

export class BotLevelNotAllowedError extends Error {
  constructor(
    public readonly level: number,
    public readonly age: BotAgeGroup,
  ) {
    super(
      age === 'kids'
        ? `Bolalar rejimida faqat 1–${KIDS_MAX_BOT_LEVEL} darajali botlar ruxsat etilgan (so‘ralgan: ${level}).`
        : `Bot darajasi 1–6 oralig‘ida bo‘lishi kerak (so‘ralgan: ${level}).`,
    );
    this.name = 'BotLevelNotAllowedError';
  }
}

/** Bir tugma uchun nominal vaqt (ms): 1 so‘z = 5 tugma. */
export function nominalKeyMs(wpm: number): number {
  return 60_000 / (wpm * 5);
}
