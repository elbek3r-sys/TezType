/**
 * O‘zbek lotin imlosidagi apostrof belgilarining lingvistik tekshiruvi
 * (amaldagi 1995-yilgi alifbo qoidalari bo‘yicha).
 *
 * Qoidalar:
 *  1. `oʻ` va `gʻ` — alohida harflar; ulardagi belgi U+02BB (ʻ, «teskari vergul»).
 *  2. Tutuq belgisi (ayirish/cho‘ziq) — U+02BC (ʼ): `taʼlim`, `sanʼat`, `maʼno`, `qalʼa`.
 *  3. Kanonik ichki shaklda ikkalasi ham `'`; `o'`/`g'` dan keyin kelgani har doim
 *     harf belgisi deb o‘qiladi (o‘zbek imlosida `o` yoki `g` dan keyin tutuq kelmaydi —
 *     `moʻjiza`, `moʻtadil` ham `oʻ` bilan yoziladi).
 *  4. Tutuq so‘z boshida yoki oxirida, ketma-ket ikki marta, yoki unli/undoshdan
 *     tashqari belgi yonida kelmaydi.
 *
 * `normalizeText` noto‘g‘ri glif (masalan, `taʻlim` — tutuq o‘rniga ʻ) ni ham bir
 * xil kanonik shaklga keltiradi — yozish paytida bu to‘g‘ri xulq. Bu modul esa
 * MANBA matnining sifatini baholaydi: lug‘at importi va moderator ko‘rigi uchun.
 */

export type OrthographyIssueCode =
  /** Tutuq o‘rnida ʻ/‘ (oʻ/gʻ belgisi) ishlatilgan: `taʻlim` → `taʼlim`. */
  | 'okina_as_tutuq'
  /** oʻ/gʻ da ʼ/’ (tutuq belgisi) ishlatilgan: `toʼg` → `togʻ`. */
  | 'tutuq_as_okina'
  /** So‘z boshida yoki oxirida apostrof. */
  | 'edge_apostrophe'
  /** Ketma-ket ikki apostrof. */
  | 'double_apostrophe'
  /** Lotin va kirill harflari aralash. */
  | 'mixed_script'
  /** Oddiy ASCII apostrof yoki boshqa almashtiruvchi belgi (` ´ ’ ‘) — qabul qilinadi, lekin manba aniq emas. */
  | 'ascii_substitute';

export interface OrthographyIssue {
  code: OrthographyIssueCode;
  /** Belgi joyi (kod nuqtasi indeksi). */
  index: number;
  /** Taklif qilinadigan to‘g‘ri yozuv (bo‘lsa). */
  suggestion?: string;
}

const OKINA = 'ʻ'; // U+02BB
const TUTUQ = 'ʼ'; // U+02BC
const OKINA_LIKE = new Set(['ʻ', '‘']);
const TUTUQ_LIKE = new Set(['ʼ', '’']);
const SUBSTITUTES = new Set(["'", '`', '´', '‘', '’']);
const ALL = new Set([...OKINA_LIKE, ...TUTUQ_LIKE, ...SUBSTITUTES]);

/** Manba matnidagi bitta so‘zning apostrof muammolari. Bo‘sh massiv — muammo yo‘q. */
export function orthographyIssues(word: string): OrthographyIssue[] {
  const ch = [...word.normalize('NFC')];
  const issues: OrthographyIssue[] = [];
  const hasLatin = ch.some((c) => /[a-z]/i.test(c));
  const hasCyr = ch.some((c) => /[Ѐ-ӿ]/.test(c));
  if (hasLatin && hasCyr) issues.push({ code: 'mixed_script', index: 0 });

  for (let i = 0; i < ch.length; i++) {
    const c = ch[i]!;
    if (!ALL.has(c)) continue;
    const prev = (ch[i - 1] ?? '').toLowerCase();
    const next = ch[i + 1] ?? '';
    const letterMark = prev === 'o' || prev === 'g';
    // oʻ/gʻ so‘z oxirida bo‘lishi mumkin (togʻ, bogʻ); tutuq esa yo‘q.
    if (i === 0 || (i === ch.length - 1 && !letterMark)) issues.push({ code: 'edge_apostrophe', index: i });
    if (ALL.has(next)) issues.push({ code: 'double_apostrophe', index: i });
    if (letterMark && TUTUQ_LIKE.has(c)) issues.push({ code: 'tutuq_as_okina', index: i, suggestion: fix(ch, i, OKINA) });
    else if (!letterMark && OKINA_LIKE.has(c)) issues.push({ code: 'okina_as_tutuq', index: i, suggestion: fix(ch, i, TUTUQ) });
    else if (c !== OKINA && c !== TUTUQ && SUBSTITUTES.has(c)) issues.push({ code: 'ascii_substitute', index: i, suggestion: fix(ch, i, letterMark ? OKINA : TUTUQ) });
  }
  return issues;
}

/** Faqat haqiqiy xatolar (`ascii_substitute` — ma’lumot uchun, xato emas). */
export function hasOrthographyErrors(word: string): boolean {
  return orthographyIssues(word).some((i) => i.code !== 'ascii_substitute');
}

function fix(ch: string[], i: number, mark: string): string {
  const out = [...ch];
  out[i] = mark;
  return out.join('');
}
