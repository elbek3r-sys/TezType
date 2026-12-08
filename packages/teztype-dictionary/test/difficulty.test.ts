import { describe, expect, it } from 'vitest';
import { computeDifficulty, createDictionaryConfig, difficultyFeatures, keyInfo } from '../src/index.js';

describe('klaviatura modeli', () => {
  it('qator va barmoqlar', () => {
    expect(keyInfo('f')).toMatchObject({ row: 'home', finger: 'L2', hand: 'left' });
    expect(keyInfo('j')).toMatchObject({ row: 'home', finger: 'R2', hand: 'right' });
    expect(keyInfo("'")).toMatchObject({ row: 'home', finger: 'R5' });
    expect(keyInfo('Q')).toMatchObject({ row: 'top', finger: 'L5', shift: true });
    expect(keyInfo('?')).toMatchObject({ row: 'bottom', shift: true });
    expect(keyInfo('ж')).toBeUndefined();
  });
});

describe('qiyinlik', () => {
  it('belgilar: birikmalar, tutuq, bir barmoq, qator sakrashi', () => {
    const f = difficultyFeatures("ma'no");
    expect(f).toMatchObject({ keystrokes: 5, tutuq: 1, digraphs: 0 });
    expect(difficultyFeatures('shaxmat').digraphs).toBe(1);
    expect(difficultyFeatures('ed').sameFinger).toBe(1); // e va d — chap o‘rta barmoq
    expect(difficultyFeatures('qz').sameFinger).toBe(1);
    expect(difficultyFeatures('ub').rowJumps).toBe(1); // yuqori → pastki
  });

  it('qisqa, asosiy qatordagi so‘zlar oson; uzun, murakkab so‘zlar qiyin', () => {
    expect(computeDifficulty('dala').level).toBe('easy');
    expect(computeDifficulty('kitob').level).toBe('easy');
    expect(computeDifficulty("o'qituvchi").level).toBe('hard');
    expect(computeDifficulty('velosiped').level).toBe('hard');
  });

  it('deterministik va apostrof variantiga bog‘liq emas', () => {
    expect(computeDifficulty('oʻqituvchi')).toEqual(computeDifficulty("o'qituvchi"));
  });

  it('chegaralar sozlamadan olinadi', () => {
    const cfg = createDictionaryConfig({ difficulty: { easyMax: 100, mediumMax: 200 } });
    expect(computeDifficulty("o'qituvchi", cfg).level).toBe('easy');
  });
});
