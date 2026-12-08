/**
 * v1.0 moderatsiya auditi: obfuskatsiya, erkin matn (xona nomi) va taxallus ichiga yashirilgan so‘zlar,
 * hamda lug‘atning o‘zida noto‘g‘ri bloklar (Scunthorpe) yo‘qligi.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createModerator, getDefaultLexicon, PLACEHOLDER_BLOCKLIST, type BlocklistFile } from '../src/index.js';

const example = JSON.parse(readFileSync(new URL('../data/blocklist.example.json', import.meta.url), 'utf8')) as BlocklistFile;
const mod = createModerator([PLACEHOLDER_BLOCKLIST, example]);

const OBFUSCATED = [
  // leet
  'ahm0q', '4hm0q', '@hmoq', 'a#moq'.replace('#', 'h'), 't3nt4k', '7en7ak',
  // takror harflar
  'ahhhmoooq', 'tttentakkk',
  // apostrof variantlari va ajratuvchilar
  "ah'moq", 'ahʻmoq', 'ahʼmoq', 'ah`moq', 'ah´moq', 'a.h.m.o.q', 'a-h-m-o-q', 'a_h_m_o_q',
  // kirill / homoglif / to‘liq kenglik / diakritika / ko‘rinmas belgi
  'ахмоқ', 'аҳмоқ', 'ahmоq' /* kirill о */, 'ａｈｍｏｑ', 'áhmóq', 'ah​moq', 'ah­moq',
  // x/h, q/k almashinuvi va qo‘shimchalar
  'axmoq', 'ahmok', 'ahmoqlar', 'axmoqona',
];

describe('obfuskatsiya (check)', () => {
  it.each(OBFUSCATED)('%s bloklanadi', (w) => expect(mod.isBlocked(w), w).toBe(true));
  it('jinni — faqat bolalar rejimida', () => {
    expect(mod.isBlocked('j1nn1', 'kids')).toBe(true);
    expect(mod.isBlocked('j1nn1', 'pro')).toBe(false);
  });
});

describe('erkin matn: checkText (xona nomi, vazifa sarlavhasi)', () => {
  it('ibora ichidagi so‘z topiladi (check() buni o‘tkazib yuborardi)', () => {
    expect(mod.isBlocked('Biz ahmoqlar')).toBe(false); // eski xulq: faqat matn boshidan
    for (const t of ['Biz ahmoqlar', '5-sinf  t3ntaklari', 'Do‘stlar,axmoq!', 'zo‘r «ahmoq» jamoa']) {
      expect(mod.checkText(t).blocked, t).toBe(true);
    }
  });
  it('oddiy nomlar bloklanmaydi', () => {
    for (const t of ['5-B sinf', 'Tezkor bolalar', 'Oʻqituvchi Malika opa guruhi', 'Shanba musobaqasi']) {
      expect(mod.checkText(t, 'kids').blocked, t).toBe(false);
    }
  });
});

describe('taxallus: checkIdentifier', () => {
  it.each(['SuperAhmoq', 'super_ahmoq', 'mr-tentak', 'superahmoq', 'Xx4hm0qxX', 'ahmoq2010', 'TENTAKboy'])('%s bloklanadi', (n) => {
    expect(mod.checkIdentifier(n).blocked).toBe(true);
  });
  it.each(['TezBurgut42', 'ZukkoLochin17', 'oquvchi_ab12cd', 'Kitobxon', 'Tentir'])('%s bloklanmaydi', (n) => {
    expect(mod.checkIdentifier(n, 'kids').blocked).toBe(false);
  });
});

describe('noto‘g‘ri bloklar yo‘q (Scunthorpe)', () => {
  it('standart lug‘atning birorta so‘zi ham bloklanmaydi (check, checkText, checkIdentifier; barcha yosh guruhlari)', () => {
    const bad: string[] = [];
    for (const e of getDefaultLexicon().entries()) {
      for (const g of ['kids', 'teen', 'pro'] as const) {
        if (mod.isBlocked(e.word, g) || mod.checkText(e.displayWord, g).blocked || mod.checkIdentifier(e.word, g).blocked) bad.push(`${e.word}/${g}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
