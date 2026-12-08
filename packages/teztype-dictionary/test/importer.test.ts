import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cleanToken, createLexicon, LexiconImporter, tokenize } from '../src/index.js';
import { importFileInto } from '../src/node.js';
import { parseArgs, runImport } from '../src/cli/import.js';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));

describe('tokenlash va tozalash', () => {
  it('apostrof variantlari bilan so‘zlar; tinish va tire ajratadi, raqam token ichida qoladi (keyin rad etiladi)', () => {
    expect(tokenize('Oʻzbekiston — goʻzal! "Bog‘da" 2026-yil, ko‘k-yashil, ahm0q.')).toEqual(["O'zbekiston", "go'zal", "Bog'da", '2026', 'yil', "ko'k", 'yashil', 'ahm0q']);
  });

  it('qo‘shtirnoq apostroflari olib tashlanadi, togʻ/bogʻ dagi saqlanadi', () => {
    expect(cleanToken("'kitob'")).toBe('kitob');
    expect(cleanToken("tog'")).toBe("tog'");
    expect(cleanToken("'bog''")).toBe("bog'");
    expect(cleanToken("ma'no")).toBe("ma'no");
    expect(cleanToken("'''")).toBe('');
  });
});

describe('LexiconImporter', () => {
  it('normalizatsiya, takrorlar, bloklangan va noto‘g‘ri so‘zlar', () => {
    const imp = new LexiconImporter();
    imp.addText("Kitob KITOB kitob' o‘rik oʻrik o'rik ahmoq AXM0Q 'tentaklar' a мактаб café");
    const f = imp.toFile('t');
    expect(f.entries.map((e) => e.word)).toEqual(['kitob', "o'rik"]);
    expect(imp.stats).toMatchObject({ tokens: 12, added: 2, duplicates: 4 });
    expect(imp.stats.rejected.blocked).toBe(2); // ahmoq, tentaklar
    expect(imp.stats.rejected.invalid_char).toBe(3); // AXM0Q (raqam), мактаб, café
    expect(imp.stats.rejected.too_short).toBeGreaterThanOrEqual(1); // a
  });

  it('curated → kids (standart), --age ustun turadi, teglar qo‘shiladi', () => {
    const a = new LexiconImporter({ curated: true, tags: ['yangi'] });
    a.addText('qalam');
    expect(a.toFile().entries[0]).toEqual({ word: 'qalam', tags: ['yangi'], ageGroup: 'kids', curated: true });
    const b = new LexiconImporter({ curated: true, ageGroup: 'teen' });
    b.addText('qalam');
    expect(b.toFile().entries[0]).toMatchObject({ ageGroup: 'teen', curated: true });
    const c = new LexiconImporter();
    c.addText('qalam');
    expect(c.toFile().entries[0]).toMatchObject({ ageGroup: 'pro', curated: false });
  });

  it('JSON: satrlar, yozuvlar, { words }, LexiconFile', () => {
    const imp = new LexiconImporter();
    imp.addJson(['olma', 'katta uy']);
    imp.addJson({ words: ['nok'] });
    imp.addJson({ format: 'teztype-lexicon', version: 1, entries: [{ word: 'Anor', tags: ['mevalar'], ageGroup: 'kids', curated: true }, { word: 'olma', tags: ['mevalar'] }] });
    const f = imp.toFile();
    expect(f.entries.map((e) => e.word)).toEqual(['anor', 'katta', 'nok', 'olma', 'uy']);
    expect(f.entries.find((e) => e.word === 'olma')).toMatchObject({ tags: ['mevalar'] });
    expect(() => imp.addJson({ foo: 1 })).toThrow(TypeError);
    expect(() => imp.addJson([42])).toThrow(TypeError);
  });

  it('--life: faqat jon so‘zi bo‘la oladigan so‘zlar', () => {
    const imp = new LexiconImporter({ lifeOnly: true });
    imp.addText("olma kitob o'qituvchi kitooob ababab klaviaturachi");
    expect(imp.toFile().entries.map((e) => e.word)).toEqual(['kitob', "o'qituvchi"]);
    expect(imp.stats.rejected.not_life_word).toBe(4);
  });

  it('mavjud lug‘at bilan birlashtirish: yosh guruhi kichigi, curated saqlanadi', () => {
    const imp = new LexiconImporter();
    imp.addExisting([{ word: 'kitob', ageGroup: 'kids', curated: true, tags: ['maktab'] }]);
    imp.addText('kitob daftar');
    const f = imp.toFile();
    expect(f.entries).toEqual([
      { word: 'daftar', ageGroup: 'pro', curated: false },
      { word: 'kitob', tags: ['maktab'], ageGroup: 'kids', curated: true },
    ]);
    expect(imp.stats).toMatchObject({ added: 1, duplicates: 1 });
  });

  it('natija Lexicon ga yuklanadi', () => {
    const imp = new LexiconImporter({ curated: true });
    imp.addText('kitob qalam daftar maktab quyosh');
    const lex = createLexicon(imp.toFile());
    expect(lex.size).toBe(5);
    expect(lex.isKidsApproved('quyosh')).toBe(true);
  });

  it('katta hajm: 160 000 token, deterministik tartib', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tt-big-'));
    const words = ['kitob', 'qalam', "o'rik", 'daftar', 'maktab'];
    const lines: string[] = [];
    for (let i = 0; i < 40_000; i++) lines.push(`${words[i % 5]} so'z${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + ((i / 26) % 26 | 0))} ahmoq x1`);
    await writeFile(join(dir, 'big.txt'), '﻿' + lines.join('\n'));
    const imp = new LexiconImporter();
    const t0 = Date.now();
    await importFileInto(imp, join(dir, 'big.txt'));
    expect(Date.now() - t0).toBeLessThan(15_000);
    expect(imp.stats.tokens).toBe(160_000);
    const f = imp.toFile();
    expect(f.entries.map((e) => e.word)).toEqual([...f.entries.map((e) => e.word)].sort());
    expect(f.entries.some((e) => e.word === 'ahmoq')).toBe(false);
  });
});

describe('CLI', () => {
  it('parseArgs', () => {
    expect(parseArgs(['a.txt', 'b.txt', 'out.json', '--curated', '--age', 'teen', '--tags', 'x,y', '--life', '--min', '3'])).toMatchObject({
      inputs: ['a.txt', 'b.txt'], output: 'out.json', curated: true, ageGroup: 'teen', tags: ['x', 'y'], lifeOnly: true, min: 3,
    });
    expect(parseArgs(['--help'])).toEqual({ help: true });
    expect(() => parseArgs(['a.txt'])).toThrow();
    expect(() => parseArgs(['a.txt', 'out.txt'])).toThrow(/json/);
    expect(() => parseArgs(['a.txt', 'o.json', '--age', 'adult'])).toThrow(/kids/);
    expect(() => parseArgs(['a.txt', 'o.json', '--bogus'])).toThrow(/Noma’lum/);
  });

  it('runImport: txt + json + moderatsiya fayli + merge', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tt-cli-'));
    await writeFile(join(dir, 'kirish.txt'), "# izoh satri\nKitob, oʻrik va qalam.\nyaramas bola\n");
    await writeFile(join(dir, 'qosh.json'), JSON.stringify(['anor', { word: 'Gilos', tags: ['mevalar'] }]));
    await writeFile(join(dir, 'mod.json'), JSON.stringify({ format: 'teztype-blocklist', version: 1, source: { name: 'mod' }, entries: [{ term: 'yaramas', category: 'insult', severity: 1 }] }));
    const logs: string[] = [];
    const out = join(dir, 'chiqish.json');
    const code = await runImport([join(dir, 'kirish.txt'), join(dir, 'qosh.json'), out, '--curated', '--blocklist', join(dir, 'mod.json')], (s) => logs.push(s));
    expect(code).toBe(0);
    const f = JSON.parse(await readFile(out, 'utf8'));
    expect(f.format).toBe('teztype-lexicon');
    expect(f.entries.map((e: { word: string }) => e.word)).toEqual(['anor', 'bola', 'gilos', 'kitob', "o'rik", 'qalam', 'va']);
    expect(f.entries.every((e: { curated: boolean; ageGroup: string }) => e.curated && e.ageGroup === 'kids')).toBe(true);
    expect(logs.join('\n')).toMatch(/blocked: 1/);

    // merge
    await writeFile(join(dir, 'yangi.txt'), 'tarvuz kitob');
    const out2 = join(dir, 'chiqish2.json');
    expect(await runImport([join(dir, 'yangi.txt'), out2, '--merge', out, '--quiet'], () => {})).toBe(0);
    const f2 = JSON.parse(await readFile(out2, 'utf8'));
    expect(f2.count).toBe(8);
    expect(f2.entries.find((e: { word: string }) => e.word === 'kitob')).toMatchObject({ curated: true, ageGroup: 'kids' });
    expect(f2.entries.find((e: { word: string }) => e.word === 'tarvuz')).toMatchObject({ curated: false, ageGroup: 'pro' });

    // xatolar
    expect(await runImport(['yo‘q.txt'], () => {})).toBe(1);
    expect(await runImport([join(dir, 'yoq.txt'), join(dir, 'x.json')], () => {})).toBe(2);
    await writeFile(join(dir, 'bad.json'), JSON.stringify({ format: 'x' }));
    expect(await runImport([join(dir, 'yangi.txt'), join(dir, 'x.json'), '--blocklist', join(dir, 'bad.json')], () => {})).toBe(2);
  });

  it('npm run import -- kirish.txt chiqish.json --curated (haqiqiy jarayon)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tt-npm-'));
    await writeFile(join(dir, 'kirish.txt'), 'kitob\nqalam\nahmoq\n');
    const out = join(dir, 'chiqish.json');
    const { stdout } = await promisify(execFile)('npm', ['run', '--silent', 'import', '--', join(dir, 'kirish.txt'), out, '--curated'], { cwd: root });
    expect(stdout).toMatch(/2 ta so‘z/);
    const f = JSON.parse(await readFile(out, 'utf8'));
    expect(f.entries).toEqual([
      { word: 'kitob', ageGroup: 'kids', curated: true },
      { word: 'qalam', ageGroup: 'kids', curated: true },
    ]);
  });
});
