/**
 * Lug‘at bazasi: so‘z yozuvlari, indekslar va tezkor so‘rovlar.
 *
 * `Lexicon` @teztype/core dagi `Dictionary` interfeysini (has / isBanned /
 * isKidsApproved) tuzilmaviy jihatdan amalga oshiradi, shuning uchun uni
 * to‘g‘ridan-to‘g‘ri `createBattle({ dictionary })` ga berish mumkin.
 */

import { AGE_GROUPS, DIFFICULTIES, isAgeSuitable, ageRank, DEFAULT_DICTIONARY_CONFIG, type AgeGroup, type Difficulty, type DictionaryConfig, type LengthUnit } from './config.js';
import { createModerator, type Moderator } from './blocklist.js';
import { computeDifficulty } from './difficulty.js';
import { measureText, normalizeText, wordLength, type DigraphKind } from './normalize.js';
import { PLACEHOLDER_BLOCKLIST } from './data/blocklist.js';
import { SEED_GROUPS } from './data/seed-lexicon.js';

/** Lug‘atdagi bitta so‘z (hisoblangan maydonlar bilan). */
export interface WordEntry {
  /** Kanonik shakl (NFC, kichik harf, apostrof = '). */
  word: string;
  /** Ekran ko‘rinishi (oʻ, gʻ, ʼ). */
  displayWord: string;
  /** O‘zbek harflari soni (oʻ, gʻ, sh, ch, ng = 1). */
  letters: number;
  /** Tugmalar soni (oʻ, gʻ, sh, ch, ng = 2). */
  keystrokes: number;
  difficulty: Difficulty;
  difficultyScore: number;
  /** So‘z mos keladigan eng kichik yosh guruhi. */
  ageGroup: AgeGroup;
  /** Inson tomonidan tanlangan (bolalar to‘plami uchun shart). */
  curated: boolean;
  /** Mavzu teglari (tartiblangan). */
  tags: string[];
  /** Qaysi birikmalar bor (mashq generatori uchun). */
  digraphs: DigraphKind[];
  /** Alohida tutuq belgisi bormi (maʼno). */
  hasTutuq: boolean;
  /** Uzunligi va belgilari jon so‘zi qoidalariga mosmi (lug‘at/filtrsiz, faqat so‘zning o‘zi). */
  lifeWordEligible: boolean;
}

/** Lug‘atga kiritiladigan xom yozuv (import yoki seed). */
export interface WordInput {
  word: string;
  tags?: string[];
  ageGroup?: AgeGroup;
  curated?: boolean;
  /** Qo‘lda belgilangan qiyinlik (avtomatik hisobni almashtiradi). */
  difficulty?: Difficulty;
}

/** Lug‘at fayli formati (import CLI chiqishi). */
export interface LexiconFile {
  format: 'teztype-lexicon';
  version: 1;
  source?: string;
  count?: number;
  entries: WordInput[];
}

export type RejectReason = 'empty' | 'invalid_char' | 'bad_apostrophe' | 'too_short' | 'too_long' | 'blocked';

export interface RejectedWord {
  input: string;
  word: string;
  reason: RejectReason;
}

export interface LexiconQuery {
  /** Shu yosh guruhi uchun mos so‘zlar (kids → faqat bolalar to‘plami). */
  ageGroup?: AgeGroup;
  difficulty?: Difficulty | readonly Difficulty[];
  /** Kamida bitta teg mos kelsin. */
  tags?: readonly string[];
  curated?: boolean;
  /** Uzunlik chegarasi (`unit` bo‘yicha, standart — tugmalar). */
  minLength?: number;
  maxLength?: number;
  unit?: LengthUnit;
  /** Faqat shu belgilardan iborat so‘zlar (masalan, mashq bosqichi tugmalari). */
  onlyChars?: string;
  /** Shu belgilarning kamida bittasi bo‘lsin. */
  someChars?: string;
  /** Shu birikmalardan kamida bittasi bo‘lsin. */
  digraphs?: readonly DigraphKind[];
  hasTutuq?: boolean;
  lifeWordEligible?: boolean;
  limit?: number;
}

export interface LexiconOptions {
  config?: DictionaryConfig;
  /** Standart: namunaviy qora ro‘yxat. */
  moderator?: Moderator;
}

export class Lexicon {
  readonly config: DictionaryConfig;
  readonly moderator: Moderator;
  /** Qurilish paytida rad etilgan so‘zlar (sabab bilan). */
  readonly rejected: readonly RejectedWord[];

  private readonly byWord: Map<string, WordEntry>;
  private readonly sorted: WordEntry[];
  private readonly byTag = new Map<string, WordEntry[]>();
  private readonly kids: WordEntry[];

  constructor(inputs: Iterable<WordInput>, opts: LexiconOptions = {}) {
    this.config = opts.config ?? DEFAULT_DICTIONARY_CONFIG;
    this.moderator = opts.moderator ?? createModerator(PLACEHOLDER_BLOCKLIST, this.config.normalization);
    const rejected: RejectedWord[] = [];
    const merged = new Map<string, { input: WordInput; tags: Set<string> }>();

    for (const input of inputs) {
      const word = normalizeText(input.word, this.config.normalization);
      const reason = checkLexiconWord(word, this.config);
      if (reason) {
        rejected.push({ input: input.word, word, reason });
        continue;
      }
      if (this.moderator.isBlocked(word, 'pro')) {
        rejected.push({ input: input.word, word, reason: 'blocked' });
        continue;
      }
      const prev = merged.get(word);
      if (!prev) {
        merged.set(word, { input: { ...input, word }, tags: new Set(input.tags ?? []) });
      } else {
        for (const t of input.tags ?? []) prev.tags.add(t);
        prev.input = mergeInputs(prev.input, input);
      }
    }

    this.byWord = new Map();
    for (const [word, { input, tags }] of merged) {
      this.byWord.set(word, buildEntry({ ...input, word, tags: [...tags] }, this.config));
    }
    this.sorted = [...this.byWord.values()].sort((a, b) => (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
    for (const e of this.sorted) {
      for (const t of e.tags) pushTo(this.byTag, t, e);
    }
    this.kids = this.sorted.filter((e) => this.isKidsEntry(e));
    this.rejected = Object.freeze(rejected);
  }

  get size(): number {
    return this.sorted.length;
  }

  // ---- @teztype/core `Dictionary` interfeysi -------------------------------

  /** So‘z lug‘atda bormi (istalgan apostrof varianti/katta harf bilan). */
  has(word: string): boolean {
    return this.byWord.has(this.normalize(word));
  }

  /** So‘z taqiqlanganmi (obfuskatsiyaga chidamli). Yosh guruhi berilmasa — `pro`. */
  isBanned(word: string, ageGroup: AgeGroup = 'pro'): boolean {
    return this.moderator.isBlocked(word, ageGroup);
  }

  /** Bolalar to‘plamidami: curated, ageGroup = kids va bolalar filtri o‘tkazadi. */
  isKidsApproved(word: string): boolean {
    const e = this.get(word);
    return e !== undefined && this.isKidsEntry(e);
  }

  // ---- qo‘shimcha ----------------------------------------------------------

  get(word: string): WordEntry | undefined {
    return this.byWord.get(this.normalize(word));
  }

  /** So‘z shu yosh guruhi uchun ruxsat etilganmi (kids → faqat bolalar to‘plami). */
  isAllowedFor(word: string, ageGroup: AgeGroup): boolean {
    const e = this.get(word);
    return e !== undefined && this.entryAllowedFor(e, ageGroup);
  }

  /** Barcha yozuvlar (so‘z bo‘yicha tartiblangan). */
  entries(): readonly WordEntry[] {
    return this.sorted;
  }

  /** Bolalar to‘plami (tartiblangan). Bolalar rejimida jon so‘zlari faqat shundan tanlanadi. */
  kidsWords(): readonly WordEntry[] {
    return this.kids;
  }

  /** Barcha teglar va ulardagi so‘zlar soni. */
  tags(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [t, list] of [...this.byTag].sort(([a], [b]) => (a < b ? -1 : 1))) out[t] = list.length;
    return out;
  }

  /** Prefiks bo‘yicha qidiruv (avto-to‘ldirish uchun), ikkilik qidiruv bilan. */
  byPrefix(prefix: string, limit = 20, ageGroup?: AgeGroup): WordEntry[] {
    const p = this.normalize(prefix);
    let lo = 0;
    let hi = this.sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.sorted[mid]!.word < p) lo = mid + 1;
      else hi = mid;
    }
    const out: WordEntry[] = [];
    for (let i = lo; i < this.sorted.length && out.length < limit; i++) {
      const e = this.sorted[i]!;
      if (!e.word.startsWith(p)) break;
      if (ageGroup === undefined || this.entryAllowedFor(e, ageGroup)) out.push(e);
    }
    return out;
  }

  /** Filtr bo‘yicha so‘zlar (deterministik tartibda). */
  query(q: LexiconQuery = {}): WordEntry[] {
    const unit = q.unit ?? 'keystrokes';
    let base: readonly WordEntry[] = q.ageGroup === 'kids' ? this.kids : this.sorted;
    if (q.tags && q.tags.length === 1) base = this.byTag.get(q.tags[0]!) ?? [];
    const diffs = q.difficulty === undefined ? undefined : new Set(typeof q.difficulty === 'string' ? [q.difficulty] : q.difficulty);
    const tagSet = q.tags ? new Set(q.tags) : undefined;
    const only = q.onlyChars !== undefined ? new Set([...this.normalize(q.onlyChars)]) : undefined;
    const some = q.someChars !== undefined ? new Set([...this.normalize(q.someChars)]) : undefined;
    const out: WordEntry[] = [];
    for (const e of base) {
      if (q.ageGroup && !this.entryAllowedFor(e, q.ageGroup)) continue;
      if (diffs && !diffs.has(e.difficulty)) continue;
      if (tagSet && !e.tags.some((t) => tagSet.has(t))) continue;
      if (q.curated !== undefined && e.curated !== q.curated) continue;
      const len = unit === 'letters' ? e.letters : e.keystrokes;
      if (q.minLength !== undefined && len < q.minLength) continue;
      if (q.maxLength !== undefined && len > q.maxLength) continue;
      if (only && [...e.word].some((c) => !only.has(c))) continue;
      if (some && ![...e.word].some((c) => some.has(c))) continue;
      if (q.digraphs && !q.digraphs.some((d) => e.digraphs.includes(d))) continue;
      if (q.hasTutuq !== undefined && e.hasTutuq !== q.hasTutuq) continue;
      if (q.lifeWordEligible !== undefined && e.lifeWordEligible !== q.lifeWordEligible) continue;
      out.push(e);
      if (q.limit !== undefined && out.length >= q.limit) break;
    }
    return out;
  }

  /** Shu yosh guruhi uchun jon so‘zi sifatida tanlash mumkin bo‘lgan so‘zlar (UI ro‘yxati uchun). */
  lifeWordChoices(ageGroup: AgeGroup, q: Omit<LexiconQuery, 'ageGroup' | 'lifeWordEligible'> = {}): WordEntry[] {
    return this.query({ ...q, ageGroup, lifeWordEligible: true });
  }

  /** Boshqa so‘zlar qo‘shilgan yangi lug‘at (o‘zi o‘zgarmaydi). */
  extend(inputs: Iterable<WordInput>): Lexicon {
    return new Lexicon([...this.toInputs(), ...inputs], { config: this.config, moderator: this.moderator });
  }

  /** Lug‘at fayli (JSON) ko‘rinishi. Hisoblanadigan maydonlar saqlanmaydi. */
  toJSON(source?: string): LexiconFile {
    const entries = this.toInputs();
    return { format: 'teztype-lexicon', version: 1, ...(source ? { source } : {}), count: entries.length, entries };
  }

  private toInputs(): WordInput[] {
    return this.sorted.map((e) => ({
      word: e.word,
      ...(e.tags.length ? { tags: [...e.tags] } : {}),
      ageGroup: e.ageGroup,
      curated: e.curated,
      ...(e.difficulty !== computeDifficulty(e.word, this.config).level ? { difficulty: e.difficulty } : {}),
    }));
  }

  private normalize(w: string): string {
    return normalizeText(w, this.config.normalization);
  }

  private isKidsEntry(e: WordEntry): boolean {
    return e.curated && e.ageGroup === 'kids' && !this.moderator.isBlocked(e.word, 'kids');
  }

  private entryAllowedFor(e: WordEntry, g: AgeGroup): boolean {
    if (g === 'kids') return this.isKidsEntry(e);
    return isAgeSuitable(e.ageGroup, g) && !this.moderator.isBlocked(e.word, g);
  }
}

/** Lug‘at yaratish (qisqa shakl). */
export function createLexicon(inputs: Iterable<WordInput> | LexiconFile, opts: LexiconOptions = {}): Lexicon {
  const list = isLexiconFile(inputs) ? inputs.entries.map((e) => sanitizeWordInput(e)) : inputs;
  return new Lexicon(list, opts);
}

export function isLexiconFile(x: unknown): x is LexiconFile {
  return typeof x === 'object' && x !== null && (x as LexiconFile).format === 'teztype-lexicon' && Array.isArray((x as LexiconFile).entries);
}

/** Tashqi (JSON) yozuvdagi noto‘g‘ri maydonlarni tashlab yuboradi. */
export function sanitizeWordInput(r: WordInput): WordInput {
  const out: WordInput = { word: String(r.word) };
  if (Array.isArray(r.tags)) out.tags = r.tags.filter((t) => typeof t === 'string' && t.trim() !== '').map((t) => t.trim());
  if (typeof r.ageGroup === 'string' && AGE_GROUPS.includes(r.ageGroup)) out.ageGroup = r.ageGroup;
  if (typeof r.curated === 'boolean') out.curated = r.curated;
  if (typeof r.difficulty === 'string' && DIFFICULTIES.includes(r.difficulty)) out.difficulty = r.difficulty;
  return out;
}

/** Seed guruhlarini `WordInput` ro‘yxatiga aylantiradi. */
export function seedInputs(): WordInput[] {
  return SEED_GROUPS.flatMap((g) =>
    g.words
      .split(/\s+/u)
      .filter(Boolean)
      .map((word) => ({ word, tags: [...g.tags], ageGroup: g.ageGroup, curated: g.curated })),
  );
}

let defaultLexicon: Lexicon | undefined;
/** Boshlang‘ich (seed) lug‘at — birinchi chaqiriqda quriladi va keshlanadi. */
export function getDefaultLexicon(): Lexicon {
  defaultLexicon ??= new Lexicon(seedInputs());
  return defaultLexicon;
}

/**
 * So‘z lug‘atga kirishi mumkinmi (belgi, tutuq, uzunlik). Jon so‘zidan
 * yumshoqroq: 2–24 tugma.
 */
export function checkLexiconWord(word: string, config: DictionaryConfig = DEFAULT_DICTIONARY_CONFIG): RejectReason | null {
  if (word.length === 0) return 'empty';
  const ap = config.normalization.canonicalApostrophe;
  const allowed = new Set([...config.lifeWords.allowedChars]);
  const chars = [...word];
  if (chars.some((c) => !allowed.has(c))) return 'invalid_char';
  if (chars[0] === ap || chars.some((c, i) => c === ap && chars[i + 1] === ap)) return 'bad_apostrophe';
  const ks = chars.length;
  if (ks < config.lexicon.minKeystrokes) return 'too_short';
  if (ks > config.lexicon.maxKeystrokes) return 'too_long';
  return null;
}

/** So‘zning o‘zi jon so‘zi qoidalariga mosmi (uzunlik, takror, xil harflar, belgilar). */
export function isLifeWordShape(word: string, config: DictionaryConfig = DEFAULT_DICTIONARY_CONFIG): boolean {
  const r = config.lifeWords;
  const ap = config.normalization.canonicalApostrophe;
  const chars = [...word];
  if (chars.length === 0) return false;
  const allowed = new Set([...r.allowedChars]);
  if (chars.some((c) => !allowed.has(c))) return false;
  if (chars[0] === ap || chars.some((c, i) => c === ap && chars[i + 1] === ap)) return false;
  const len = wordLength(word, r.lengthUnit, ap);
  if (len < r.minLength || len > r.maxLength) return false;
  let run = 1;
  for (let i = 1; i < chars.length; i++) {
    run = chars[i] === chars[i - 1] ? run + 1 : 1;
    if (run > r.maxSameCharRun) return false;
  }
  return new Set(chars.filter((c) => c !== ap)).size >= r.minDistinctLetters;
}

function buildEntry(input: WordInput & { tags: string[] }, config: DictionaryConfig): WordEntry {
  const m = measureText(input.word, config.normalization);
  const d = computeDifficulty(m.canonical, config);
  const digraphs = (Object.keys(m.digraphs) as DigraphKind[]).filter((k) => m.digraphs[k] > 0);
  return {
    word: m.canonical,
    displayWord: m.display,
    letters: m.letters,
    keystrokes: m.keystrokes,
    difficulty: input.difficulty ?? d.level,
    difficultyScore: d.score,
    ageGroup: input.ageGroup ?? 'pro',
    curated: input.curated ?? false,
    tags: [...input.tags].sort(),
    digraphs,
    hasTutuq: m.tutuq > 0,
    lifeWordEligible: isLifeWordShape(m.canonical, config),
  };
}

/** Takroriy yozuvlarni birlashtirish: eng kichik yosh guruhi, curated — biri rost bo‘lsa. */
function mergeInputs(a: WordInput, b: WordInput): WordInput {
  const ga = a.ageGroup ?? 'pro';
  const gb = b.ageGroup ?? 'pro';
  return {
    ...a,
    ageGroup: ageRank(gb) < ageRank(ga) ? gb : ga,
    curated: Boolean(a.curated || b.curated),
    ...(a.difficulty ?? b.difficulty ? { difficulty: (a.difficulty ?? b.difficulty)! } : {}),
  };
}

function pushTo<K, V>(m: Map<K, V[]>, k: K, v: V): void {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}
