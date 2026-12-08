import { describe, expect, it } from 'vitest';
import {
  AGE_GROUPS, computeDifficulty, createLexicon, createModerator, getDefaultLexicon, isLifeWordShape, PLACEHOLDER_BLOCKLIST,
  SEED_GROUPS, seedInputs, type BlocklistFile,
} from '../src/index.js';

const lx = getDefaultLexicon();

describe('boshlang‘ich lug‘at', () => {
  it('seed so‘zlarining hammasi qabul qilingan (rad etilgan yo‘q)', () => {
    expect(lx.rejected).toEqual([]);
    expect(lx.size).toBeGreaterThan(500);
  });

  it('har bir yozuv maydonlari to‘g‘ri hisoblangan', () => {
    for (const e of lx.entries()) {
      expect(e.word).toBe(e.word.normalize('NFC').toLowerCase());
      expect(e.word).toMatch(/^[a-z][a-z']*$/);
      expect(e.displayWord).not.toMatch(/'/);
      expect(e.keystrokes).toBe([...e.word].length);
      expect(e.letters).toBeLessThanOrEqual(e.keystrokes);
      expect(['easy', 'medium', 'hard']).toContain(e.difficulty);
      expect(AGE_GROUPS).toContain(e.ageGroup);
      expect(e.tags.length).toBeGreaterThan(0);
      expect(e.lifeWordEligible).toBe(isLifeWordShape(e.word));
    }
  });

  it('namuna yozuv', () => {
    expect(lx.get('oʻqituvchi')).toMatchObject({
      word: "o'qituvchi", displayWord: 'oʻqituvchi', letters: 8, keystrokes: 10, ageGroup: 'kids', curated: true, digraphs: ["o'", 'ch'],
    });
    expect(lx.get("ma'no")).toMatchObject({ displayWord: 'maʼno', hasTutuq: true });
  });

  it('takroriy seed so‘zlari birlashadi: teglar qo‘shiladi, eng kichik yosh guruhi olinadi', () => {
    const rank = { kids: 0, teen: 1, pro: 2 } as const;
    const expected = new Map<string, { tags: Set<string>; age: 'kids' | 'teen' | 'pro' }>();
    for (const i of seedInputs()) {
      const cur = expected.get(i.word) ?? { tags: new Set<string>(), age: 'pro' as const };
      for (const t of i.tags ?? []) cur.tags.add(t);
      if (rank[i.ageGroup!] < rank[cur.age]) cur.age = i.ageGroup!;
      expected.set(i.word, cur);
    }
    expect(expected.size).toBe(lx.size);
    for (const [w, x] of expected) {
      const e = lx.get(w)!;
      expect(e.ageGroup).toBe(x.age);
      expect(e.tags).toEqual([...x.tags].sort());
    }
  });

  it('Dictionary interfeysi: has / isBanned / isKidsApproved — istalgan apostrof bilan', () => {
    expect(lx.has('Oʻqituvchi')).toBe(true);
    expect(lx.has('o`qituvchi')).toBe(true);
    expect(lx.has('qwert')).toBe(false);
    expect(lx.isBanned('ahm0q')).toBe(true);
    expect(lx.isKidsApproved('kitob')).toBe(true);
    expect(lx.isKidsApproved('algoritm')).toBe(false); // teen
    expect(lx.isKidsApproved('qwert')).toBe(false);
  });
});

describe('bolalar to‘plami', () => {
  it('faqat curated + kids so‘zlar', () => {
    const kids = lx.kidsWords();
    expect(kids.length).toBeGreaterThan(300);
    for (const e of kids) {
      expect(e.curated).toBe(true);
      expect(e.ageGroup).toBe('kids');
      expect(lx.isBanned(e.word, 'kids')).toBe(false);
    }
  });

  it('curated bo‘lmagan kids so‘zi bolalar to‘plamiga kirmaydi', () => {
    const l = createLexicon([{ word: 'kitob', ageGroup: 'kids', curated: false }, { word: 'qalam', ageGroup: 'kids', curated: true }]);
    expect(l.isKidsApproved('kitob')).toBe(false);
    expect(l.isKidsApproved('qalam')).toBe(true);
  });

  it('faqat bolalar uchun taqiqlangan so‘z bolalar to‘plamidan chiqadi, lekin teen/pro da qoladi', () => {
    const extra: BlocklistFile = { format: 'teztype-blocklist', version: 1, source: { name: 't' }, entries: [{ term: 'jinni', category: 'insult', severity: 1, appliesTo: ['kids'] }] };
    const l = createLexicon([{ word: 'jinni', ageGroup: 'kids', curated: true }], { moderator: createModerator([PLACEHOLDER_BLOCKLIST, extra]) });
    expect(l.isKidsApproved('jinni')).toBe(false);
    expect(l.isAllowedFor('jinni', 'teen')).toBe(true);
  });
});

describe('so‘rovlar', () => {
  it('yosh guruhi: teen pro so‘zlarini ko‘rmaydi, pro hammasini ko‘radi', () => {
    expect(lx.query({ ageGroup: 'teen' }).some((e) => e.ageGroup === 'pro')).toBe(false);
    expect(lx.query({ ageGroup: 'pro' }).length).toBe(lx.size);
    expect(lx.isAllowedFor('muvaffaqiyat', 'teen')).toBe(false);
    expect(lx.isAllowedFor('muvaffaqiyat', 'pro')).toBe(true);
  });

  it('uzunlik, qiyinlik, teg, belgilar, birikmalar', () => {
    const r = lx.query({ minLength: 5, maxLength: 10, difficulty: 'hard', tags: ['hayvonlar'] });
    expect(r.length).toBeGreaterThan(0);
    for (const e of r) {
      expect(e.keystrokes).toBeGreaterThanOrEqual(5);
      expect(e.keystrokes).toBeLessThanOrEqual(10);
      expect(e.difficulty).toBe('hard');
      expect(e.tags).toContain('hayvonlar');
    }
    const home = lx.query({ onlyChars: 'asdfghjkl' });
    expect(home.map((e) => e.word)).toEqual(expect.arrayContaining(['asal', 'dala', 'shakl']));
    for (const e of home) expect(e.word).toMatch(/^[asdfghjkl]+$/);
    for (const e of lx.query({ digraphs: ['ng'] })) expect(e.digraphs).toContain('ng');
    const letters = lx.query({ unit: 'letters', minLength: 9 });
    for (const e of letters) expect(e.letters).toBeGreaterThanOrEqual(9);
    expect(lx.query({ limit: 3 })).toHaveLength(3);
  });

  it('prefiks qidiruv (tartiblangan, yosh bo‘yicha filtr)', () => {
    const r = lx.byPrefix('ko', 50);
    expect(r.length).toBeGreaterThan(2);
    expect(r.every((e) => e.word.startsWith('ko'))).toBe(true);
    expect(r.map((e) => e.word)).toEqual([...r.map((e) => e.word)].sort());
    expect(lx.byPrefix('Oʻq', 10).map((e) => e.word)).toContain("o'qituvchi");
    expect(lx.byPrefix('mu', 50, 'teen').some((e) => e.word === 'muvaffaqiyat')).toBe(false);
  });

  it('teglar ro‘yxati', () => {
    const tags = lx.tags();
    for (const g of SEED_GROUPS) for (const t of g.tags) expect(tags[t]).toBeGreaterThan(0);
  });
});

describe('qurish, rad etish va JSON', () => {
  it('noto‘g‘ri va taqiqlangan so‘zlar sababi bilan rad etiladi', () => {
    const l = createLexicon([
      { word: 'kitob' }, { word: '' }, { word: 'kitob1' }, { word: "'olma" }, { word: 'a' }, { word: 'a'.repeat(30) }, { word: 'Axmoq' }, { word: 'мактаб' },
    ]);
    expect(l.size).toBe(1);
    expect(l.rejected.map((r) => r.reason)).toEqual(['empty', 'invalid_char', 'bad_apostrophe', 'too_short', 'too_long', 'blocked', 'invalid_char']);
  });

  it('apostrof variantlari bitta so‘zga birlashadi', () => {
    const l = createLexicon([{ word: 'oʻrik', tags: ['a'] }, { word: "O'RIK", tags: ['b'], curated: true, ageGroup: 'kids' }, { word: 'o‘rik' }]);
    expect(l.size).toBe(1);
    expect(l.get("o'rik")).toMatchObject({ tags: ['a', 'b'], curated: true, ageGroup: 'kids' });
  });

  it('qo‘lda berilgan qiyinlik saqlanadi; JSON aylanmasi', () => {
    const l = createLexicon([{ word: 'kitob', difficulty: 'hard', tags: ['x'] }, { word: 'qalam' }]);
    expect(l.get('kitob')!.difficulty).toBe('hard');
    expect(computeDifficulty('kitob').level).not.toBe('hard');
    const json = l.toJSON('test');
    expect(json).toMatchObject({ format: 'teztype-lexicon', version: 1, source: 'test', count: 2 });
    expect(json.entries[0]).toEqual({ word: 'kitob', tags: ['x'], ageGroup: 'pro', curated: false, difficulty: 'hard' });
    const back = createLexicon(JSON.parse(JSON.stringify(json)));
    expect(back.entries()).toEqual(l.entries());
  });

  it('JSON dan kelgan noto‘g‘ri maydonlar tashlab yuboriladi', () => {
    const l = createLexicon({ format: 'teztype-lexicon', version: 1, entries: [{ word: 'kitob', ageGroup: 'adult' as never, difficulty: 'x' as never, tags: [1 as never, 'ok'] }] });
    expect(l.get('kitob')).toMatchObject({ ageGroup: 'pro', tags: ['ok'] });
  });

  it('extend: yangi lug‘at, asl o‘zgarmaydi', () => {
    const l2 = lx.extend([{ word: 'yangiso‘z', tags: ['test'] }]);
    expect(l2.has("yangiso'z")).toBe(true);
    expect(lx.has("yangiso'z")).toBe(false);
    expect(l2.size).toBe(lx.size + 1);
  });
});
