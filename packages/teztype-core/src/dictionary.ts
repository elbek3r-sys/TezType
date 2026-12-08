/**
 * Lug‘at interfeysi (hujjat 3.2, 4.4).
 *
 * 1-bosqichda to‘liq lug‘at bazasi yo‘q: yadro faqat shu interfeysga tayanadi.
 * Keyingi bosqichda PostgreSQL `dictionary` jadvali yoki boshqa manba shu
 * interfeysni amalga oshiradi. Barcha metodlar KANONIK (normalizatsiya
 * qilingan) so‘z qabul qiladi.
 */

import { DEFAULT_NORMALIZE_OPTIONS, normalizeText, type NormalizeOptions } from './normalize.js';

export interface Dictionary {
  /** So‘z lug‘atda (yoki ruxsat etilgan nom/atamalar ro‘yxatida) bormi. */
  has(word: string): boolean;
  /** So‘z taqiqlanganmi (qora ro‘yxat: haqoratli, odobsiz, nizoli). */
  isBanned(word: string): boolean;
  /** So‘z bolalar uchun tanlangan to‘plamdami. */
  isKidsApproved(word: string): boolean;
}

export interface DictionaryInit {
  /** Ruxsat etilgan so‘zlar (istalgan apostrof varianti bilan yozilishi mumkin). */
  words: Iterable<string>;
  /** Bolalar uchun tanlangan so‘zlar. Ular avtomatik ravishda `words` ga ham qo‘shiladi. */
  kidsWords?: Iterable<string>;
  /** Aniq mos keladigan taqiqlangan so‘zlar. */
  banned?: Iterable<string>;
  /** So‘z ichida uchrasa ham taqiqlanadigan bo‘laklar. */
  bannedFragments?: Iterable<string>;
  normalize?: NormalizeOptions;
}

/** Xotiradagi oddiy lug‘at. Testlar, Bot Arena va prototiplar uchun. */
export function createDictionary(init: DictionaryInit): Dictionary {
  const opts = init.normalize ?? DEFAULT_NORMALIZE_OPTIONS;
  const n = (w: string) => normalizeText(w, opts);
  const kids = new Set([...(init.kidsWords ?? [])].map(n));
  const words = new Set([...init.words].map(n));
  for (const k of kids) words.add(k);
  const banned = new Set([...(init.banned ?? [])].map(n));
  const fragments = [...(init.bannedFragments ?? [])].map(n).filter((f) => f.length > 0);

  return {
    has: (w) => words.has(n(w)),
    isBanned: (w) => {
      const c = n(w);
      return banned.has(c) || fragments.some((f) => c.includes(f));
    },
    isKidsApproved: (w) => {
      const c = n(w);
      return kids.has(c) && !banned.has(c);
    },
  };
}

/** Bolalar uchun namunaviy tanlangan so‘zlar (hammasi 5–10 tugma). */
export const SAMPLE_KIDS_WORDS: readonly string[] = Object.freeze([
  'kitob', 'qalam', 'daftar', 'maktab', 'quyosh', 'osmon', 'bahor', 'yulduz',
  'quyon', 'kapalak', 'chumoli', 'olmaxon', 'tarvuz', 'qovun', 'gilos', 'anjir',
  'kamalak', 'bulbul', 'ertak', 'futbol', 'mashina', 'kabutar', 'shamol', 'bulut',
  "do'stlik", "o'yinchoq", 'sabzi', 'lochin',
]);

/** Kattalar uchun qo‘shimcha namunaviy so‘zlar. */
export const SAMPLE_WORDS: readonly string[] = Object.freeze([
  ...SAMPLE_KIDS_WORDS,
  "o'qituvchi", "o'quvchi", "bog'bon", 'piyoz', 'shaftoli', "o'rik", "bo'ri",
  'burgut', 'tulpor', 'dengiz', "o'rmon", "yomg'ir", 'mehnat', 'bilim',
  'kompyuter', 'klaviatura', 'barmoq', 'tezlik', "g'alaba", 'jasorat', 'qahramon',
  'arslon', "yo'lbars", 'chinor', 'terak', 'gulzor', 'bayroq', "qo'shiq", 'raqam',
  'sehrgar', 'maydon', "ko'prik", 'poyezd', 'samolyot', 'velosiped', 'xazina',
  'oltin', 'kumush', 'temir', 'qilich', 'qalqon', 'jangchi', 'himoya', 'hujum',
  'tiklash', "ma'no", "ta'lim", "san'at", 'vatan', 'mamlakat',
]);

/**
 * Namunaviy qora ro‘yxat. Haqiqiy filtr ro‘yxati keyingi bosqichda
 * moderatsiya bilan to‘ldiriladi; bu yerda yengil misollar.
 */
export const SAMPLE_BANNED_WORDS: readonly string[] = Object.freeze(['ahmoq', 'tentak', 'axmoq']);

/** Testlar va prototiplar uchun tayyor namunaviy lug‘at. */
export const sampleDictionary: Dictionary = createDictionary({
  words: SAMPLE_WORDS,
  kidsWords: SAMPLE_KIDS_WORDS,
  banned: SAMPLE_BANNED_WORDS,
});
