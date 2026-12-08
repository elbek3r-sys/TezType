import { newSkillRecord } from '../src/skill.js';
import type { BattleOutcome, SkillRecord } from '../src/types.js';

/** Berilgan μ/RD va jang soni bilan yozuv. */
export function rec(id: string, rating = 1000, rd = 50, gamesPlayed = 30, over: Partial<SkillRecord> = {}): SkillRecord {
  const base = newSkillRecord(id);
  return { ...base, rating: { ...base.rating, rating, rd }, gamesPlayed, ratedGames: gamesPlayed, ...over };
}

/** MB to‘g‘ridan-to‘g‘ri berilgan yozuv (RD=50). */
export const recMb = (id: string, mb: number, gamesPlayed = 30) => rec(id, mb + 50, 50, gamesPlayed);

export function outcome(
  a: string,
  b: string,
  winner: string | null,
  aliveA: number,
  aliveB: number,
  over: Partial<{ reason: string; wpmA: number; wpmB: number; accA: number; accB: number; grossA: number; grossB: number }> = {},
): BattleOutcome {
  return {
    winnerId: winner,
    reason: over.reason ?? 'all_words_lost',
    players: [
      { playerId: a, aliveWords: aliveA, netWpm: over.wpmA ?? 40, grossWpm: over.grossA ?? 45, accuracy: over.accA ?? 95 },
      { playerId: b, aliveWords: aliveB, netWpm: over.wpmB ?? 40, grossWpm: over.grossB ?? 45, accuracy: over.accB ?? 95 },
    ],
  };
}
