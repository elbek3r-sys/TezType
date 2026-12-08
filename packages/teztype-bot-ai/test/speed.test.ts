/**
 * Tezlik: o‘lchangan yalpi WPM (yadro hisoblaydi: tugmalar ÷ 5 ÷ daqiqa,
 * birinchi tugmadan jang oxirigacha) maqsaddan ±10% ichida.
 */
import { describe, expect, it } from 'vitest';
import { BOT_LEVELS, nominalKeyMs, type BotLevel } from '../src/index.js';
import { aggregateGross, botSummary, duel, seeds, type Duel } from './helpers.js';

const LEVELS: BotLevel[] = [1, 2, 3, 4, 5, 6];

describe.each(LEVELS)('%i-daraja tezligi', (level) => {
  const target = BOT_LEVELS[level].wpm;

  it('passiv raqibga qarshi: har bir jangda ±10%', () => {
    for (const seed of seeds(12, `idle${level}_`)) {
      const g = botSummary(duel({ level, seed, arena: 'public' })).grossWpm;
      expect(Math.abs(g - target) / target, `seed ${seed}: ${g}`).toBeLessThanOrEqual(0.1);
    }
  });

  it('faol raqibga qarshi (hujum, tiklash, rejim almashtirish bilan): jami ±10%', () => {
    const ds: Duel[] = seeds(12, `act${level}_`).map((seed, i) =>
      duel({ level, seed, arena: 'public', opponent: { keyMs: nominalKeyMs([20, 35, 50, 70, 90, 100][i % 6]!) } }),
    );
    const g = aggregateGross(ds);
    expect(Math.abs(g - target) / target, `${g}`).toBeLessThanOrEqual(0.1);
  });

  it('o‘yin sikli (16 ms kadr) bilan ham ±10%', () => {
    const ds = seeds(6, `frame${level}_`).map((seed) => duel({ level, seed, arena: 'public', frameMs: 16 }));
    const g = aggregateGross(ds);
    expect(Math.abs(g - target) / target, `${g}`).toBeLessThanOrEqual(0.1);
  });
});

describe('So‘z tezligi tebranishi va ritm', () => {
  const d = duel({ level: 4, seed: 'rhythm', arena: 'public', opponent: { keyMs: 400 } });
  const plans = d.bot.trace!.filter((e) => e.kind === 'plan');

  it('har so‘z uchun tezlik koeffitsienti 0.85–1.15 oralig‘ida va haqiqatan tebranadi', () => {
    const fs = plans.map((p) => (p.kind === 'plan' ? p.factor : 0));
    expect(fs.length).toBeGreaterThan(15);
    for (const f of fs) expect(f).toBeGreaterThanOrEqual(0.85), expect(f).toBeLessThanOrEqual(1.15);
    expect(Math.max(...fs) - Math.min(...fs)).toBeGreaterThan(0.15);
  });

  it('o‘lchangan so‘z tezliklari turlicha (robotdek bir xil emas)', () => {
    // Xatosiz so‘zlar uchun o‘rtacha tugma oralig‘i.
    const keys = d.botInputs.filter((i) => i.type === 'KEY').map((i) => i.nowMs);
    const checks = d.botEvents.filter((e) => e.type === 'KEY_CHECK');
    const perWord: number[] = [];
    let start = -1;
    checks.forEach((c, idx) => {
      if (c.type !== 'KEY_CHECK') return;
      if (!c.ok) { start = -1; return; }
      if (c.pos === 0) start = idx;
      const done = d.botEvents.find((e) => e.type === 'WORD_DONE' && e.seq > c.seq && e.seq <= c.seq + 3);
      if (done && start >= 0 && idx > start) perWord.push((keys[idx]! - keys[start]!) / (idx - start));
    });
    expect(perWord.length).toBeGreaterThan(10);
    const mean = perWord.reduce((a, b) => a + b, 0) / perWord.length;
    const sd = Math.sqrt(perWord.reduce((a, b) => a + (b - mean) ** 2, 0) / perWord.length);
    expect(sd / mean).toBeGreaterThan(0.04);
    for (const w of perWord) expect(w / mean).toBeGreaterThan(0.65), expect(w / mean).toBeLessThan(1.45);
  });

  it('tugmalar oralig‘i odamsimon: notekis (CV > 0.1), ≥ 30 ms, 250 WPM dan past', () => {
    for (const level of LEVELS) {
      const x = duel({ level, seed: `cv${level}`, arena: 'public' });
      const ts = x.botInputs.filter((i) => i.type === 'KEY').map((i) => i.nowMs);
      const gaps = ts.slice(1).map((t, i) => t - ts[i]!);
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      const sd = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length);
      expect(sd / mean).toBeGreaterThan(0.1);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(30);
      expect(botSummary(x).grossWpm).toBeLessThan(250);
    }
  });

  it('yuqori daraja tezroq: sof WPM darajalar bo‘yicha o‘sadi', () => {
    const net = LEVELS.map((level) => botSummary(duel({ level, seed: 'mono', arena: 'public' })).netWpm);
    for (let i = 1; i < net.length; i++) expect(net[i]!).toBeGreaterThan(net[i - 1]!);
  });
});
