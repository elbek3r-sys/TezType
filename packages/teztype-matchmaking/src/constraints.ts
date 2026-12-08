/**
 * Ikki o‘yinchini juftlash mumkinmi — barcha qoidalar bir joyda (hujjat 13.2–13.4).
 */

import { DEFAULT_MATCHMAKING_CONFIG, type MatchmakingConfig } from './config.js';
import { expectedScore, isNewPlayer, isRecalibrating, maxMbGapForExpected, mbOf } from './skill.js';
import type { SkillRecord } from './types.js';

export type PairRejectReason =
  | 'same_player'
  | 'different_pool'
  | 'expected_bounds'
  | 'window'
  | 'new_player_protection'
  | 'repeat_limit';

export interface PairSide {
  record: SkillRecord;
  poolKey: string;
  /** Navbatda kutgan vaqt (ms). */
  waitedMs: number;
}

export type PairCheck =
  | { ok: true; mbA: number; mbB: number; diff: number; expectedA: number; window: number }
  | { ok: false; reason: PairRejectReason };

/** Kutish vaqtiga ko‘ra ruxsat etilgan MB farqi (E chegarasi bilan cheklangan). */
export function searchWindow(waitedMs: number, record: SkillRecord | null, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): number {
  const m = cfg.matching;
  // Qayta baholanayotgan o‘yinchi uchun oyna kengaymaydi — faqat «tegishli darajadagi» raqib.
  const widened = record && isRecalibrating(record) ? m.initialWindow : m.initialWindow + m.widenStep * Math.floor(Math.max(0, waitedMs) / m.widenEveryMs);
  return Math.min(widened, maxMbGapForExpected(cfg));
}

/** So‘nggi `repeatWindow − 1` jangda shu raqib bilan necha marta o‘ynagan. */
export function recentMeetings(rec: SkillRecord, opponentId: string, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): number {
  const last = rec.recent.slice(-(cfg.protection.repeatWindow - 1));
  return last.filter((b) => b.opponentId === opponentId).length;
}

/**
 * QAROR: «so‘nggi 5 jangning ko‘pi bilan 2 tasida» — yangi jang ham hisobga
 * olinadi, ya’ni har qanday ketma-ket 5 jangda bir xil raqib ≤ 2 marta.
 */
export function violatesRepeatLimit(a: SkillRecord, b: SkillRecord, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): boolean {
  const max = cfg.protection.repeatMax;
  return recentMeetings(a, b.playerId, cfg) + 1 > max || recentMeetings(b, a.playerId, cfg) + 1 > max;
}

/** Yangi o‘yinchi faqat yangi yoki MB < chegara raqib bilan o‘ynaydi (ikki tomonlama). */
export function violatesNewPlayerProtection(a: SkillRecord, b: SkillRecord, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): boolean {
  const okFor = (me: SkillRecord, opp: SkillRecord) =>
    !isNewPlayer(me, cfg) || isNewPlayer(opp, cfg) || mbOf(opp, cfg) < cfg.protection.newPlayerMaxOpponentMb;
  return !okFor(a, b) || !okFor(b, a);
}

export function checkPair(a: PairSide, b: PairSide, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): PairCheck {
  if (a.record.playerId === b.record.playerId) return { ok: false, reason: 'same_player' };
  if (a.poolKey !== b.poolKey) return { ok: false, reason: 'different_pool' };
  const mbA = mbOf(a.record, cfg);
  const mbB = mbOf(b.record, cfg);
  const diff = Math.abs(mbA - mbB);
  const expectedA = expectedScore(mbA, mbB);
  if (expectedA < cfg.matching.minExpected || expectedA > cfg.matching.maxExpected) return { ok: false, reason: 'expected_bounds' };

  const wa = searchWindow(a.waitedMs, a.record, cfg);
  const wb = searchWindow(b.waitedMs, b.record, cfg);
  const anyRecal = isRecalibrating(a.record) || isRecalibrating(b.record);
  const window = cfg.matching.windowPolicy === 'both' || anyRecal ? Math.min(wa, wb) : Math.max(wa, wb);
  if (diff > window) return { ok: false, reason: 'window' };

  if (violatesNewPlayerProtection(a.record, b.record, cfg)) return { ok: false, reason: 'new_player_protection' };
  if (violatesRepeatLimit(a.record, b.record, cfg)) return { ok: false, reason: 'repeat_limit' };
  return { ok: true, mbA, mbB, diff, expectedA, window };
}
