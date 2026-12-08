import { describe, expect, it } from 'vitest';
import { generateExercise, getDefaultLexicon, LESSON_STAGES, normalizeText, stageWordPool, STAGES } from '../src/index.js';

const lx = getDefaultLexicon();
const onlyChars = (text: string, allowed: string) => [...text.replace(/ /g, '')].every((c) => allowed.includes(c));

describe('o‘quv bosqichlari mashq generatori', () => {
  it('9 ta bosqich, o‘tish shartlari hujjatdagidek', () => {
    expect(LESSON_STAGES).toHaveLength(9);
    expect(STAGES[2].pass).toEqual({ minAccuracy: 95, minWpm: 10 });
    expect(STAGES[9].pass).toEqual({ minAccuracy: 96, minWpm: 40 });
  });

  it.each([1, 2, 3, 4] as const)('%i-bosqich: faqat o‘rganilgan tugmalar, har bandda yangi tugma bor', (stage) => {
    for (const ageGroup of ['kids', 'pro'] as const) {
      const ex = generateExercise(stage, { seed: 11, ageGroup });
      expect(ex.items).toHaveLength(20);
      for (const it of ex.items) {
        expect(onlyChars(it.text, STAGES[stage].allowedKeys!)).toBe(true);
        expect([...it.text].some((c) => STAGES[stage].focus.includes(c))).toBe(true);
      }
    }
  });

  it('1-bosqich: F, J, D, K mashqlari', () => {
    const ex = generateExercise(1, { seed: 1 });
    expect(ex.text).toMatch(/^[fjdk ]+$/);
  });

  it('2-bosqichda asosiy qator so‘zlari (asal, dala …) ishlatiladi', () => {
    const ex = generateExercise(2, { seed: 3, count: 30, wordShare: 1 });
    expect(ex.items.filter((i) => i.kind === 'word').length).toBeGreaterThan(5);
  });

  it('5-bosqich: tutuq, oʻ, gʻ', () => {
    const ex = generateExercise(5, { seed: 2 });
    for (const it of ex.items) expect(it.text).toContain("'");
    expect(ex.text).toMatch(/[ʻʼ]/u);
  });

  it('6-bosqich: sh, ch, ng birikmalari', () => {
    const ex = generateExercise(6, { seed: 2 });
    for (const it of ex.items) expect(it.text).toMatch(/sh|ch|ng/);
  });

  it('7-bosqich: qisqa (≤5) va uzun (≥8) so‘zlar', () => {
    const ex = generateExercise(7, { seed: 9, count: 10 });
    expect(ex.items.filter((i) => i.keystrokes <= 5)).toHaveLength(5);
    expect(ex.items.filter((i) => i.keystrokes >= 8)).toHaveLength(5);
  });

  it('8-bosqich: gaplar, tinish belgilari; 9-bosqich: matn', () => {
    const s = generateExercise(8, { seed: 4 });
    expect(s.items).toHaveLength(5);
    for (const it of s.items) {
      expect(it.kind).toBe('sentence');
      expect(it.display).toMatch(/^[A-ZOʻ]/u);
      expect(it.display).toMatch(/[.?!]$/);
      expect(it.text).toBe(normalizeText(it.display));
    }
    const t = generateExercise(9, { seed: 4 });
    expect(t.items).toHaveLength(1);
    expect(t.items[0]!.kind).toBe('text');
    expect(t.items[0]!.keystrokes).toBeGreaterThan(100);
  });

  it('bolalar: faqat bolalar to‘plami so‘zlari va bolalar gaplari', () => {
    for (const stage of [2, 3, 4, 5, 6, 7] as const) {
      for (const it of generateExercise(stage, { seed: 5, ageGroup: 'kids' }).items) {
        if (it.kind === 'word') expect(lx.isKidsApproved(it.text)).toBe(true);
      }
    }
    const extra = [{ text: 'Bu gap faqat kattalar uchun.', ageGroup: 'pro' as const }];
    const kidsS = generateExercise(8, { seed: 1, ageGroup: 'kids', count: 50, sentences: extra });
    expect(kidsS.items.some((i) => i.display === extra[0]!.text)).toBe(false);
  });

  it('deterministik; tugmalar soni bo‘shliqlar bilan', () => {
    for (const stage of LESSON_STAGES) {
      const a = generateExercise(stage, { seed: 'x' });
      expect(generateExercise(stage, { seed: 'x' })).toEqual(a);
      expect(a.keystrokes).toBe(normalizeText(a.text).length);
    }
    expect(generateExercise(3, { seed: 1 }).text).not.toBe(generateExercise(3, { seed: 2 }).text);
  });

  it('stageWordPool', () => {
    expect(stageWordPool(1)).toEqual([]);
    expect(stageWordPool(2).length).toBeGreaterThan(5);
    expect(stageWordPool(6, 'kids').every((e) => e.digraphs.some((d) => d === 'sh' || d === 'ch' || d === 'ng'))).toBe(true);
  });

  it('noma’lum bosqich', () => {
    expect(() => generateExercise(10 as never)).toThrow(RangeError);
  });
});
