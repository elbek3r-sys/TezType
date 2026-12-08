#!/usr/bin/env node
/**
 * Import CLI:
 *   npm run import -- kirish.txt chiqish.json [--curated] [--age kids|teen|pro]
 *     [--tags a,b] [--life] [--min 2] [--max 24] [--blocklist moderatsiya.json]
 *     [--merge mavjud.json] [--no-default-blocklist] [--quiet]
 *
 * Bir nechta kirish fayli berish mumkin: oxirgi pozitsion argument — chiqish.
 */

import { realpathSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGE_GROUPS, type AgeGroup } from '../config.js';
import { createModerator, type BlocklistFile } from '../blocklist.js';
import { PLACEHOLDER_BLOCKLIST } from '../data/blocklist.js';
import { LexiconImporter } from '../importer.js';
import { importFileInto, loadBlocklistFile, readLexiconFile, writeLexiconFile } from '../node.js';

const HELP = `Foydalanish: npm run import -- <kirish.txt|kirish.json>... <chiqish.json> [parametrlar]

Parametrlar:
  --curated               To‘plam qo‘lda tekshirilgan (bolalar to‘plamiga kirishi mumkin)
  --age kids|teen|pro     Yosh guruhi (standart: --curated bilan kids, aks holda pro)
  --tags a,b              Har bir so‘zga teg qo‘shish
  --life                  Faqat jon so‘zi bo‘la oladigan so‘zlar (5–10 tugma va boshq.)
  --min N / --max N       Tugmalar bo‘yicha uzunlik chegarasi (standart 2 / 24)
  --blocklist fayl.json   Moderatsiya qilingan qora ro‘yxat (bir necha marta berish mumkin)
  --no-default-blocklist  Ichki namunaviy qora ro‘yxatni ishlatmaslik
  --merge mavjud.json     Mavjud lug‘at bilan birlashtirish
  --quiet                 Faqat xatolarni chiqarish
  -h, --help              Yordam`;

export interface CliArgs {
  inputs: string[];
  output: string;
  curated: boolean;
  ageGroup?: AgeGroup;
  tags: string[];
  lifeOnly: boolean;
  min?: number;
  max?: number;
  blocklists: string[];
  defaultBlocklist: boolean;
  merge?: string;
  quiet: boolean;
}

export function parseArgs(argv: readonly string[]): CliArgs | { help: true } {
  const pos: string[] = [];
  const a: Omit<CliArgs, 'inputs' | 'output'> = { curated: false, tags: [], lifeOnly: false, blocklists: [], defaultBlocklist: true, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const val = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${arg} uchun qiymat berilmagan.`);
      return v;
    };
    const num = () => {
      const n = Number(val());
      if (!Number.isInteger(n) || n < 1) throw new Error(`${arg}: musbat butun son kutilgan.`);
      return n;
    };
    switch (arg) {
      case '-h':
      case '--help':
        return { help: true };
      case '--curated': a.curated = true; break;
      case '--age': {
        const g = val();
        if (!(AGE_GROUPS as readonly string[]).includes(g)) throw new Error(`--age: kids | teen | pro (berildi: ${g}).`);
        a.ageGroup = g as AgeGroup;
        break;
      }
      case '--tags': a.tags.push(...val().split(',').map((t) => t.trim()).filter(Boolean)); break;
      case '--life': a.lifeOnly = true; break;
      case '--min': a.min = num(); break;
      case '--max': a.max = num(); break;
      case '--blocklist': a.blocklists.push(val()); break;
      case '--no-default-blocklist': a.defaultBlocklist = false; break;
      case '--merge': a.merge = val(); break;
      case '--quiet': a.quiet = true; break;
      default:
        if (arg.startsWith('-')) throw new Error(`Noma’lum parametr: ${arg}`);
        pos.push(arg);
    }
  }
  if (pos.length < 2) throw new Error('Kamida bitta kirish va bitta chiqish fayli kerak.');
  if (!pos[pos.length - 1]!.toLowerCase().endsWith('.json')) throw new Error('Chiqish fayli .json bo‘lishi kerak.');
  return { ...a, inputs: pos.slice(0, -1), output: pos[pos.length - 1]! };
}

export async function runImport(argv: readonly string[], log: (s: string) => void = console.log): Promise<number> {
  let args: CliArgs | { help: true };
  try {
    args = parseArgs(argv);
  } catch (e) {
    log(`Xato: ${(e as Error).message}\n\n${HELP}`);
    return 1;
  }
  if ('help' in args) {
    log(HELP);
    return 0;
  }
  try {
    const files: BlocklistFile[] = args.defaultBlocklist ? [PLACEHOLDER_BLOCKLIST] : [];
    for (const p of args.blocklists) files.push(await loadBlocklistFile(p));
    const importer = new LexiconImporter({
      curated: args.curated,
      ...(args.ageGroup ? { ageGroup: args.ageGroup } : {}),
      tags: args.tags,
      lifeOnly: args.lifeOnly,
      ...(args.min !== undefined ? { minKeystrokes: args.min } : {}),
      ...(args.max !== undefined ? { maxKeystrokes: args.max } : {}),
      moderator: createModerator(files),
    });
    if (args.merge) importer.addExisting((await readLexiconFile(args.merge)).entries);
    for (const p of args.inputs) await importFileInto(importer, p);
    const file = importer.toFile(args.inputs.map((p) => basename(p)).join(', '));
    await writeLexiconFile(args.output, file);
    if (!args.quiet) {
      const s = importer.stats;
      const rej = Object.entries(s.rejected).filter(([, n]) => n > 0).map(([k, n]) => `${k}: ${n}`).join(', ') || 'yo‘q';
      log(`✓ ${args.output}: ${file.count} ta so‘z (yangi: ${s.added}, takror: ${s.duplicates}, tokenlar: ${s.tokens})`);
      log(`  Rad etilgan — ${rej}`);
      log(`  Yosh guruhi: ${args.ageGroup ?? (args.curated ? 'kids' : 'pro')}, curated: ${args.curated}`);
      for (const [k, list] of Object.entries(s.samples)) if (k !== 'blocked' && list?.length) log(`  ${k} namunalar: ${list.join(', ')}`);
      if (s.orthography.words > 0) {
        const by = Object.entries(s.orthography.byCode).map(([k, n]) => `${k}: ${n}`).join(', ');
        log(`  ⚠ Imlo (manba glifi) — ${s.orthography.words} so‘z (${by}); namunalar: ${s.orthography.samples.join(', ')}`);
      }
    }
    return 0;
  } catch (e) {
    log(`Xato: ${(e as Error).message}`);
    return 2;
  }
}

const isMain = (() => {
  try {
    // npm bin symlink orqali ishga tushirilganda ham to‘g‘ri aniqlash uchun realpath.
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  runImport(process.argv.slice(2)).then((code) => process.exit(code));
}
