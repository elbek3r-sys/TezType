/**
 * 1–9 o‘quv bosqichlari uchun mashq generatori (hujjat 5-bo‘lim).
 *
 *  1  Asosiy qator: F, J, so‘ng D, K
 *  2  Asosiy qator: S, L, A, G, H
 *  3  Yuqori qator: Q W E R T Y U I O P
 *  4  Pastki qator: Z X C V B N M
 *  5  Tutuq belgisi, oʻ, gʻ
 *  6  sh, ch, ng birikmalari
 *  7  So‘zlar (qisqa va uzun)
 *  8  Gaplar va tinish belgilari
 *  9  Tezkor musobaqa matnlari
 *
 * Har bir bosqichda faqat o‘sha bosqichgacha o‘rganilgan tugmalar ishlatiladi.
 * Seed bilan deterministik. Bolalar uchun faqat bolalar to‘plamidan so‘z olinadi.
 */

import { isAgeSuitable, type AgeGroup } from './config.js';
import { BOTTOM_ROW, TOP_ROW } from './keyboard.js';
import { getDefaultLexicon, type Lexicon, type WordEntry } from './lexicon.js';
import { canonicalizeApostrophes, measureText, normalizeText, toDisplay, type DigraphKind } from './normalize.js';
import { createRng, type Rng, type Seed } from './rng.js';
import { SEED_SENTENCES, SEED_TEXTS, type SeedText } from './data/sentences.js';

export type LessonStage = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export const LESSON_STAGES: readonly LessonStage[] = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9]);

export type ExerciseKind = 'drill' | 'word' | 'sentence' | 'text';

export interface StageDefinition {
  stage: LessonStage;
  title: string;
  /** Shu bosqichda yozish mumkin bo‘lgan barcha belgilar (kanonik, bo‘shliqsiz). `null` — cheklovsiz. */
  allowedKeys: string | null;
  /** Yangi o‘rganiladigan tugmalar/birikmalar. */
  focus: string[];
  /** O‘tish sharti (taxminiy, hujjat 5-jadval). */
  pass: { minAccuracy: number; minWpm?: number };
}

const L1 = 'fjdk';
const L2 = L1 + 'slagh';
const L3 = L2 + TOP_ROW;
const L4 = L3 + BOTTOM_ROW;
const L5 = L4 + "'";

export const STAGES: Readonly<Record<LessonStage, StageDefinition>> = Object.freeze({
  1: { stage: 1, title: 'Asosiy qator: F va J, so‘ng D va K', allowedKeys: L1, focus: ['f', 'j', 'd', 'k'], pass: { minAccuracy: 95 } },
  2: { stage: 2, title: 'Asosiy qator: S, L, A va G, H', allowedKeys: L2, focus: ['s', 'l', 'a', 'g', 'h'], pass: { minAccuracy: 95, minWpm: 10 } },
  3: { stage: 3, title: 'Yuqori qator: Q W E R T Y U I O P', allowedKeys: L3, focus: [...TOP_ROW], pass: { minAccuracy: 94, minWpm: 15 } },
  4: { stage: 4, title: 'Pastki qator: Z X C V B N M', allowedKeys: L4, focus: [...BOTTOM_ROW], pass: { minAccuracy: 94, minWpm: 15 } },
  5: { stage: 5, title: 'Tutuq belgisi, oʻ va gʻ', allowedKeys: L5, focus: ["o'", "g'", "'"], pass: { minAccuracy: 93 } },
  6: { stage: 6, title: 'sh, ch, ng birikmalari', allowedKeys: L5, focus: ['sh', 'ch', 'ng'], pass: { minAccuracy: 93, minWpm: 20 } },
  7: { stage: 7, title: 'So‘zlar (qisqa va uzun)', allowedKeys: L5, focus: [], pass: { minAccuracy: 95, minWpm: 25 } },
  8: { stage: 8, title: 'Gaplar va tinish belgilari', allowedKeys: null, focus: ['.', ',', '?', '!', ':', ';', '-'], pass: { minAccuracy: 95, minWpm: 30 } },
  9: { stage: 9, title: 'Tezkor musobaqa matnlari', allowedKeys: null, focus: [], pass: { minAccuracy: 96, minWpm: 40 } },
} satisfies Record<LessonStage, StageDefinition>);

export interface ExerciseItem {
  kind: ExerciseKind;
  /** Kanonik matn (yadro bilan solishtirish uchun). */
  text: string;
  /** Ekranda ko‘rsatiladigan matn (oʻ, gʻ, ʼ; gaplarda bosh harflar saqlanadi). */
  display: string;
  keystrokes: number;
  letters: number;
}

export interface Exercise {
  stage: LessonStage;
  title: string;
  seed: string;
  ageGroup: AgeGroup;
  allowedKeys: string | null;
  focus: string[];
  pass: StageDefinition['pass'];
  items: ExerciseItem[];
  /** Barcha bandlar bo‘shliq bilan birlashtirilgan (UI bitta qator sifatida ko‘rsatishi uchun). */
  text: string;
  keystrokes: number;
}

export interface ExerciseOptions {
  seed?: Seed;
  /** Bandlar soni (8–9 bosqichda gap/matnlar soni). Standart: 1–7 → 20, 8 → 5, 9 → 1. */
  count?: number;
  ageGroup?: AgeGroup;
  lexicon?: Lexicon;
  /** 8–9 bosqich uchun qo‘shimcha gap/matnlar (masalan, bazadan). */
  sentences?: readonly SeedText[];
  texts?: readonly SeedText[];
  /** 1–4 bosqichda so‘zlar ulushi (qolgani tugma mashqlari). Standart 0.5. */
  wordShare?: number;
}

export function generateExercise(stage: LessonStage, opts: ExerciseOptions = {}): Exercise {
  const def = STAGES[stage];
  if (!def) throw new RangeError(`Noma’lum bosqich: ${String(stage)} (1–9).`);
  const seed = opts.seed ?? 0;
  const rng = createRng(`${String(seed)}#stage${stage}`);
  const ageGroup = opts.ageGroup ?? 'pro';
  const lexicon = opts.lexicon ?? getDefaultLexicon();
  const count = Math.max(1, opts.count ?? (stage === 9 ? 1 : stage === 8 ? 5 : 20));
  const words = (q: Parameters<Lexicon['query']>[0]) => lexicon.query({ ...q, ageGroup });

  let items: ExerciseItem[];
  switch (stage) {
    case 1:
    case 2:
    case 3:
    case 4: {
      const allowed = def.allowedKeys!;
      const pool = words({ onlyChars: allowed, someChars: def.focus.join('') });
      items = mixDrillsAndWords(rng, count, opts.wordShare ?? 0.5, pool, () => keyDrill(rng, def.focus, allowed, stage === 1 ? 2 : 3));
      break;
    }
    case 5: {
      const pool = words({ onlyChars: def.allowedKeys!, someChars: "'" });
      items = mixDrillsAndWords(rng, count, opts.wordShare ?? 0.7, pool, () => rng.pick(["o'", "g'", "o' g'", "o'g'", "bo'", "to'g'", "ma'"]));
      break;
    }
    case 6: {
      const pool = words({ onlyChars: def.allowedKeys!, digraphs: ['sh', 'ch', 'ng'] as DigraphKind[] });
      items = mixDrillsAndWords(rng, count, opts.wordShare ?? 0.7, pool, () => rng.pick(['sh', 'ch', 'ng', 'sha', 'cha', 'nga', 'shu', 'cho', 'ong']));
      break;
    }
    case 7: {
      const short = words({ onlyChars: def.allowedKeys!, maxLength: 5 });
      const long = words({ onlyChars: def.allowedKeys!, minLength: 8 });
      const half = Math.ceil(count / 2);
      items = [...sample(rng, short, half), ...sample(rng, long, count - half)].map((e) => wordItem(e));
      items = rng.shuffle(items);
      break;
    }
    case 8: {
      const pool = suitableTexts([...SEED_SENTENCES, ...(opts.sentences ?? [])], ageGroup);
      items = sample(rng, pool, count).map((t) => textItem('sentence', t.text));
      break;
    }
    case 9: {
      const pool = suitableTexts([...SEED_TEXTS, ...(opts.texts ?? [])], ageGroup);
      items = sample(rng, pool, count).map((t) => textItem('text', t.text));
      break;
    }
  }

  const text = items.map((i) => i.display).join(' ');
  return {
    stage,
    title: def.title,
    seed: String(seed),
    ageGroup,
    allowedKeys: def.allowedKeys,
    focus: [...def.focus],
    pass: def.pass,
    items,
    text,
    keystrokes: items.reduce((s, i) => s + i.keystrokes, 0) + Math.max(0, items.length - 1),
  };
}

/** Bosqich uchun mos so‘zlar ro‘yxati (mashq generatorisiz, masalan, UI ko‘rib chiqishi uchun). */
export function stageWordPool(stage: LessonStage, ageGroup: AgeGroup = 'pro', lexicon: Lexicon = getDefaultLexicon()): WordEntry[] {
  const def = STAGES[stage];
  const allowed = def.allowedKeys ?? undefined;
  switch (stage) {
    case 5:
      return lexicon.query({ ageGroup, ...(allowed ? { onlyChars: allowed } : {}), someChars: "'" });
    case 6:
      return lexicon.query({ ageGroup, ...(allowed ? { onlyChars: allowed } : {}), digraphs: ['sh', 'ch', 'ng'] });
    case 7:
    case 8:
    case 9:
      return lexicon.query({ ageGroup });
    default:
      return lexicon.query({ ageGroup, ...(allowed ? { onlyChars: allowed } : {}), someChars: def.focus.join('') });
  }
}

function mixDrillsAndWords(rng: Rng, count: number, wordShare: number, pool: readonly WordEntry[], drill: () => string): ExerciseItem[] {
  const nWords = Math.min(pool.length, Math.round(count * Math.min(1, Math.max(0, wordShare))));
  const items: ExerciseItem[] = sample(rng, pool, nWords).map((e) => wordItem(e));
  while (items.length < count) items.push(textItem('drill', drill()));
  return rng.shuffle(items);
}

/** Tugma mashqi: yangi tugmalar ko‘proq, oldingilari kamroq (masalan, "fjf", "dkkd"). */
function keyDrill(rng: Rng, focus: readonly string[], allowed: string, maxLen: number): string {
  const all = [...allowed];
  const len = rng.int(2, maxLen + 1);
  let s = '';
  for (let i = 0; i < len; i++) {
    const c = rng.next() < 0.7 ? rng.pick(focus) : rng.pick(all);
    s += c;
  }
  return s;
}

function sample<T>(rng: Rng, pool: readonly T[], n: number): T[] {
  if (pool.length === 0 || n <= 0) return [];
  if (n <= pool.length) return rng.shuffle(pool).slice(0, n);
  // Pool kichik bo‘lsa — takrorlab to‘ldiriladi (ketma-ket bir xil band bo‘lmasligi uchun aralashtirib).
  const out: T[] = [];
  while (out.length < n) out.push(...rng.shuffle(pool));
  return out.slice(0, n);
}

function suitableTexts(list: readonly SeedText[], ageGroup: AgeGroup): SeedText[] {
  return list.filter((t) => isAgeSuitable(t.ageGroup, ageGroup));
}

function wordItem(e: WordEntry): ExerciseItem {
  return { kind: 'word', text: e.word, display: e.displayWord, keystrokes: e.keystrokes, letters: e.letters };
}

function textItem(kind: ExerciseKind, raw: string): ExerciseItem {
  const m = measureText(raw);
  return {
    kind,
    text: normalizeText(raw),
    display: toDisplay(canonicalizeApostrophes(raw).trim()),
    keystrokes: m.keystrokes,
    letters: m.letters,
  };
}
