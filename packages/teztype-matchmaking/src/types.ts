import type { AgeGroup, LeagueId } from './config.js';
import type { Rating } from './glicko2.js';

export type PlayerId = string;

/** So‘nggi jangning xulq-atvor ko‘rsatkichlari. */
export interface RecentBattle {
  /** Raqib id si; bot bo‘lsa `bot:<daraja>`. */
  opponentId: string;
  vsBot: boolean;
  netWpm: number;
  accuracy: number;
  /** 1 / 0.5 / 0 */
  score: number;
  poor: boolean;
}

export interface QualityState {
  /** Ketma-ket sifatsiz reytingli janglar. */
  consecutivePoor: number;
  /** Tez moslashish (kattaroq RD) yana necha jang davom etadi. */
  fastAdaptRemaining: number;
  /** Qayta baholash yana necha reytingli jang davom etadi (0 — yo‘q). */
  recalibrationRemaining: number;
  /** Qayta baholash necha marta ishga tushgan. */
  recalibrations: number;
}

/** O‘yinchining mahorat yozuvi (DB `ratings` jadvaliga mos, JSON). */
export interface SkillRecord {
  playerId: PlayerId;
  rating: Rating;
  /** Barcha janglar (bot janglari ham) — yangi o‘yinchi himoyasi uchun. */
  gamesPlayed: number;
  /** Faqat reytingli (odam bilan) janglar. */
  ratedGames: number;
  /** So‘nggi N jang (eng yangisi oxirida). */
  recent: RecentBattle[];
  quality: QualityState;
  /** Ko‘rinadigan liga (bufer bilan). */
  league: LeagueId;
}

/** Hovuz va xavfsizlik uchun profil ma’lumotlari. */
export interface PlayerProfile {
  ageGroup: AgeGroup;
  /** Bolalar uchun ota-ona roziligi. */
  parentalConsent?: boolean;
  /** Anti-cheat belgisi: umumiy hovuzdan vaqtincha chiqariladi. */
  flagged?: boolean;
}

/** Qaysi hovuzda o‘ynash so‘ralyapti. */
export type PoolScope =
  | { kind: 'public' }
  /** Maktab/sinf hovuzi (o‘qituvchi boshqaradi). `classId` siz — butun maktab. */
  | { kind: 'school'; schoolId: string; classId?: string };

/** Jang natijasi. `@teztype/core` dagi `BattleResult` bilan tuzilmaviy mos. */
export interface BattleOutcome {
  winnerId: PlayerId | null;
  reason: 'all_words_lost' | 'timeout' | 'disconnect' | 'double_disconnect' | string;
  players: readonly [OutcomePlayer, OutcomePlayer];
}

export interface OutcomePlayer {
  playerId: PlayerId;
  aliveWords: number;
  netWpm: number;
  grossWpm: number;
  accuracy: number;
}
