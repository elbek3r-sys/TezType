import { describe, expect, it } from 'vitest';
import { createMatchmakingConfig } from '../src/config.js';
import { leagueOf } from '../src/leagues.js';
import {
  behaviorStats, expectedScore, maxMbGapForExpected, mbOf, newSkillRecord, seasonSoftReset, skillRating, withinExpectedBounds,
} from '../src/skill.js';
import { rec } from './helpers.js';

describe('Mahorat bahosi (MB)', () => {
  it('MB = μ − RD (k=1); yangi o‘yinchida 1000 − 350 = 650', () => {
    expect(mbOf(newSkillRecord('u'))).toBe(650);
    expect(skillRating({ rating: 1200, rd: 80 })).toBe(1120);
    expect(skillRating({ rating: 1200, rd: 80 }, 2)).toBe(1040);
  });

  it('k config orqali o‘zgaradi', () => {
    const cfg = createMatchmakingConfig({ skillK: 0.5 });
    expect(mbOf(rec('u', 1200, 100), cfg)).toBe(1150);
  });

  it('E formulasi: teng MB da 0.5, +400 farqda ≈0.909, simmetrik', () => {
    expect(expectedScore(1000, 1000)).toBe(0.5);
    expect(expectedScore(1400, 1000)).toBeCloseTo(10 / 11, 6);
    expect(expectedScore(900, 1100) + expectedScore(1100, 900)).toBeCloseTo(1, 10);
  });

  it('E ∈ [0.15, 0.85] chegarasi ≈ 301.3 MB farqqa teng', () => {
    const gap = maxMbGapForExpected();
    expect(gap).toBeCloseTo(301.3, 1);
    expect(withinExpectedBounds(1000, 1000 + gap - 0.01)).toBe(true);
    expect(withinExpectedBounds(1000, 1000 + gap + 0.01)).toBe(false);
    expect(withinExpectedBounds(1000 + gap + 0.01, 1000)).toBe(false);
  });

  it('xulq-atvor: so‘nggi janglardagi o‘rtacha sof WPM va aniqlik', () => {
    expect(behaviorStats(newSkillRecord('u'))).toBeNull();
    const r = rec('u', 1000, 50, 2, {
      recent: [
        { opponentId: 'x', vsBot: false, netWpm: 30, accuracy: 90, score: 1, poor: false },
        { opponentId: 'y', vsBot: true, netWpm: 50, accuracy: 100, score: 0, poor: false },
      ],
    });
    expect(behaviorStats(r)).toEqual({ netWpm: 40, accuracy: 95, count: 2 });
  });

  it('mavsum oxirida qisman tiklash: μ 1000 ga yarim yaqinlashadi, RD ≥ 150', () => {
    const r = seasonSoftReset(rec('u', 1600, 60));
    expect(r.rating.rating).toBe(1300);
    expect(r.rating.rd).toBe(150);
  });
});

describe('Ligalar', () => {
  it('MB bo‘yicha 6 liga', () => {
    expect(leagueOf(650).name).toBe('Yog‘och');
    expect(leagueOf(800).name).toBe('Bronza');
    expect(leagueOf(1000).name).toBe('Kumush');
    expect(leagueOf(1200).name).toBe('Oltin');
    expect(leagueOf(1400).name).toBe('Platina');
    expect(leagueOf(1599).name).toBe('Platina');
    expect(leagueOf(1600).name).toBe('Afsona'); // v1.0: v0.6 hujjatidagi chegaralar
    expect(leagueOf(5000).id).toBe('afsona');
    expect(leagueOf(5000).next).toBeNull();
  });

  it('progress 0..1 oralig‘ida', () => {
    expect(leagueOf(900).progress).toBeCloseTo(0.5, 6);
    expect(leagueOf(-1000).progress).toBe(0);
  });

  it('pastga tushishda bufer: chegaradan 20 MB pastgacha liga saqlanadi', () => {
    expect(leagueOf(1190, 'oltin').id).toBe('oltin');
    expect(leagueOf(1179, 'oltin').id).toBe('kumush');
    expect(leagueOf(1190).id).toBe('kumush');
    // Ko‘tarilish darhol.
    expect(leagueOf(1200, 'kumush').id).toBe('oltin');
  });

  it('yozuvdagi liga reytingdan kelib chiqadi', () => {
    expect(newSkillRecord('u').league).toBe('yogoch');
  });
});
