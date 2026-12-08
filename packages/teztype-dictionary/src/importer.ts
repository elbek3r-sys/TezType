/**
 * Katta hajmdagi so‘zlarni import qilish (platformadan mustaqil qism).
 *
 * Fayl o‘qish/yozish `cli/import.ts` da (Node). Bu yerda faqat sof mantiq:
 * tokenlash → normalizatsiya → tozalash → filtr (belgilar, tutuq, uzunlik,
 * qora ro‘yxat) → takrorlarni olib tashlash → tartiblangan `LexiconFile`.
 * Satrma-satr oqim bilan ishlaydi: xotirada faqat noyob so‘zlar saqlanadi.
 */

import { DEFAULT_DICTIONARY_CONFIG, type AgeGroup, type Difficulty, type DictionaryConfig } from './config.js';
import { createModerator, type Moderator } from './blocklist.js';
import { checkLexiconWord, isLifeWordShape, sanitizeWordInput, type LexiconFile, type RejectReason, type WordInput } from './lexicon.js';
import { canonicalizeApostrophes, normalizeText } from './normalize.js';
import { PLACEHOLDER_BLOCKLIST } from './data/blocklist.js';
import { orthographyIssues, type OrthographyIssueCode } from './orthography.js';

export interface ImportOptions {
  /** Inson tomonidan tekshirilgan to‘plam (bolalar to‘plamiga kirishi uchun shart). */
  curated?: boolean;
  /** Standart: `--curated` bo‘lsa `kids`, aks holda `pro`. */
  ageGroup?: AgeGroup;
  tags?: readonly string[];
  /** Faqat jon so‘zi bo‘la oladigan so‘zlar (5–10, takror, xil harflar). */
  lifeOnly?: boolean;
  /** Tugmalar bo‘yicha uzunlik chegarasi (standart: config.lexicon). */
  minKeystrokes?: number;
  maxKeystrokes?: number;
  moderator?: Moderator;
  config?: DictionaryConfig;
  /** Har bir rad etish sababidan nechta namuna saqlansin. */
  sampleLimit?: number;
}

export type ImportRejectReason = RejectReason | 'not_life_word';

export interface ImportStats {
  /** O‘qilgan tokenlar. */
  tokens: number;
  /** Lug‘atga yangi kirgan noyob so‘zlar. */
  added: number;
  /** Takroriy (allaqachon bor) so‘zlar. */
  duplicates: number;
  rejected: Record<ImportRejectReason, number>;
  /** Har bir sabab bo‘yicha birinchi namunalar. */
  samples: Partial<Record<ImportRejectReason, string[]>>;
  /**
   * Manba matnidagi imlo ogohlantirishlari (`orthographyIssues`): so‘z qabul qilinadi
   * (kanonik shaklga keltiriladi), lekin manba sifati moderator ko‘rigiga chiqariladi.
   */
  orthography: { words: number; byCode: Partial<Record<OrthographyIssueCode, number>>; samples: string[] };
}

/**
 * Matndagi so‘z tokenlari: harf, raqam va apostrof variantlari ketma-ketligi.
 * Bo‘shliq, tire va tinish belgilari — ajratuvchi. Raqamli tokenlar (ahm0q,
 * 2026) keyin `invalid_char` sifatida rad etiladi.
 */
export function tokenize(text: string, config: DictionaryConfig = DEFAULT_DICTIONARY_CONFIG): string[] {
  const ap = config.normalization.canonicalApostrophe;
  const s = canonicalizeApostrophes(text, config.normalization);
  const re = new RegExp(`[\\p{L}\\p{M}\\p{N}${escapeRe(ap)}]+`, 'gu');
  return s.match(re) ?? [];
}

/** Manba matnidan xom tokenlar (apostrof variantlari o‘zgartirilmagan holda). */
function rawTokens(text: string): string[] {
  return text.match(/[\p{L}\p{M}\p{N}'‘’ʻʼ`´]+/gu) ?? [];
}

/**
 * Tokenni tozalaydi: boshidagi apostroflar (qo‘shtirnoq) olib tashlanadi;
 * oxiridagi apostrof faqat o/g dan keyin qoladi (togʻ, bogʻ), aks holda olib tashlanadi.
 */
export function cleanToken(token: string, config: DictionaryConfig = DEFAULT_DICTIONARY_CONFIG): string {
  const ap = config.normalization.canonicalApostrophe;
  const chars = [...normalizeText(token, config.normalization)];
  while (chars[0] === ap) chars.shift();
  while (chars.length > 0 && chars[chars.length - 1] === ap) {
    const prev = chars[chars.length - 2];
    if ((prev === 'o' || prev === 'g') && chars[chars.length - 3] !== ap) break;
    chars.pop();
  }
  return chars.join('');
}

export class LexiconImporter {
  private readonly config: DictionaryConfig;
  private readonly moderator: Moderator;
  private readonly opts: ImportOptions;
  private readonly words = new Map<string, WordInput>();
  readonly stats: ImportStats;

  constructor(opts: ImportOptions = {}) {
    this.opts = opts;
    this.config = opts.config ?? DEFAULT_DICTIONARY_CONFIG;
    this.moderator = opts.moderator ?? createModerator(PLACEHOLDER_BLOCKLIST, this.config.normalization);
    this.stats = {
      tokens: 0,
      added: 0,
      duplicates: 0,
      rejected: { empty: 0, invalid_char: 0, bad_apostrophe: 0, too_short: 0, too_long: 0, blocked: 0, not_life_word: 0 },
      samples: {},
      orthography: { words: 0, byCode: {}, samples: [] },
    };
  }

  /** Erkin matn (bir yoki bir nechta satr): har bir token so‘z sifatida qo‘shiladi. */
  addText(text: string): void {
    for (const raw of rawTokens(text)) {
      this.noteOrthography(raw);
      for (const t of tokenize(raw, this.config)) this.addWord({ word: t }, true);
    }
  }

  /** Manba matnidagi (kanonik shaklgacha) imlo muammolarini hisoblaydi. */
  private noteOrthography(raw: string): void {
    const issues = orthographyIssues(raw.replace(/^['‘’ʻʼ`´«“"]+/u, '')).filter((i) => i.code !== 'ascii_substitute' && i.code !== 'edge_apostrophe');
    if (issues.length === 0) return;
    const o = this.stats.orthography;
    o.words++;
    for (const i of issues) o.byCode[i.code] = (o.byCode[i.code] ?? 0) + 1;
    if (o.samples.length < (this.opts.sampleLimit ?? 5)) o.samples.push(raw);
  }

  /** Mavjud lug‘at yozuvlari (masalan, `--merge`): filtrdan o‘tadi, lekin statistikaga yangi deb yozilmaydi. */
  addExisting(entries: Iterable<WordInput>): void {
    for (const e of entries) this.addWord(e, false, true);
  }

  /** JSON ma’lumot: satrlar massivi, `WordInput` massivi, `{ words: [...] }` yoki `LexiconFile`. */
  addJson(data: unknown): void {
    for (const rec of jsonRecords(data)) {
      if (typeof rec === 'string') {
        // Bitta yozuvda bir nechta so‘z bo‘lishi mumkin ("katta uy") — har biri alohida.
        for (const raw of rawTokens(rec)) {
          this.noteOrthography(raw);
          for (const t of tokenize(raw, this.config)) this.addWord({ word: t }, true);
        }
      } else {
        this.addWord(rec, true);
      }
    }
  }

  /** Bitta so‘z. `tokenized` — tozalash (qo‘shtirnoq apostroflari) kerakmi. */
  addWord(input: WordInput, tokenized = false, existing = false): void {
    if (!existing) {
      this.stats.tokens++;
      if (!tokenized) this.noteOrthography(input.word);
    }
    const word = tokenized ? cleanToken(input.word, this.config) : normalizeText(input.word, this.config.normalization);
    const reason = this.rejectReason(word);
    if (reason) {
      this.stats.rejected[reason]++;
      const list = (this.stats.samples[reason] ??= []);
      if (list.length < (this.opts.sampleLimit ?? 5)) list.push(input.word);
      return;
    }
    const prev = this.words.get(word);
    const next = this.withDefaults({ ...input, word }, existing);
    if (prev) {
      if (!existing) this.stats.duplicates++;
      this.words.set(word, mergeWordInputs(prev, next));
    } else {
      if (!existing) this.stats.added++;
      this.words.set(word, next);
    }
  }

  get size(): number {
    return this.words.size;
  }

  /** Natija: so‘z bo‘yicha tartiblangan lug‘at fayli (deterministik, vaqt belgisisiz). */
  toFile(source?: string): LexiconFile {
    const entries = [...this.words.values()].sort((a, b) => (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
    return { format: 'teztype-lexicon', version: 1, ...(source ? { source } : {}), count: entries.length, entries };
  }

  private rejectReason(word: string): ImportRejectReason | null {
    const base = checkLexiconWord(word, this.config);
    if (base === 'invalid_char' || base === 'empty' || base === 'bad_apostrophe') return base;
    const ks = [...word].length;
    const min = this.opts.minKeystrokes ?? this.config.lexicon.minKeystrokes;
    const max = this.opts.maxKeystrokes ?? this.config.lexicon.maxKeystrokes;
    if (ks < min) return 'too_short';
    if (ks > max) return 'too_long';
    if (this.moderator.isBlocked(word, 'pro')) return 'blocked';
    if (this.opts.lifeOnly && !isLifeWordShape(word, this.config)) return 'not_life_word';
    return null;
  }

  private withDefaults(input: WordInput, existing: boolean): WordInput {
    if (existing) return { ...input, tags: [...(input.tags ?? [])].sort() };
    const curated = input.curated ?? this.opts.curated ?? false;
    const ageGroup = input.ageGroup ?? this.opts.ageGroup ?? (curated ? 'kids' : 'pro');
    const tags = [...new Set([...(input.tags ?? []), ...(this.opts.tags ?? [])])].sort();
    return {
      word: input.word,
      ...(tags.length ? { tags } : {}),
      ageGroup,
      curated,
      ...(input.difficulty ? { difficulty: input.difficulty } : {}),
    };
  }
}

/** Ikki yozuvni birlashtirish: teglar birlashadi, eng kichik yosh guruhi, curated — biri rost bo‘lsa. */
export function mergeWordInputs(a: WordInput, b: WordInput): WordInput {
  const rank = (g?: AgeGroup) => (g === 'kids' ? 0 : g === 'teen' ? 1 : 2);
  const tags = [...new Set([...(a.tags ?? []), ...(b.tags ?? [])])].sort();
  const difficulty: Difficulty | undefined = a.difficulty ?? b.difficulty;
  return {
    word: a.word,
    ...(tags.length ? { tags } : {}),
    ageGroup: rank(b.ageGroup) < rank(a.ageGroup) ? b.ageGroup! : (a.ageGroup ?? 'pro'),
    curated: Boolean(a.curated || b.curated),
    ...(difficulty ? { difficulty } : {}),
  };
}

function* jsonRecords(data: unknown): Generator<string | WordInput> {
  const list: unknown = Array.isArray(data)
    ? data
    : typeof data === 'object' && data !== null
      ? ((data as { entries?: unknown; words?: unknown }).entries ?? (data as { words?: unknown }).words)
      : undefined;
  if (!Array.isArray(list)) throw new TypeError('JSON: massiv, { words: [...] } yoki { entries: [...] } kutilgan.');
  for (const item of list) {
    if (typeof item === 'string') yield item;
    else if (typeof item === 'object' && item !== null && typeof (item as WordInput).word === 'string') yield sanitizeWordInput(item as WordInput);
    else throw new TypeError(`JSON: noma’lum yozuv: ${JSON.stringify(item)?.slice(0, 80)}`);
  }
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
}
