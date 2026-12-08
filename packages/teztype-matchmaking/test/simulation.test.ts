/**
 * Populyatsiya simulyatsiyasi: 240 o‘yinchi, ~3 soat navbat. Barcha qoidalar
 * har bir juftlikda tekshiriladi va reyting «haqiqiy kuch» ga yaqinlashishi o‘lchanadi.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_MATCHMAKING_CONFIG as CFG } from '../src/config.js';
import { violatesNewPlayerProtection } from '../src/constraints.js';
import { createQueue, dequeue, enqueue, tickQueue, type QueueState } from '../src/queue.js';
import { applyBotMatch, applyRatedMatch } from '../src/results.js';
import { expectedScore, mbOf, newSkillRecord } from '../src/skill.js';
import type { BattleOutcome, PlayerProfile, SkillRecord } from '../src/types.js';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SimPlayer {
  id: string;
  trueSkill: number;
  profile: PlayerProfile;
  rec: SkillRecord;
  busyUntil: number;
  queued: boolean;
  /** Barcha raqiblar tarixi (bot ham). */
  history: string[];
}

function runSim(seed: number) {
  const r = rng(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const players: SimPlayer[] = Array.from({ length: 240 }, (_, i) => {
    const u = r();
    const profile: PlayerProfile =
      u < 0.15 ? { ageGroup: 'kids', parentalConsent: r() < 0.7 } : u < 0.4 ? { ageGroup: 'teen' } : { ageGroup: 'pro', flagged: r() < 0.03 };
    return { id: `p${i}`, trueSkill: 1000 + 220 * gauss(), profile, rec: newSkillRecord(`p${i}`), busyUntil: Math.floor(r() * 60_000), queued: false, history: [] };
  });
  const byId = new Map(players.map((p) => [p.id, p]));
  let q: QueueState = createQueue();
  const violations: string[] = [];
  let matches = 0;
  let poor = 0;
  let botGames = 0;

  const outcomeFor = (a: SimPlayer, b: SimPlayer): BattleOutcome => {
    const pA = expectedScore(a.trueSkill, b.trueSkill);
    const aWins = r() < pA;
    const edge = Math.abs(pA - 0.5) * 2; // 0..1
    const winAlive = Math.min(5, Math.max(1, Math.round(1 + edge * 4 + gauss())));
    const loseAlive = 0;
    const wpm = (s: number) => Math.max(8, 40 + (s - 1000) / 8);
    return {
      winnerId: aWins ? a.id : b.id,
      reason: 'all_words_lost',
      players: [
        { playerId: a.id, aliveWords: aWins ? winAlive : loseAlive, netWpm: wpm(a.trueSkill), grossWpm: wpm(a.trueSkill) * 1.1, accuracy: 92 },
        { playerId: b.id, aliveWords: aWins ? loseAlive : winAlive, netWpm: wpm(b.trueSkill), grossWpm: wpm(b.trueSkill) * 1.1, accuracy: 92 },
      ],
    };
  };

  const END = 3 * 3600_000;
  for (let now = 0; now <= END; now += 2_000) {
    for (const p of players) {
      if (!p.queued && p.busyUntil <= now) {
        const e = enqueue(q, { record: p.rec, profile: p.profile, nowMs: now });
        q = e.state;
        if (e.status === 'bot_only') {
          p.rec = applyBotMatch(p.rec, e.offer.level, { netWpm: 30, accuracy: 90 }, r() < 0.5 ? 1 : 0);
          p.history.push(`bot:${e.offer.level}`);
          p.busyUntil = now + 150_000;
          botGames++;
          if (p.profile.ageGroup === 'kids' && e.offer.level > 3) violations.push('kids bot level');
        } else p.queued = true;
      }
    }
    const t = tickQueue(q, now);
    q = t.state;
    for (const m of t.matches) {
      const a = byId.get(m.players[0])!;
      const b = byId.get(m.players[1])!;
      // Qoidalarni mustaqil qayta tekshirish.
      const e = expectedScore(mbOf(a.rec), mbOf(b.rec));
      if (e < 0.15 || e > 0.85) violations.push(`E=${e}`);
      if (a.profile.ageGroup !== b.profile.ageGroup) violations.push('age mix');
      if (a.profile.flagged || b.profile.flagged) violations.push('flagged');
      if ((a.profile.ageGroup === 'kids' && !a.profile.parentalConsent) || (b.profile.ageGroup === 'kids' && !b.profile.parentalConsent)) violations.push('consent');
      if (violatesNewPlayerProtection(a.rec, b.rec)) violations.push('protection');
      const res = applyRatedMatch(a.rec, b.rec, outcomeFor(a, b));
      a.rec = res.a;
      b.rec = res.b;
      a.history.push(b.id);
      b.history.push(a.id);
      for (const p of [a, b]) {
        p.queued = false;
        p.busyUntil = now + 120_000 + Math.floor(r() * 120_000);
      }
      matches++;
      if (res.report.poor) poor++;
    }
    for (const o of t.botOffers) {
      if (r() < 0.6) {
        const p = byId.get(o.playerId)!;
        q = dequeue(q, p.id);
        p.queued = false;
        p.rec = applyBotMatch(p.rec, o.level, { netWpm: 30, accuracy: 90 }, r() < 0.5 ? 1 : 0);
        p.history.push(`bot:${o.level}`);
        p.busyUntil = now + 150_000;
        botGames++;
        if (p.profile.ageGroup === 'kids' && o.level > 3) violations.push('kids bot level');
      }
    }
  }
  // Takroriylik: har qanday ketma-ket 5 jangda bir xil odam raqib ≤ 2.
  for (const p of players) {
    for (let i = 0; i + 5 <= p.history.length; i++) {
      const w = p.history.slice(i, i + 5).filter((x) => !x.startsWith('bot:'));
      const counts = new Map<string, number>();
      for (const x of w) counts.set(x, (counts.get(x) ?? 0) + 1);
      if ([...counts.values()].some((c) => c > 2)) violations.push(`repeat ${p.id}`);
    }
  }
  return { players, violations, matches, poor, botGames };
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
    syy += (ys[i]! - my) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
}

describe('Juftlashtirish simulyatsiyasi (240 o‘yinchi, 3 soat)', () => {
  const sim = runSim(20261207);

  it('hech bir qoida buzilmaydi (E, yosh, rozilik, anti-cheat, himoya, takroriylik, bolalar boti)', () => {
    expect(sim.violations).toEqual([]);
    expect(sim.matches).toBeGreaterThan(500);
    expect(sim.botGames).toBeGreaterThan(0);
  });

  it('reyting haqiqiy kuchga yaqinlashadi (korrelyatsiya > 0.85)', () => {
    const rated = sim.players.filter((p) => p.rec.ratedGames >= 15);
    expect(rated.length).toBeGreaterThan(80);
    const c = pearson(rated.map((p) => p.trueSkill), rated.map((p) => p.rec.rating.rating));
    expect(c).toBeGreaterThan(0.85);
  });

  it('sifatsiz (5:0) janglar ulushi kichik (< 10%)', () => {
    expect(sim.poor / sim.matches).toBeLessThan(0.1);
  });

  it('o‘ynagan o‘yinchilarda RD kamayadi', () => {
    const rated = sim.players.filter((p) => p.rec.ratedGames >= 15);
    const avgRd = rated.reduce((s, p) => s + p.rec.rating.rd, 0) / rated.length;
    expect(avgRd).toBeLessThan(CFG.glicko.initialRd / 2);
  });

  it('bir xil seed — bir xil natija', () => {
    const again = runSim(20261207);
    expect(again.matches).toBe(sim.matches);
    expect(again.players.map((p) => p.rec.rating.rating)).toEqual(sim.players.map((p) => p.rec.rating.rating));
  });
});
