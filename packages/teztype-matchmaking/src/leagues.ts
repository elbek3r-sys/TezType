/**
 * Ko‘rinadigan ligalar (hujjat 13.5). Ichki hisob uzluksiz MB da; liga
 * faqat ko‘rsatish uchun va juftlashtirishda ishlatilmaydi.
 */

import { DEFAULT_MATCHMAKING_CONFIG, type LeagueId, type MatchmakingConfig } from './config.js';

export interface LeagueInfo {
  id: LeagueId;
  name: string;
  /** Liga quyi chegarasi (MB). */
  min: number;
  /** Keyingi liga chegarasi (`null` — eng yuqori). */
  next: number | null;
  /** Liga ichidagi taraqqiyot 0..1 (eng past/yuqori ligada chegaralangan). */
  progress: number;
}

/**
 * MB bo‘yicha liga. `previous` berilsa, pastga tushish `leagueDemotionBuffer`
 * MB gacha kechiktiriladi (chegarada «lipillash» bo‘lmasin); ko‘tarilish darhol.
 */
export function leagueOf(mb: number, previous?: LeagueId, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): LeagueInfo {
  const ls = cfg.leagues;
  let idx = 0;
  for (let i = 0; i < ls.length; i++) if (mb >= ls[i]!.min) idx = i;
  if (previous !== undefined) {
    const prevIdx = ls.findIndex((l) => l.id === previous);
    if (prevIdx > idx && mb >= ls[prevIdx]!.min - cfg.leagueDemotionBuffer) {
      // Faqat bir pog‘ona yuqoridagi chegarada bufer ishlaydi.
      if (prevIdx === idx + 1) idx = prevIdx;
    }
  }
  const l = ls[idx]!;
  const next = idx + 1 < ls.length ? ls[idx + 1]!.min : null;
  const lo = Number.isFinite(l.min) ? l.min : (next ?? 0) - 300;
  const hi = next ?? lo + 300;
  const progress = Math.min(1, Math.max(0, (mb - lo) / (hi - lo)));
  return { id: l.id, name: l.name, min: l.min, next, progress };
}

export function leagueName(id: LeagueId, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): string {
  return cfg.leagues.find((l) => l.id === id)?.name ?? id;
}
