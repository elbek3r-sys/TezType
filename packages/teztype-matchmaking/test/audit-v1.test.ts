/**
 * v1.0 audit: firibgar raqibini himoya qilish va v0.6 hujjatidagi nisbiy parametrlar
 * (RD +15%, MB o‘sishi 25% cheklovi) konfiguratsiya orqali qo‘llab-quvvatlanadi.
 */
import { describe, expect, it } from 'vitest';
import { createMatchmakingConfig } from '../src/config.js';
import { applyRatedMatch } from '../src/results.js';
import { mbOf } from '../src/skill.js';
import { outcome, rec } from './helpers.js';

describe('firibgarning raqibi MB yo‘qotmaydi', () => {
  it('shubhali g‘olib: mag‘lub halol o‘yinchining reytingi o‘zgarmaydi, g‘olib cheklanadi', () => {
    const a = rec('a', 1000, 120);
    const b = rec('b', 1100, 80);
    const r = applyRatedMatch(a, b, outcome('a', 'b', 'a', 4, 0), { suspiciousPlayerIds: ['a'] });
    expect(r.report.players[1].protected).toBe(true);
    expect(r.b.rating).toEqual(b.rating);
    expect(r.b.gamesPlayed).toBe(b.gamesPlayed + 1);
    expect(r.report.players[0].capped).toBe(true);
  });

  it('halol o‘yinchi firibgarni yutsa — odatdagidek MB oladi', () => {
    const a = rec('a', 1000, 120);
    const b = rec('b', 1000, 120);
    const r = applyRatedMatch(a, b, outcome('a', 'b', 'b', 0, 2), { suspiciousPlayerIds: ['a'] });
    expect(r.report.players[1].protected).toBe(false);
    expect(mbOf(r.b)).toBeGreaterThan(mbOf(b));
  });

  it('ikkalasi shubhali — himoya yo‘q; sozlamada o‘chirilsa ham yo‘q', () => {
    const a = rec('a', 1000, 120);
    const b = rec('b', 1000, 120);
    expect(applyRatedMatch(a, b, outcome('a', 'b', 'a', 3, 0), { suspiciousPlayerIds: ['a', 'b'] }).report.players[1].protected).toBe(false);
    const off = createMatchmakingConfig({ quality: { protectOpponentsOfSuspicious: false } });
    expect(applyRatedMatch(a, b, outcome('a', 'b', 'a', 3, 0), { suspiciousPlayerIds: ['a'] }, off).report.players[1].protected).toBe(false);
  });
});

describe('nisbiy parametrlar (v0.6 hujjati)', () => {
  const spec = createMatchmakingConfig({
    quality: { poorRdBoost: 0, poorRdBoostFactor: 1.15, fastAdaptRdFactor: 1.15, fastAdaptMinRd: 0, recalibrationRd: 350, lowQualityWinMaxMbGain: Infinity, lowQualityWinMaxMbGainRatio: 0.25 },
  });

  it('5:0 dan keyin RD 15% ga oshadi', () => {
    const a = rec('a', 1000, 100);
    const b = rec('b', 1000, 100);
    const base = applyRatedMatch(a, b, outcome('a', 'b', 'a', 2, 1), {}, spec);
    const poor = applyRatedMatch(a, b, outcome('a', 'b', 'a', 5, 0), {}, spec);
    expect(poor.report.poor).toBe(true);
    expect(poor.b.rating.rd).toBeCloseTo(base.b.rating.rd * 1.15, 6);
  });

  it('ketma-ket 3 sifatsiz jang — RD 350 (to‘liq qayta baholash)', () => {
    let a = rec('a', 1000, 100);
    let b = rec('b', 1000, 100);
    let last;
    for (let i = 0; i < 3; i++) {
      last = applyRatedMatch(a, b, outcome('a', 'b', 'a', 5, 0), {}, spec);
      a = last.a;
      b = last.b;
    }
    expect(last!.report.players[0].recalibrationTriggered).toBe(true);
    expect(a.rating.rd).toBe(350);
  });

  it('shubhali g‘alabada MB o‘sishi tabiiy o‘sishning 25% i', () => {
    const a = rec('a', 1000, 120);
    const b = rec('b', 1000, 120);
    const natural = applyRatedMatch(a, b, outcome('a', 'b', 'a', 3, 1), {}, spec).report.players[0];
    const capped = applyRatedMatch(a, b, outcome('a', 'b', 'a', 3, 1), { suspiciousPlayerIds: ['a'] }, spec).report.players[0];
    expect(capped.mbAfter - capped.mbBefore).toBeCloseTo((natural.mbAfter - natural.mbBefore) * 0.25, 6);
  });
});
