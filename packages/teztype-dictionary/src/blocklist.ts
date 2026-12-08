/**
 * Taqiqlangan so‘zlar (qora ro‘yxat) va obfuskatsiyaga chidamli moderatsiya filtri.
 *
 * Qora ro‘yxat — alohida fayl (`BlocklistFile`), moderatsiya qilingan manbadan
 * to‘ldiriladi (JSON sxema: data/blocklist.schema.json). Kod ichida faqat
 * minimal namunaviy to‘plam bor (src/data/blocklist.ts).
 *
 * Tekshiruvdan oldin har ikki tomon «skelet»ga keltiriladi:
 *   NFKC → diakritikalarni olib tashlash → kichik harf → kirill harflari
 *   (transliteratsiya va ko‘rinishdosh variantlar) → leet (0→o, 1→i/l, 3→e,
 *   4→a, 5→s, 7→t, @→a, $→s …) → harf bo‘lmagan hamma narsa (tutuq,
 *   apostrof variantlari, nuqta, tire, bo‘shliq, raqam) olib tashlanadi →
 *   o‘zbekcha almashinuvchi harflar (x→h, q→k) → ketma-ket takror harflar
 *   bittaga qisqartiriladi.
 * Shu sababli «ahmoq», «AXMOQ», «a.h.m.0.q», «ahmoooq», «ахмоқ», «ah'moq»
 * bir xil skeletga tushadi.
 */

import { AGE_GROUPS, type AgeGroup } from './config.js';
import { DEFAULT_NORMALIZE_OPTIONS, normalizeText, type NormalizeOptions } from './normalize.js';

export type BlockMatch = 'exact' | 'stem' | 'substring';
export type BlockCategory = 'insult' | 'obscene' | 'hate' | 'political' | 'religious' | 'violence' | 'drugs' | 'other';
export const BLOCK_CATEGORIES: readonly BlockCategory[] = Object.freeze([
  'insult', 'obscene', 'hate', 'political', 'religious', 'violence', 'drugs', 'other',
]);

export interface BlocklistEntry {
  /** Taqiqlangan so‘z yoki o‘zak (istalgan apostrof varianti bilan). */
  term: string;
  /**
   * exact — faqat so‘zning o‘zi; stem (standart) — shu o‘zak bilan boshlangan
   * har qanday so‘z (o‘zbek qo‘shimchalari: ahmoqlar, ahmoqona); substring —
   * so‘z ichida istalgan joyda (faqat og‘ir, noyob o‘zaklar uchun).
   */
  match?: BlockMatch;
  category: BlockCategory;
  /** 1 — yengil, 2 — o‘rta, 3 — og‘ir. */
  severity: 1 | 2 | 3;
  /** Qaysi yosh guruhlarida taqiqlanadi (standart — hammasida). */
  appliesTo?: AgeGroup[];
  /** Moderator izohi (manba, sana, sabab). */
  note?: string;
}

export interface BlocklistFile {
  format: 'teztype-blocklist';
  version: 1;
  source: {
    /** Manba nomi (masalan, «TezType moderatsiya jamoasi 2027-01»). */
    name: string;
    moderatedBy?: string;
    updatedAt?: string;
    license?: string;
  };
  entries: BlocklistEntry[];
  /**
   * Istisnolar: skeleti taqiqlangan o‘zak bilan to‘qnashadigan, lekin to‘g‘ri
   * so‘zlar (Scunthorpe muammosi). Aniq kanonik so‘z sifatida solishtiriladi.
   */
  allow?: string[];
}

export interface BlockHit {
  term: string;
  category: BlockCategory;
  severity: 1 | 2 | 3;
  match: BlockMatch;
  /** Mos kelgan skelet varianti. */
  variant: string;
}

export interface ModerationResult {
  blocked: boolean;
  /** Kanonik shakl. */
  canonical: string;
  hits: BlockHit[];
}

export interface Moderator {
  /** So‘z/matnni tekshiradi. `ageGroup` berilmasa — `pro` (faqat hamma uchun taqiqlanganlar + pro). */
  check(input: string, ageGroup?: AgeGroup): ModerationResult;
  isBlocked(input: string, ageGroup?: AgeGroup): boolean;
  /**
   * Erkin matn (xona nomi, vazifa sarlavhasi): har bir bo‘shliq bilan ajratilgan
   * so‘z alohida va butun matn birga tekshiriladi. `check()` faqat butun matn
   * skeletining BOSHIDAN stem qidiradi — «biz ahmoqlar» uni chetlab o‘tardi.
   */
  checkText(input: string, ageGroup?: AgeGroup): ModerationResult;
  /**
   * Identifikator (taxallus): `_`, `-`, raqam/harf chegarasi va camelCase bo‘yicha
   * bo‘laklar + so‘z ichiga yashirilgan o‘zak (`superahmoq`). Ichki qidiruv faqat
   * skeleti kamida `MIN_EMBEDDED_SKELETON` harf bo‘lgan stem yozuvlar uchun
   * (qisqa o‘zaklar oddiy so‘zlarga tasodifan to‘g‘ri kelmasin).
   */
  checkIdentifier(input: string, ageGroup?: AgeGroup): ModerationResult;
  /** Qora ro‘yxatdagi yozuvlar soni. */
  readonly size: number;
  /** Ishlatilgan manbalar. */
  readonly sources: ReadonlyArray<BlocklistFile['source']>;
}

/** stem/substring yozuvlar skeleti kamida shuncha harf bo‘lishi kerak (ko‘p noto‘g‘ri blokning oldini olish). */
export const MIN_PATTERN_SKELETON = 3;

/** Identifikator ichiga yashirilgan stem o‘zak uchun eng kam skelet uzunligi. */
export const MIN_EMBEDDED_SKELETON = 5;

/** Variantlar soni chegarasi (kombinatorik portlashning oldini olish). */
const MAX_VARIANTS = 64;

// O‘zbek kirill → lotin transliteratsiyasi; ikkinchi qiymat — ko‘rinishdosh (homoglif) lotin harfi.
const CYRILLIC: Readonly<Record<string, readonly string[]>> = {
  а: ['a'], б: ['b'], в: ['v', 'b'], г: ['g'], д: ['d'], е: ['e'], ё: ['yo', 'e'], ж: ['j'], з: ['z'],
  и: ['i'], й: ['y'], к: ['k'], л: ['l'], м: ['m'], н: ['n', 'h'], о: ['o'], п: ['p'], р: ['r', 'p'],
  с: ['s', 'c'], т: ['t'], у: ['u', 'y'], ф: ['f'], х: ['x'], ц: ['ts'], ч: ['ch'], ш: ['sh'], щ: ['sh'],
  ъ: [''], ь: [''], ы: ['i'], э: ['e'], ю: ['yu'], я: ['ya'], ў: ['o'], қ: ['q'], ғ: ['g'], ҳ: ['h'],
  і: ['i'], ї: ['i'],
};
// Yunon ko‘rinishdoshlari.
const GREEK: Readonly<Record<string, readonly string[]>> = {
  α: ['a'], β: ['b'], ε: ['e'], η: ['n'], ι: ['i'], κ: ['k'], μ: ['m'], ν: ['v'], ο: ['o'], ρ: ['p'],
  τ: ['t'], υ: ['u'], χ: ['x'], σ: ['s'], ς: ['s'],
};
const LEET: Readonly<Record<string, readonly string[]>> = {
  '0': ['o'], '1': ['i', 'l'], '2': ['z'], '3': ['e'], '4': ['a'], '5': ['s'], '6': ['g', 'b'], '7': ['t'],
  '8': ['b'], '9': ['g'], '@': ['a'], $: ['s'], '!': ['i', 'l'], '|': ['l', 'i'], '€': ['e'], '+': ['t'],
};
// O‘zbek yozuvida tez-tez almashinadigan harflar (axmoq/ahmoq, ahmok/ahmoq).
const FOLD: Readonly<Record<string, string>> = { x: 'h', q: 'k' };

/**
 * Matnni moderatsiya skeletlariga aylantiradi (bir nechta variant bo‘lishi
 * mumkin: masalan, «1» → i yoki l). Natija takrorsiz, tartiblangan.
 */
export function moderationSkeletons(input: string): string[] {
  const base = input.normalize('NFKC').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
  const options: string[][] = [];
  for (const ch of base) {
    const alt = CYRILLIC[ch] ?? GREEK[ch] ?? LEET[ch];
    if (alt) options.push([...alt]);
    else if (/[a-z]/.test(ch)) options.push([ch]);
    // qolgan hamma narsa (tutuq, tinish, bo‘shliq, boshqa belgilar) — tashlab yuboriladi
  }
  // Variantlar: avval hammasi birinchi tanlov, keyin hammasi oxirgi tanlov, so‘ng kombinatsiyalar.
  const seeds = [options.map((o) => o[0]!).join(''), options.map((o) => o[o.length - 1]!).join('')];
  let partial: string[] = [''];
  for (const opt of options) {
    const next: string[] = [];
    for (const p of partial) {
      for (const o of opt) {
        next.push(p + o);
        if (next.length >= MAX_VARIANTS) break;
      }
      if (next.length >= MAX_VARIANTS) break;
    }
    partial = next;
  }
  const out = new Set<string>();
  for (const v of [...seeds, ...partial]) out.add(foldSkeleton(v));
  return [...out].sort();
}

function foldSkeleton(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = FOLD[ch] ?? ch;
    if (out[out.length - 1] !== c) out += c;
  }
  return out;
}

/** Bitta qiymat uchun asosiy (birinchi) skelet. */
export function moderationSkeleton(input: string): string {
  const base = input.normalize('NFKC').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
  let s = '';
  for (const ch of base) {
    const alt = CYRILLIC[ch] ?? GREEK[ch] ?? LEET[ch];
    if (alt) s += alt[0]!;
    else if (/[a-z]/.test(ch)) s += ch;
  }
  return foldSkeleton(s);
}

export interface BlocklistValidation {
  ok: boolean;
  errors: string[];
  file?: BlocklistFile;
}

/** Tashqi (JSON) manbadan kelgan qora ro‘yxatni tekshiradi. */
export function validateBlocklistFile(data: unknown): BlocklistValidation {
  const errors: string[] = [];
  const obj = data as Partial<BlocklistFile> | null;
  if (typeof obj !== 'object' || obj === null) return { ok: false, errors: ['Obyekt kutilgan edi.'] };
  if (obj.format !== 'teztype-blocklist') errors.push('format: "teztype-blocklist" bo‘lishi kerak.');
  if (obj.version !== 1) errors.push('version: 1 bo‘lishi kerak.');
  if (typeof obj.source !== 'object' || obj.source === null || typeof obj.source.name !== 'string' || obj.source.name.trim() === '') {
    errors.push('source.name: manba nomi majburiy.');
  }
  if (!Array.isArray(obj.entries)) {
    errors.push('entries: massiv bo‘lishi kerak.');
  } else {
    obj.entries.forEach((e, i) => {
      const at = `entries[${i}]`;
      if (typeof e !== 'object' || e === null) return errors.push(`${at}: obyekt kutilgan.`);
      if (typeof e.term !== 'string' || moderationSkeleton(e.term).length === 0) errors.push(`${at}.term: bo‘sh bo‘lmagan so‘z kerak.`);
      const match = e.match ?? 'stem';
      if (!['exact', 'stem', 'substring'].includes(match)) errors.push(`${at}.match: exact | stem | substring.`);
      if (!BLOCK_CATEGORIES.includes(e.category)) errors.push(`${at}.category: ${BLOCK_CATEGORIES.join(' | ')}.`);
      if (![1, 2, 3].includes(e.severity)) errors.push(`${at}.severity: 1 | 2 | 3.`);
      if (e.appliesTo !== undefined && (!Array.isArray(e.appliesTo) || e.appliesTo.length === 0 || e.appliesTo.some((g) => !AGE_GROUPS.includes(g)))) {
        errors.push(`${at}.appliesTo: kids | teen | pro massivi.`);
      }
      if (typeof e.term === 'string' && match !== 'exact' && moderationSkeleton(e.term).length < MIN_PATTERN_SKELETON) {
        errors.push(`${at}: "${e.term}" juda qisqa — ${match} uchun skelet kamida ${MIN_PATTERN_SKELETON} harf bo‘lishi kerak (yoki match: "exact").`);
      }
    });
  }
  if (obj.allow !== undefined && (!Array.isArray(obj.allow) || obj.allow.some((w) => typeof w !== 'string'))) {
    errors.push('allow: satrlar massivi bo‘lishi kerak.');
  }
  return errors.length === 0 ? { ok: true, errors, file: obj as BlocklistFile } : { ok: false, errors };
}

interface CompiledEntry {
  skeleton: string;
  entry: BlocklistEntry;
  match: BlockMatch;
  groups: ReadonlySet<AgeGroup>;
}

/**
 * Bir yoki bir nechta qora ro‘yxatdan moderator yaratadi. Noto‘g‘ri fayl
 * berilsa xato tashlaydi (jim o‘tkazib yuborilmaydi).
 */
export function createModerator(
  files: BlocklistFile | readonly BlocklistFile[],
  normalize: NormalizeOptions = DEFAULT_NORMALIZE_OPTIONS,
): Moderator {
  const list = Array.isArray(files) ? (files as readonly BlocklistFile[]) : [files as BlocklistFile];
  const byMatch: Record<BlockMatch, Map<string, CompiledEntry[]>> = { exact: new Map(), stem: new Map(), substring: new Map() };
  const allowCanonical = new Set<string>();
  let size = 0;
  for (const f of list) {
    const v = validateBlocklistFile(f);
    if (!v.ok) throw new Error(`Qora ro‘yxat yaroqsiz (${f?.source?.name ?? '?'}): ${v.errors.join(' ')}`);
    for (const entry of f.entries) {
      const match = entry.match ?? 'stem';
      const groups = new Set<AgeGroup>(entry.appliesTo ?? AGE_GROUPS);
      // Har bir skelet varianti (masalan, kirillcha yozilgan yozuv) alohida kalit.
      for (const skeleton of moderationSkeletons(entry.term)) {
        if (skeleton.length === 0) continue;
        const bucket = byMatch[match].get(skeleton) ?? [];
        bucket.push({ skeleton, entry, match, groups });
        byMatch[match].set(skeleton, bucket);
      }
      size++;
    }
    for (const w of f.allow ?? []) allowCanonical.add(normalizeText(w, normalize));
  }

  const check = (input: string, ageGroup: AgeGroup = 'pro'): ModerationResult => {
    const canonical = normalizeText(input, normalize);
    if (allowCanonical.has(canonical)) return { blocked: false, canonical, hits: [] };
    const hits: BlockHit[] = [];
    const seen = new Set<string>();
    const push = (list: CompiledEntry[] | undefined, variant: string) => {
      for (const c of list ?? []) {
        if (!c.groups.has(ageGroup)) continue;
        const key = `${c.entry.term}|${c.match}`;
        if (seen.has(key)) continue;
        seen.add(key);
        hits.push({ term: c.entry.term, category: c.entry.category, severity: c.entry.severity, match: c.match, variant });
      }
    };
    for (const v of moderationSkeletons(input)) {
      push(byMatch.exact.get(v), v);
      // stem: so‘zning har bir boshlanishi (O(n))
      for (let i = MIN_PATTERN_SKELETON; i <= v.length; i++) push(byMatch.stem.get(v.slice(0, i)), v);
      // substring: har bir qism-satr (O(n²), n — so‘z uzunligi; ro‘yxat hajmiga bog‘liq emas)
      if (byMatch.substring.size > 0) {
        for (let a = 0; a < v.length; a++) {
          for (let b = a + MIN_PATTERN_SKELETON; b <= v.length; b++) push(byMatch.substring.get(v.slice(a, b)), v);
        }
      }
    }
    return { blocked: hits.length > 0, canonical, hits };
  };

  const merge = (canonical: string, parts: ModerationResult[]): ModerationResult => {
    const hits: BlockHit[] = [];
    const seen = new Set<string>();
    for (const p of parts) {
      for (const h of p.hits) {
        const key = `${h.term}|${h.match}`;
        if (seen.has(key)) continue;
        seen.add(key);
        hits.push(h);
      }
    }
    return { blocked: hits.length > 0, canonical, hits };
  };

  const checkText = (input: string, ageGroup: AgeGroup = 'pro'): ModerationResult => {
    const tokens = input.split(/[\s\u00A0\u2000-\u200B\u3000,;:?"«»()[\]{}/\\]+/u).filter((t) => t.length > 0);
    return merge(normalizeText(input, normalize), [check(input, ageGroup), ...tokens.map((t) => check(t, ageGroup))]);
  };

  const checkIdentifier = (input: string, ageGroup: AgeGroup = 'pro'): ModerationResult => {
    const base = checkText(input, ageGroup);
    const segments = input
      .replace(/([\p{Ll}])(\p{Lu})/gu, '$1 $2')
      .split(/[\s_\-.]+/u)
      .filter((t) => t.length > 0);
    const parts = [base, ...segments.map((t) => check(t, ageGroup))];
    // So‘z ichiga yashirilgan uzun stem o‘zaklar (superahmoq, mrtentak).
    const embedded: BlockHit[] = [];
    for (const v of moderationSkeletons(input)) {
      for (const [skeleton, list] of byMatch.stem) {
        if (skeleton.length < MIN_EMBEDDED_SKELETON || !v.includes(skeleton)) continue;
        for (const c of list) {
          if (!c.groups.has(ageGroup)) continue;
          embedded.push({ term: c.entry.term, category: c.entry.category, severity: c.entry.severity, match: 'substring', variant: v });
        }
      }
    }
    const canonical = normalizeText(input, normalize);
    if (allowCanonical.has(canonical)) return { blocked: false, canonical, hits: [] };
    return merge(canonical, [...parts, { blocked: embedded.length > 0, canonical, hits: embedded }]);
  };

  return {
    check,
    isBlocked: (input, ageGroup) => check(input, ageGroup).blocked,
    checkText,
    checkIdentifier,
    size,
    sources: list.map((f) => f.source),
  };
}

/** Bir nechta qora ro‘yxatni bittaga birlashtiradi (masalan, asosiy + mintaqaviy). */
export function mergeBlocklists(name: string, files: readonly BlocklistFile[]): BlocklistFile {
  const entries: BlocklistEntry[] = [];
  const seen = new Set<string>();
  for (const f of files) {
    for (const e of f.entries) {
      const key = `${moderationSkeleton(e.term)}|${e.match ?? 'stem'}|${(e.appliesTo ?? AGE_GROUPS).join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push(e);
    }
  }
  const allow = [...new Set(files.flatMap((f) => f.allow ?? []))];
  return { format: 'teztype-blocklist', version: 1, source: { name }, entries, ...(allow.length ? { allow } : {}) };
}
