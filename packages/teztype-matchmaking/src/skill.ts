/**
 * Mahorat bahosi (MB, hujjat 13.1–13.2) va yozuvlar bilan ishlash.
 */

import { DEFAULT_MATCHMAKING_CONFIG, type MatchmakingConfig } from './config.js';
import { newRating, type Rating } from './glicko2.js';
import { leagueOf } from './leagues.js';
import type { PlayerId, SkillRecord } from './types.js';

/** MB = μ − k·RD (standart k = 1). */
export function skillRating(r: Pick<Rating, 'rating' | 'rd'>, k: number = DEFAULT_MATCHMAKING_CONFIG.skillK): number {
  return r.rating - k * r.rd;
}

export function mbOf(rec: SkillRecord, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): number {
  return skillRating(rec.rating, cfg.skillK);
}

/** Kutilgan natija E = 1 / (1 + 10^((MB_raqib − MB_o‘yinchi)/400)). */
export function expectedScore(mbPlayer: number, mbOpponent: number): number {
  return 1 / (1 + Math.pow(10, (mbOpponent - mbPlayer) / 400));
}

/** E ∈ [min, max] ga mos keladigan eng katta MB farqi (0.15–0.85 da ≈ 301.3). */
export function maxMbGapForExpected(cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): number {
  const lo = Math.min(cfg.matching.minExpected, 1 - cfg.matching.maxExpected);
  return 400 * Math.log10((1 - lo) / lo);
}

/** Juftlik E chegarasidan chiqmaydimi (ikkala tomondan). */
export function withinExpectedBounds(mbA: number, mbB: number, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): boolean {
  const e = expectedScore(mbA, mbB);
  return e >= cfg.matching.minExpected && e <= cfg.matching.maxExpected;
}

export function newSkillRecord(playerId: PlayerId, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): SkillRecord {
  const rating = newRating(cfg.glicko);
  return {
    playerId,
    rating,
    gamesPlayed: 0,
    ratedGames: 0,
    recent: [],
    quality: { consecutivePoor: 0, fastAdaptRemaining: 0, recalibrationRemaining: 0, recalibrations: 0 },
    league: leagueOf(skillRating(rating, cfg.skillK), undefined, cfg).id,
  };
}

/** So‘nggi janglardagi o‘rtacha sof WPM va aniqlik (bo‘lmasa `null`). */
export function behaviorStats(rec: SkillRecord): { netWpm: number; accuracy: number; count: number } | null {
  if (rec.recent.length === 0) return null;
  const n = rec.recent.length;
  return {
    netWpm: rec.recent.reduce((s, b) => s + b.netWpm, 0) / n,
    accuracy: rec.recent.reduce((s, b) => s + b.accuracy, 0) / n,
    count: n,
  };
}

export function isNewPlayer(rec: SkillRecord, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): boolean {
  return rec.gamesPlayed < cfg.protection.newPlayerGames;
}

export function isRecalibrating(rec: SkillRecord): boolean {
  return rec.quality.recalibrationRemaining > 0;
}

/**
 * Mavsum oxirida qisman tiklash (hujjat 6.1): μ boshlang‘ichga yaqinlashadi,
 * RD oshadi, sifat hisoblagichlari saqlanadi.
 */
export function seasonSoftReset(rec: SkillRecord, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): SkillRecord {
  const base = cfg.glicko.initialRating;
  const rating: Rating = {
    rating: base + (rec.rating.rating - base) * (1 - cfg.season.pullToInitial),
    rd: Math.min(cfg.glicko.maxRd, Math.max(rec.rating.rd, cfg.season.minRdAfterReset)),
    volatility: rec.rating.volatility,
  };
  return { ...rec, rating, league: leagueOf(skillRating(rating, cfg.skillK), undefined, cfg).id };
}
