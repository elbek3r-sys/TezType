/**
 * O‘yinchiga mos bot darajasini tanlash (hujjat 3.10, 13.2).
 */

import { DEFAULT_MATCHMAKING_CONFIG, type AgeGroup, type MatchmakingConfig } from './config.js';
import { behaviorStats, mbOf } from './skill.js';
import type { SkillRecord } from './types.js';

export type BotLevel = 1 | 2 | 3 | 4 | 5 | 6;

export function maxBotLevelFor(ageGroup: AgeGroup, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): BotLevel {
  return (ageGroup === 'kids' ? cfg.kidsMaxBotLevel : cfg.botLevelWpm.length) as BotLevel;
}

/**
 * Yetarli so‘nggi janglar bo‘lsa — o‘yinchining o‘rtacha sof WPM iga eng yaqin
 * bot (teng bo‘lsa pastrog‘i, o‘yinchi o‘zini ishonchli his qilsin).
 * Aks holda MB bandlari bo‘yicha. Bolalar uchun 1–3.
 */
export function recommendBotLevel(rec: SkillRecord, ageGroup: AgeGroup, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): BotLevel {
  const max = maxBotLevelFor(ageGroup, cfg);
  const beh = behaviorStats(rec);
  let level: number;
  if (beh && beh.count >= cfg.quality.minRecentForBehavior) {
    level = 1;
    let best = Infinity;
    cfg.botLevelWpm.forEach((w, i) => {
      const d = Math.abs(w - beh.netWpm);
      if (d < best) {
        best = d;
        level = i + 1;
      }
    });
  } else {
    const mb = mbOf(rec, cfg);
    level = cfg.botLevelMbBands.filter((b) => mb >= b).length + 1;
  }
  return Math.max(1, Math.min(max, level)) as BotLevel;
}
