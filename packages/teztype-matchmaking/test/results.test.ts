import { describe, expect, it } from 'vitest';
import { createMatchmakingConfig } from '../src/config.js';
import { applyBotMatch, applyRatedMatch, assessWin, isPoorQuality } from '../src/results.js';
import { mbOf, newSkillRecord } from '../src/skill.js';
import type { SkillRecord } from '../src/types.js';
import { outcome, rec } from './helpers.js';

const play = (a: SkillRecord, b: SkillRecord, winner: string | null, aliveA: number, aliveB: number, over = {}) =>
  applyRatedMatch(a, b, outcome(a.playerId, b.playerId, winner, aliveA, aliveB, over));

describe('Reytingli jang natijasi', () => {
  it('g‘olib MB oladi, mag‘lub yo‘qotadi; jang soni va tarix yangilanadi', () => {
    const a = rec('a', 1000, 100);
    const b = rec('b', 1000, 100);
    const r = play(a, b, 'a', 3, 0);
    expect(r.a.rating.rating).toBeGreaterThan(1000);
    expect(r.b.rating.rating).toBeLessThan(1000);
    expect(r.a.gamesPlayed).toBe(31);
    expect(r.a.ratedGames).toBe(31);
    expect(r.a.recent.at(-1)).toMatchObject({ opponentId: 'b', score: 1, vsBot: false });
    expect(r.report.players[0].expected).toBeCloseTo(0.5, 6);
    expect(r.report.poor).toBe(false);
  });

  it('kirish yozuvlari o‘zgartirilmaydi', () => {
    const a = rec('a');
    const b = rec('b');
    const snap = JSON.stringify([a, b]);
    play(a, b, 'a', 2, 0);
    expect(JSON.stringify([a, b])).toBe(snap);
  });

  it('durang: teng reytingda μ deyarli o‘zgarmaydi', () => {
    const r = play(rec('a', 1000, 80), rec('b', 1000, 80), null, 2, 2, { reason: 'timeout' });
    expect(r.a.rating.rating).toBeCloseTo(1000, 6);
    expect(r.report.players[0].score).toBe(0.5);
  });

  it('o‘yinlar bilan yangi o‘yinchining RD kamayadi va MB o‘sadi', () => {
    let a = newSkillRecord('a');
    let b = newSkillRecord('b');
    for (let i = 0; i < 10; i++) {
      const r = play(a, b, i % 2 ? 'a' : 'b', 2, 1);
      a = r.a;
      b = r.b;
    }
    expect(a.rating.rd).toBeLessThan(200);
    expect(mbOf(a)).toBeGreaterThan(650);
  });

  it('ro‘yxatda yo‘q o‘yinchi — xato', () => {
    expect(() => applyRatedMatch(rec('a'), rec('b'), outcome('a', 'x', 'a', 1, 0))).toThrow();
  });
});

describe('Sifat nazorati', () => {
  it('5:0 — sifatsiz; 4:0 yoki 3:1 — normal', () => {
    expect(isPoorQuality(outcome('a', 'b', 'a', 5, 0))).toBe(true);
    expect(isPoorQuality(outcome('a', 'b', 'b', 0, 5))).toBe(true);
    expect(isPoorQuality(outcome('a', 'b', 'a', 4, 0))).toBe(false);
    expect(isPoorQuality(outcome('a', 'b', 'a', 3, 1))).toBe(false);
  });

  it('sifatsiz jangdan keyin RD oshadi va keyingi 5 jang tez moslashish', () => {
    const a = rec('a', 1000, 60);
    const b = rec('b', 1000, 60);
    const normal = play(a, b, 'a', 2, 0);
    const poor = play(a, b, 'a', 5, 0);
    expect(poor.report.poor).toBe(true);
    // v1.0 standarti (v0.6 hujjati): RD × 1.15.
    expect(poor.b.rating.rd).toBeCloseTo(normal.b.rating.rd * 1.15, 6);
    expect(poor.b.quality.fastAdaptRemaining).toBe(5);
    expect(poor.b.quality.consecutivePoor).toBe(1);
    expect(poor.b.recent.at(-1)!.poor).toBe(true);
  });

  it('tez moslashishda reyting kattaroq qadam bilan o‘zgaradi va hisoblagich kamayadi', () => {
    const base = rec('a', 1000, 50);
    const fast = { ...base, quality: { ...base.quality, fastAdaptRemaining: 3 } };
    const opp = rec('b', 1000, 50);
    const slow = play(base, opp, 'b', 0, 2);
    const quick = play(fast, opp, 'b', 0, 2);
    expect(1000 - quick.a.rating.rating).toBeGreaterThan(1000 - slow.a.rating.rating);
    expect(quick.a.quality.fastAdaptRemaining).toBe(2);
  });

  it('normal jang ketma-ket sifatsiz hisoblagichni nolga tushiradi', () => {
    let a = rec('a', 1000, 60);
    const b = rec('b', 1000, 60);
    a = play(a, b, 'b', 0, 5).a;
    a = play(a, b, 'b', 0, 5).a;
    expect(a.quality.consecutivePoor).toBe(2);
    a = play(a, b, 'b', 1, 3).a;
    expect(a.quality.consecutivePoor).toBe(0);
  });

  it('ketma-ket 3 ta sifatsiz jang — qayta baholash (recalibration)', () => {
    let a = rec('a', 1000, 60);
    const opp = (i: number) => rec(`o${i}`, 1000, 60);
    let last;
    for (let i = 0; i < 3; i++) {
      last = play(a, opp(i), `o${i}`, 0, 5);
      a = last.a;
    }
    expect(last!.report.players[0].recalibrationTriggered).toBe(true);
    expect(a.quality.recalibrationRemaining).toBe(5);
    expect(a.quality.recalibrations).toBe(1);
    expect(a.quality.consecutivePoor).toBe(0);
    expect(a.rating.rd).toBe(350); // v0.6: to‘liq qayta baholash
    expect(a.rating.volatility).toBeGreaterThanOrEqual(0.09);
    // Qayta baholash reytingli janglar bilan tugaydi.
    for (let i = 0; i < 5; i++) a = play(a, opp(10 + i), 'a', 2, 1).a;
    expect(a.quality.recalibrationRemaining).toBe(0);
  });

  it('5:0 g‘alabada MB o‘sishi tabiiy o‘sishning 25% i bilan cheklanadi', () => {
    const natural = play(rec('a', 1000, 120), rec('b', 1000, 120), 'a', 3, 1).report.players[0];
    const r = play(rec('a', 1000, 120), rec('b', 1000, 120), 'a', 5, 0);
    const p = r.report.players[0];
    expect(p.lowQualityReasons).toContain('poor_match');
    expect(p.capped).toBe(true);
    expect(p.mbAfter - p.mbBefore).toBeCloseTo(Math.min(8, 0.25 * (natural.mbAfter - natural.mbBefore)), 6);
  });

  it('texnik g‘alaba, past aniqlik, shubhali WPM — cheklanadi', () => {
    const a = rec('a', 1000, 120);
    const b = rec('b', 1000, 120);
    expect(play(a, b, 'a', 3, 2, { reason: 'disconnect' }).report.players[0].lowQualityReasons).toEqual(['technical_win']);
    expect(play(a, b, 'a', 3, 0, { accA: 70 }).report.players[0].lowQualityReasons).toEqual(['low_accuracy']);
    expect(play(a, b, 'a', 3, 0, { grossA: 260 }).report.players[0].lowQualityReasons).toEqual(['suspicious']);
    const flagged = applyRatedMatch(a, b, outcome('a', 'b', 'a', 3, 0), { suspiciousPlayerIds: ['a'] });
    expect(flagged.report.players[0].capped).toBe(true);
    const natural = play(a, b, 'a', 3, 0).report.players[0];
    expect(flagged.report.players[0].mbAfter - flagged.report.players[0].mbBefore).toBeLessThanOrEqual(0.25 * (natural.mbAfter - natural.mbBefore) + 1e-9);
  });

  it('sof WPM o‘z o‘rtachasidan juda past g‘alaba — low_wpm', () => {
    const recent = Array.from({ length: 5 }, () => ({ opponentId: 'x', vsBot: false, netWpm: 60, accuracy: 95, score: 1, poor: false }));
    const a = rec('a', 1000, 120, 30, { recent });
    const w = assessWin(a, { playerId: 'a', aliveWords: 2, netWpm: 30, grossWpm: 35, accuracy: 95 }, outcome('a', 'b', 'a', 2, 0));
    expect(w).toEqual(['low_wpm']);
  });

  it('normal g‘alaba cheklanmaydi; mag‘lubiyat hech qachon «g‘alaba sifati» bilan baholanmaydi', () => {
    const r = play(rec('a', 1000, 120), rec('b', 1000, 120), 'a', 3, 0);
    expect(r.report.players[0].capped).toBe(false);
    expect(r.report.players[0].mbAfter - r.report.players[0].mbBefore).toBeGreaterThan(8);
    expect(r.report.players[1].lowQualityReasons).toEqual([]);
  });

  it('chegara config orqali o‘zgaradi', () => {
    const cfg = createMatchmakingConfig({ quality: { poorMarginWords: 4 } });
    expect(isPoorQuality(outcome('a', 'b', 'a', 4, 0), cfg)).toBe(true);
  });
});

describe('Bot jangi', () => {
  it('reyting o‘zgarmaydi, statistika va jang soni yoziladi', () => {
    const a = newSkillRecord('a');
    const r = applyBotMatch(a, 3, { netWpm: 33, accuracy: 91 }, 1);
    expect(r.rating).toEqual(a.rating);
    expect(r.gamesPlayed).toBe(1);
    expect(r.ratedGames).toBe(0);
    expect(r.recent.at(-1)).toMatchObject({ opponentId: 'bot:3', vsBot: true, netWpm: 33 });
  });

  it('tarix 10 jang bilan cheklanadi', () => {
    let a = newSkillRecord('a');
    for (let i = 0; i < 25; i++) a = applyBotMatch(a, 1, { netWpm: i, accuracy: 90 }, 1);
    expect(a.recent).toHaveLength(10);
    expect(a.recent[0]!.netWpm).toBe(15);
  });
});
