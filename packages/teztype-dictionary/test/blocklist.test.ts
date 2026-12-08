import { describe, expect, it } from 'vitest';
import {
  createModerator, mergeBlocklists, moderationSkeleton, moderationSkeletons, PLACEHOLDER_BLOCKLIST,
  validateBlocklistFile, type BlocklistFile,
} from '../src/index.js';

const file = (entries: BlocklistFile['entries'], allow?: string[]): BlocklistFile => ({
  format: 'teztype-blocklist', version: 1, source: { name: 'test' }, entries, ...(allow ? { allow } : {}),
});

describe('moderatsiya skeleti', () => {
  it('apostrof, leet, takror, ajratuvchi, x/h, q/k bir xil skeletga tushadi', () => {
    const target = moderationSkeleton('ahmoq');
    expect(target).toBe('ahmok');
    for (const v of ['AHMOQ', 'axmoq', 'ahmok', 'a.h.m.o.q', 'a-h-m-o-q', 'a h m o q', 'ahmooooq', 'aahhmmooqq', "ah'moq", 'ahʻmoq', '4hm0q', '@hm0q', 'áhmóq', 'ａｈｍｏｑ']) {
      expect(moderationSkeletons(v)).toContain(target);
    }
  });

  it('kirill harflari: transliteratsiya va ko‘rinishdosh variantlar', () => {
    expect(moderationSkeletons('ахмоқ')).toContain('ahmok');
    expect(moderationSkeletons('аҳмоқ')).toContain('ahmok');
    // lotin «p» o‘rniga kirill «р»
    expect(moderationSkeletons('рarol')).toContain('parol');
    expect(moderationSkeletons('рarol')).toContain('rarol');
  });

  it('noaniq leet (1 → i yoki l) ikkala variantni beradi', () => {
    const v = moderationSkeletons('ki1ich');
    expect(v).toContain('kich'); // k-i-i-i-c-h → takror qisqaradi
    expect(v).toContain('kilich');
  });

  it('variantlar soni cheklangan', () => {
    expect(moderationSkeletons('1'.repeat(40)).length).toBeLessThanOrEqual(66);
  });
});

describe('moderator', () => {
  const mod = createModerator(PLACEHOLDER_BLOCKLIST);

  it.each(['ahmoq', 'Axmoq', 'AHM0Q', 'a.h.m.o.q', 'ahmooooq', "ah'moq", 'ahmoqlar', 'axmoqona', 'ахмоқ', 'tentak', 'T3NT4K', 'tentaklik', 'tenntakk'])(
    '%s bloklanadi',
    (w) => expect(mod.isBlocked(w)).toBe(true),
  );

  it.each(['kitob', 'olma', 'tent', 'maktab', 'ahil', "o'qituvchi", 'kenguru'])('%s bloklanmaydi', (w) => {
    expect(mod.isBlocked(w)).toBe(false);
  });

  it('natijada qaysi yozuv mos kelgani ko‘rsatiladi', () => {
    const r = mod.check('4xm0qlar');
    expect(r.blocked).toBe(true);
    expect(r.hits[0]).toMatchObject({ term: 'ahmoq', category: 'insult', severity: 1, match: 'stem' });
  });

  it('exact / stem / substring', () => {
    const m = createModerator(file([
      { term: 'yomonso', match: 'exact', category: 'other', severity: 1 },
      { term: 'qorason', match: 'stem', category: 'other', severity: 2 },
      { term: 'zzqqxx', match: 'substring', category: 'obscene', severity: 3 },
    ]));
    expect(m.isBlocked('yomonso')).toBe(true);
    expect(m.isBlocked('yomonsolar')).toBe(false);
    expect(m.isBlocked('qorasonlar')).toBe(true);
    expect(m.isBlocked('bizqorason')).toBe(false);
    expect(m.isBlocked('abzxqz')).toBe(false); // skelet abzhkz — zkh yo‘q
    expect(m.isBlocked('abzzqqxxcd')).toBe(true);
    expect(m.isBlocked('ab-z-q-x-cd')).toBe(true); // ajratuvchi va takror qisqarishi
  });

  it('appliesTo: faqat ko‘rsatilgan yosh guruhida', () => {
    const m = createModerator(file([{ term: 'jinni', category: 'insult', severity: 1, appliesTo: ['kids'] }]));
    expect(m.isBlocked('jinni', 'kids')).toBe(true);
    expect(m.isBlocked('jinni', 'teen')).toBe(false);
    expect(m.isBlocked('jinni')).toBe(false); // standart: pro
  });

  it('allow ro‘yxati (Scunthorpe istisnolari)', () => {
    const m = createModerator(file([{ term: 'tentak', category: 'insult', severity: 1 }], ['tentakula']));
    expect(m.isBlocked('tentakula')).toBe(false);
    expect(m.isBlocked('tentaklar')).toBe(true);
  });

  it('bir nechta manba birlashtiriladi', () => {
    const extra = file([{ term: 'yaramas', category: 'insult', severity: 1 }]);
    const m = createModerator([PLACEHOLDER_BLOCKLIST, extra]);
    expect(m.size).toBe(3);
    expect(m.sources.map((s) => s.name)).toContain('test');
    expect(m.isBlocked('yaramaslar')).toBe(true);
    const merged = mergeBlocklists('birlashgan', [PLACEHOLDER_BLOCKLIST, extra, extra]);
    expect(merged.entries).toHaveLength(3);
  });
});

describe('qora ro‘yxat fayli tekshiruvi', () => {
  it('namunaviy fayl to‘g‘ri', () => expect(validateBlocklistFile(PLACEHOLDER_BLOCKLIST).ok).toBe(true));

  it('noto‘g‘ri maydonlar aniq xato bilan rad etiladi', () => {
    const r = validateBlocklistFile({
      format: 'x', version: 2, source: {}, entries: [
        { term: '', category: 'insult', severity: 1 },
        { term: 'abc', category: 'nimadir', severity: 5 },
        { term: 'ab', match: 'stem', category: 'insult', severity: 1 },
        { term: 'abcd', category: 'insult', severity: 1, appliesTo: ['adults'] },
      ],
    });
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/format/);
    expect(r.errors.join('\n')).toMatch(/source\.name/);
    expect(r.errors.join('\n')).toMatch(/entries\[1\]\.category/);
    expect(r.errors.join('\n')).toMatch(/entries\[1\]\.severity/);
    expect(r.errors.join('\n')).toMatch(/entries\[2\].*juda qisqa/);
    expect(r.errors.join('\n')).toMatch(/entries\[3\]\.appliesTo/);
    expect(() => createModerator({ format: 'x' } as unknown as BlocklistFile)).toThrow(/yaroqsiz/);
  });

  it('qisqa so‘z exact rejimida ruxsat etiladi', () => {
    expect(validateBlocklistFile(file([{ term: 'ab', match: 'exact', category: 'other', severity: 1 }])).ok).toBe(true);
  });

  it('data/blocklist.example.json sxemaga mos', async () => {
    const { readFile } = await import('node:fs/promises');
    const data = JSON.parse(await readFile(new URL('../data/blocklist.example.json', import.meta.url), 'utf8'));
    expect(validateBlocklistFile(data).errors).toEqual([]);
  });
});
