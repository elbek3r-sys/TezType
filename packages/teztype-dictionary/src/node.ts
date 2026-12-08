/**
 * Node.js yordamchilari (fayl tizimi). Brauzer to‘plamiga kirmaydi:
 * `@teztype/dictionary/node` orqali import qilinadi.
 */

import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { createInterface } from 'node:readline';
import { validateBlocklistFile, type BlocklistFile } from './blocklist.js';
import { createLexicon, isLexiconFile, type Lexicon, type LexiconFile, type LexiconOptions } from './lexicon.js';
import { LexiconImporter } from './importer.js';

/** Qora ro‘yxat JSON faylini o‘qiydi va tekshiradi (xato bo‘lsa — Error). */
export async function loadBlocklistFile(path: string): Promise<BlocklistFile> {
  const data: unknown = JSON.parse(await readFile(path, 'utf8'));
  const v = validateBlocklistFile(data);
  if (!v.ok) throw new Error(`${path}: ${v.errors.join(' ')}`);
  return v.file!;
}

/** Lug‘at JSON faylidan `Lexicon` yaratadi. */
export async function loadLexiconFile(path: string, opts: LexiconOptions = {}): Promise<Lexicon> {
  return createLexicon(await readLexiconFile(path), opts);
}

export async function readLexiconFile(path: string): Promise<LexiconFile> {
  const data: unknown = JSON.parse(await readFile(path, 'utf8'));
  if (!isLexiconFile(data)) throw new Error(`${path}: "teztype-lexicon" formatidagi fayl kutilgan.`);
  return data;
}

/**
 * Faylni importerga qo‘shadi: .txt — satrma-satr oqim (katta fayllar uchun),
 * .json — to‘liq o‘qiladi (massiv / { words } / { entries }).
 */
export async function importFileInto(importer: LexiconImporter, path: string): Promise<void> {
  const ext = extname(path).toLowerCase();
  if (ext === '.json') {
    importer.addJson(JSON.parse(await readFile(path, 'utf8')));
    return;
  }
  const rl = createInterface({ input: createReadStream(path, { encoding: 'utf8' }), crlfDelay: Infinity });
  let first = true;
  for await (let line of rl) {
    if (first) {
      line = line.replace(/^﻿/, ''); // BOM
      first = false;
    }
    if (line.trimStart().startsWith('#')) continue; // izoh satrlari
    importer.addText(line);
  }
}

export async function writeLexiconFile(path: string, file: LexiconFile): Promise<void> {
  // Har bir yozuv alohida satrda: katta fayl ham git diff da o‘qiladigan bo‘ladi.
  const head = JSON.stringify({ ...file, entries: undefined }).slice(0, -1);
  const body = file.entries.map((e) => '    ' + JSON.stringify(e)).join(',\n');
  await writeFile(path, `${head},"entries":[\n${body}\n]}\n`, 'utf8');
}
