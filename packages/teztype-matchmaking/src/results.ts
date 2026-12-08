/**
 * Jangdan keyingi hisob: Glicko-2 yangilanishi, sifat tekshiruvi (13.4),
 * past sifatli g‘alabada MB o‘sishini cheklash, bot jangi (reytingsiz).
 */

import { DEFAULT_MATCHMAKING_CONFIG, type MatchmakingConfig } from './config.js';
import { updateRating, type Rating } from './glicko2.js';
import { leagueOf } from './leagues.js';
import { behaviorStats, expectedScore, mbOf, skillRating } from './skill.js';
import type { BattleOutcome, OutcomePlayer, PlayerId, RecentBattle, SkillRecord } from './types.js';

export type LowQualityReason =
  /** Raqib uzilib qoldi — texnik g‘alaba. */
  | 'technical_win'
  /** G‘olib aniqligi past. */
  | 'low_accuracy'
  /** G‘olib sof WPM i o‘z o‘rtachasidan ancha past. */
  | 'low_wpm'
  /** Anti-cheat shubhasi (tashqaridan belgi yoki 250+ WPM). */
  | 'suspicious'
  /** Juda bir tomonlama (sifatsiz) jang. */
  | 'poor_match';

export interface PlayerUpdateReport {
  playerId: PlayerId;
  score: number;
  /** Jang oldidagi MB bo‘yicha kutilgan natija. */
  expected: number;
  mbBefore: number;
  mbAfter: number;
  ratingBefore: number;
  ratingAfter: number;
  rdBefore: number;
  rdAfter: number;
  /** G‘alaba past sifatli deb topilgan sabablar (bo‘sh — normal). */
  lowQualityReasons: LowQualityReason[];
  /** MB o‘sishi cheklandimi. */
  capped: boolean;
  /** Raqib anti-cheat bo‘yicha shubhali — bu o‘yinchining MB yo‘qotishi bekor qilindi. */
  protected: boolean;
  recalibrationTriggered: boolean;
}

export interface RatedMatchReport {
  poor: boolean;
  aliveMargin: number;
  players: [PlayerUpdateReport, PlayerUpdateReport];
}

export interface RatedMatchOptions {
  /** Anti-cheat tomonidan shu jangda shubhali deb topilgan o‘yinchilar. */
  suspiciousPlayerIds?: readonly PlayerId[];
}

/** Jang sifatsizmi (masalan 5:0) — tirik so‘zlar farqi bo‘yicha. */
export function isPoorQuality(outcome: BattleOutcome, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): boolean {
  const [a, b] = outcome.players;
  return Math.abs(a.aliveWords - b.aliveWords) >= cfg.quality.poorMarginWords;
}

function scoreOf(outcome: BattleOutcome, id: PlayerId): number {
  return outcome.winnerId === null ? 0.5 : outcome.winnerId === id ? 1 : 0;
}

/** G‘olibning g‘alabasi past sifatli/shubhali emasmi. */
export function assessWin(
  winner: SkillRecord,
  summary: OutcomePlayer,
  outcome: BattleOutcome,
  opts: RatedMatchOptions = {},
  cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG,
): LowQualityReason[] {
  const q = cfg.quality;
  const out: LowQualityReason[] = [];
  if (outcome.reason === 'disconnect') out.push('technical_win');
  if (summary.accuracy < q.lowQualityMinAccuracy) out.push('low_accuracy');
  const beh = behaviorStats(winner);
  if (beh && beh.count >= q.minRecentForBehavior && summary.netWpm < beh.netWpm * q.lowQualityWpmRatio) out.push('low_wpm');
  if (opts.suspiciousPlayerIds?.includes(winner.playerId) || summary.grossWpm > q.suspiciousGrossWpm) out.push('suspicious');
  if (isPoorQuality(outcome, cfg)) out.push('poor_match');
  return out;
}

function pushRecent(rec: SkillRecord, b: RecentBattle, cfg: MatchmakingConfig): RecentBattle[] {
  return [...rec.recent, b].slice(-cfg.quality.recentBattles);
}

/**
 * Ikki odam o‘rtasidagi reytingli jangdan keyin ikkala yozuvni yangilaydi.
 * Kirish yozuvlari o‘zgartirilmaydi.
 */
export function applyRatedMatch(
  recA: SkillRecord,
  recB: SkillRecord,
  outcome: BattleOutcome,
  opts: RatedMatchOptions = {},
  cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG,
): { a: SkillRecord; b: SkillRecord; report: RatedMatchReport } {
  const sa = outcome.players.find((p) => p.playerId === recA.playerId);
  const sb = outcome.players.find((p) => p.playerId === recB.playerId);
  if (!sa || !sb) throw new Error('Jang natijasida o‘yinchilar topilmadi.');
  const poor = isPoorQuality(outcome, cfg);
  const margin = Math.abs(sa.aliveWords - sb.aliveWords);

  const one = (me: SkillRecord, opp: SkillRecord, mine: OutcomePlayer): { rec: SkillRecord; rep: PlayerUpdateReport } => {
    const q = cfg.quality;
    const score = scoreOf(outcome, me.playerId);
    const mbBefore = mbOf(me, cfg);
    const expected = expectedScore(mbBefore, mbOf(opp, cfg));

    // Tez moslashish: sifatsiz jangdan keyingi janglarda RD kattaroq.
    let pre: Rating = me.rating;
    let fastAdapt = me.quality.fastAdaptRemaining;
    if (fastAdapt > 0) {
      pre = { ...pre, rd: Math.min(cfg.glicko.maxRd, Math.max(pre.rd * q.fastAdaptRdFactor, q.fastAdaptMinRd)) };
      fastAdapt -= 1;
    }
    let next = updateRating(pre, [{ opponent: opp.rating, score }], cfg.glicko);

    // Past sifatli / shubhali g‘alaba: MB o‘sishi cheklanadi (quyida, RD o‘zgarishlaridan keyin).
    const reasons = score === 1 ? assessWin(me, mine, outcome, opts, cfg) : [];
    const naturalGain = skillRating(next, cfg.skillK) - mbBefore;

    // Sifat hisoblagichlari.
    let { consecutivePoor, recalibrationRemaining, recalibrations } = me.quality;
    if (recalibrationRemaining > 0) recalibrationRemaining -= 1;
    let recalibrationTriggered = false;
    if (poor) {
      consecutivePoor += 1;
      next = { ...next, rd: Math.min(cfg.glicko.maxRd, (next.rd + q.poorRdBoost) * q.poorRdBoostFactor) };
      fastAdapt = q.fastAdaptGames;
      if (consecutivePoor >= q.recalibrateAfterPoorStreak) {
        next = {
          ...next,
          rd: Math.min(cfg.glicko.maxRd, Math.max(next.rd, q.recalibrationRd)),
          volatility: Math.max(next.volatility, q.recalibrationVolatility),
        };
        recalibrationRemaining = q.recalibrationGames;
        recalibrations += 1;
        consecutivePoor = 0;
        recalibrationTriggered = true;
      }
    } else {
      consecutivePoor = 0;
    }

    // MB o‘sishini cheklash. RD oshirilgan bo‘lsa ham g‘olibning MB i o‘sha
    // chegaraga keltiriladi (μ ga ko‘chadi), shunda g‘alaba MB ni kamaytirmaydi.
    let capped = false;
    if (reasons.length > 0) {
      let limit = q.lowQualityWinMaxMbGain;
      if (q.lowQualityWinMaxMbGainRatio !== null) limit = Math.min(limit, Math.max(0, naturalGain) * q.lowQualityWinMaxMbGainRatio);
      const target = mbBefore + Math.min(naturalGain, limit);
      capped = naturalGain > limit;
      next = { ...next, rating: target + cfg.skillK * next.rd };
    }

    // Firibgarning raqibi: MB kamaymaydi (reyting va RD jangdan oldingi holatda qoladi).
    let protectedLoss = false;
    const oppSuspicious = opts.suspiciousPlayerIds?.includes(opp.playerId) ?? false;
    const meSuspicious = opts.suspiciousPlayerIds?.includes(me.playerId) ?? false;
    if (q.protectOpponentsOfSuspicious && oppSuspicious && !meSuspicious && skillRating(next, cfg.skillK) < mbBefore) {
      next = { ...me.rating };
      protectedLoss = true;
    }

    const mbAfter = skillRating(next, cfg.skillK);
    const rec: SkillRecord = {
      ...me,
      rating: next,
      gamesPlayed: me.gamesPlayed + 1,
      ratedGames: me.ratedGames + 1,
      recent: pushRecent(me, { opponentId: opp.playerId, vsBot: false, netWpm: mine.netWpm, accuracy: mine.accuracy, score, poor }, cfg),
      quality: { consecutivePoor, fastAdaptRemaining: fastAdapt, recalibrationRemaining, recalibrations },
      league: leagueOf(mbAfter, me.league, cfg).id,
    };
    return {
      rec,
      rep: {
        playerId: me.playerId,
        score,
        expected,
        mbBefore,
        mbAfter,
        ratingBefore: me.rating.rating,
        ratingAfter: next.rating,
        rdBefore: me.rating.rd,
        rdAfter: next.rd,
        lowQualityReasons: reasons,
        capped,
        protected: protectedLoss,
        recalibrationTriggered,
      },
    };
  };

  const ra = one(recA, recB, sa);
  const rb = one(recB, recA, sb);
  return { a: ra.rec, b: rb.rec, report: { poor, aliveMargin: margin, players: [ra.rep, rb.rep] } };
}

/**
 * Bot jangi: reyting o‘zgarmaydi (hujjat 13.2), faqat o‘quv statistikasi,
 * jang soni (yangi o‘yinchi himoyasi uchun) va takroriylik tarixi yangilanadi.
 */
export function applyBotMatch(
  rec: SkillRecord,
  botLevel: number,
  summary: Pick<OutcomePlayer, 'netWpm' | 'accuracy'>,
  score: number,
  cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG,
): SkillRecord {
  return {
    ...rec,
    gamesPlayed: rec.gamesPlayed + 1,
    recent: pushRecent(rec, { opponentId: `bot:${botLevel}`, vsBot: true, netWpm: summary.netWpm, accuracy: summary.accuracy, score, poor: false }, cfg),
  };
}
