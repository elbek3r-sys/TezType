/**
 * Xato modeli: so‘zga xato ehtimoli, so‘z o‘rtasida, 180–400 ms pauza,
 * yadro qoidasiga ko‘ra so‘z boshidan qayta yozish.
 */
import type { KeyCheckEvent } from '@teztype/core';
import { describe, expect, it } from 'vitest';
import { BOT_LEVELS, neighborsOf, type BotLevel } from '../src/index.js';
import { duel, ignoredFor, seeds, type Duel } from './helpers.js';

const LEVELS: BotLevel[] = [1, 2, 3, 4, 5, 6];
/** Xato tugmadan keyingi botning navbatdagi harakatigacha bo‘lgan vaqt. */
function errorPauses(d: Duel): number[] {
  const out: number[] = [];
  const keys = d.botInputs.filter((i) => i.type === 'KEY');
  checks(d).forEach((c, i) => {
    if (c.ok) return;
    const k = keys[i]!;
    const at = d.botInputs.indexOf(k);
    const next = d.botInputs[at + 1];
    if (next) out.push(next.nowMs - k.nowMs);
  });
  return out;
}

const checks = (d: Duel) => d.botEvents.filter((e): e is KeyCheckEvent => e.type === 'KEY_CHECK');

/** Urinishlar: har bir pos=0 dagi KEY_CHECK yangi urinish; xatoli urinishlar soni. */
function attemptStats(ds: Duel[]) {
  let attempts = 0;
  let failed = 0;
  for (const d of ds) {
    for (const c of checks(d)) {
      if (c.pos === 0) attempts++;
      if (!c.ok) failed++;
    }
  }
  return { attempts, failed, rate: failed / attempts };
}

describe.each(LEVELS)('%i-daraja xato ehtimoli', (level) => {
  it('o‘lchangan so‘zga xato ulushi jadvaldagiga yaqin', () => {
    const ds = seeds(30, `err${level}_`).map((seed) => duel({ level, seed, arena: 'public', opponent: { keyMs: 700 } }));
    const { attempts, rate } = attemptStats(ds);
    const p = BOT_LEVELS[level].wordErrorRate;
    // Binomial: 4 standart og‘ish ichida (va kamida ±0.02).
    const tol = Math.max(0.02, 4 * Math.sqrt((p * (1 - p)) / attempts));
    expect(attempts).toBeGreaterThan(300);
    expect(Math.abs(rate - p), `rate=${rate} n=${attempts}`).toBeLessThanOrEqual(tol);
  });
});

describe('Xato qanday yuz beradi', () => {
  const ds = seeds(25, 'mid').map((seed, i) => duel({ level: (1 + (i % 3)) as BotLevel, seed, arena: 'public', opponent: { keyMs: 600 } }));
  const kids = seeds(20, 'kmid').map((seed) => duel({ level: 1, seed, ageMode: 'kids', opponent: { keyMs: 600 }, maxMs: 240_000 }));

  it('xato so‘z o‘rtasida (birinchi va oxirgi harfda emas)', () => {
    let n = 0;
    for (const d of [...ds, ...kids]) {
      const st = d.result.state;
      for (const c of checks(d)) {
        if (c.ok) continue;
        const owner = st.players.find((p) => p.id === c.ownerId)!;
        const len = [...owner.words[c.wordIndex]!.text].length;
        expect(c.pos).toBeGreaterThanOrEqual(1);
        expect(c.pos).toBeLessThanOrEqual(len - 2);
        n++;
      }
    }
    expect(n).toBeGreaterThan(50);
  });

  it('xato tugma — kutilgan harfga QWERTY qo‘shni tugma', () => {
    for (const d of ds) for (const c of checks(d)) if (!c.ok) expect(neighborsOf(c.expected)).toContain(c.typed);
  });

  it('xatodan keyin WORD_RESET va so‘z boshidan (pos 0) qayta yoziladi', () => {
    for (const d of ds) {
      const cs = checks(d);
      cs.forEach((c, i) => {
        if (c.ok) return;
        const reset = d.botEvents.find((e) => e.type === 'WORD_RESET' && e.seq > c.seq);
        expect(reset).toMatchObject({ reason: 'error', prevPos: c.pos });
        const next = cs[i + 1];
        if (next && next.mode === c.mode && next.wordIndex === c.wordIndex) expect(next.pos).toBe(0);
      });
    }
  });

  it('standart rejimda pauza 180–400 ms va 250 ms xato jazosidan uzun', () => {
    const pauses = ds.flatMap(errorPauses);
    expect(pauses.length).toBeGreaterThan(30);
    expect(Math.min(...pauses)).toBeGreaterThanOrEqual(251);
    expect(Math.max(...pauses)).toBeLessThanOrEqual(400);
  });

  it('bolalar rejimida (jazo yo‘q) pauza 180–400 ms', () => {
    const pauses = kids.flatMap(errorPauses);
    expect(pauses.length).toBeGreaterThan(10);
    expect(Math.min(...pauses)).toBeGreaterThanOrEqual(180);
    expect(Math.max(...pauses)).toBeLessThanOrEqual(400);
    expect(Math.min(...pauses)).toBeLessThan(250); // jazo yo‘q — qisqa pauzalar ham bor
  });

  it('bot hech qachon yadro tomonidan rad etiladigan kirish yubormaydi (jazo vaqtida tugma ham)', () => {
    for (const d of [...ds, ...kids]) expect(ignoredFor(d)).toEqual([]);
  });

  it('xato statistikasi yadroda qayd etiladi (errorKeys)', () => {
    const d = ds.find((x) => checks(x).some((c) => !c.ok))!;
    const p = d.result.state.players.find((x) => x.id === 'bot')!;
    expect(p.stats.errors).toBe(checks(d).filter((c) => !c.ok).length);
    expect(Object.values(p.stats.errorKeys).reduce((a, b) => a + b, 0)).toBe(p.stats.errors);
  });
});
