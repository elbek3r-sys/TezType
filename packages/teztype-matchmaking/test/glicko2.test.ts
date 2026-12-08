import { describe, expect, it } from 'vitest';
import { DEFAULT_MATCHMAKING_CONFIG } from '../src/config.js';
import { decayRating, newRating, updateRating } from '../src/glicko2.js';

const glickmanCfg = { ...DEFAULT_MATCHMAKING_CONFIG.glicko, initialRating: 1500 };

describe('Glicko-2', () => {
  it('Glickman maqolasidagi misol: 1500/200 → 1464.06/151.52, σ≈0.05999', () => {
    const r = updateRating(
      { rating: 1500, rd: 200, volatility: 0.06 },
      [
        { opponent: { rating: 1400, rd: 30 }, score: 1 },
        { opponent: { rating: 1550, rd: 100 }, score: 0 },
        { opponent: { rating: 1700, rd: 300 }, score: 0 },
      ],
      glickmanCfg,
      { clampRd: false },
    );
    expect(r.rating).toBeCloseTo(1464.06, 1);
    expect(r.rd).toBeCloseTo(151.52, 1);
    expect(r.volatility).toBeCloseTo(0.05999, 4);
  });

  it('boshlang‘ich qiymatlar: μ=1000, RD=350, σ=0.06', () => {
    expect(newRating()).toEqual({ rating: 1000, rd: 350, volatility: 0.06 });
  });

  it('g‘alaba reytingni oshiradi, mag‘lubiyat kamaytiradi, RD ikkalasida kamayadi', () => {
    const p = newRating();
    const opp = { rating: 1000, rd: 350 };
    const w = updateRating(p, [{ opponent: opp, score: 1 }]);
    const l = updateRating(p, [{ opponent: opp, score: 0 }]);
    const d = updateRating(p, [{ opponent: opp, score: 0.5 }]);
    expect(w.rating).toBeGreaterThan(1000);
    expect(l.rating).toBeLessThan(1000);
    expect(d.rating).toBeCloseTo(1000, 6);
    expect(w.rd).toBeLessThan(350);
    expect(w.rating - 1000).toBeCloseTo(1000 - l.rating, 6);
  });

  it('kuchliroq raqibni yutish ko‘proq ball beradi', () => {
    const p = { rating: 1000, rd: 80, volatility: 0.06 };
    const weak = updateRating(p, [{ opponent: { rating: 900, rd: 80 }, score: 1 }]);
    const strong = updateRating(p, [{ opponent: { rating: 1150, rd: 80 }, score: 1 }]);
    expect(strong.rating - 1000).toBeGreaterThan(weak.rating - 1000);
  });

  it('o‘ynamagan davrda RD o‘sadi, lekin maxRd dan oshmaydi', () => {
    const p = { rating: 1200, rd: 60, volatility: 0.06 };
    const d1 = decayRating(p, 1);
    expect(d1.rd).toBeGreaterThan(60);
    expect(d1.rating).toBe(1200);
    expect(decayRating(p, 100000).rd).toBe(350);
  });

  it('RD minRd dan pastga tushmaydi', () => {
    let p = newRating();
    for (let i = 0; i < 500; i++) p = updateRating(p, [{ opponent: { rating: 1000, rd: 30 }, score: i % 2 }]);
    expect(p.rd).toBeGreaterThanOrEqual(DEFAULT_MATCHMAKING_CONFIG.glicko.minRd);
  });
});
