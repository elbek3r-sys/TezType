import { describe, expect, it } from 'vitest';
import { createDrill, drillKey, drillResult, nextKeyInfo, type DrillState } from '../src/controller/drill';

function typeAll(d: DrillState, msPerKey: number, map: (ch: string, i: number) => string = (c) => c): DrillState {
  let s = d;
  let t = 1000;
  while (s.finishedAtMs === null) {
    s = drillKey(s, map(s.target[s.pos]!, s.pos), t);
    t += msPerKey;
  }
  return s;
}

describe('drill', () => {
  it('1-bosqich faqat F J D K (+ bo‘shliq) tugmalaridan', () => {
    const d = createDrill(1, { seed: 1, ageGroup: 'pro' });
    expect(new Set(d.target.join('').replace(/ /g, ''))).toEqual(new Set([...d.target.join('').replace(/ /g, '')].filter((c) => 'fjdk'.includes(c))));
    expect(nextKeyInfo(d)?.row).toBe('home');
  });

  it("tutuq variantlari (‘ ’ ʻ `) kanonik ' ga teng; oʻ = 2 tugma", () => {
    const d = createDrill(5, { seed: 3, ageGroup: 'pro' });
    expect(d.target).toContain("'");
    const variants = ['‘', '’', 'ʻ', '`'];
    const done = typeAll(d, 200, (c, i) => (c === "'" ? variants[i % variants.length]! : c.toUpperCase()));
    expect(done.errors).toBe(0);
    expect(done.correct).toBe(d.target.length);
    expect(d.display.some((c) => c === 'ʻ' || c === 'ʼ')).toBe(true);
  });

  it('xato tugma kursorni siljitmaydi va xato tugma qayd etiladi', () => {
    let d = createDrill(1, { seed: 2, ageGroup: 'pro' });
    const first = d.target[0]!;
    d = drillKey(d, first === 'q' ? 'w' : 'q', 10);
    expect(d.pos).toBe(0);
    expect(d.errors).toBe(1);
    expect(d.errorKeys[first]).toBe(1);
    expect(d.missed[0]).toBe(true);
    expect(drillKey(d, 'Shift', 11)).toBe(d); // ko‘p belgili kalit e’tiborsiz
    d = drillKey(d, first, 20);
    expect(d.pos).toBe(1);
  });

  it('natija: shart bajarilsa o‘tadi va yulduz; ≥250 WPM shubhali', () => {
    const d = createDrill(2, { seed: 5, ageGroup: 'pro', count: 6 });
    const ok = drillResult(typeAll(d, 300)); // 40 WPM, 100%
    expect(ok.passed).toBe(true);
    expect(ok.stars).toBe(3);
    expect(ok.wpm).toBeGreaterThan(39);
    expect(ok.wpm).toBeLessThan(43);
    const slow = drillResult(typeAll(d, 2000)); // 6 WPM < 10
    expect(slow.passed).toBe(false);
    const bot = drillResult(typeAll(d, 30)); // 400 WPM
    expect(bot.suspicious).toBe(true);
    expect(bot.passed).toBe(false);
  });

  it('bolalar uchun faqat bolalar so‘zlari (deterministik seed)', () => {
    const a = createDrill(7, { seed: 'x', ageGroup: 'kids' });
    const b = createDrill(7, { seed: 'x', ageGroup: 'kids' });
    expect(a.target).toEqual(b.target);
    expect(a.exercise.ageGroup).toBe('kids');
  });
});
