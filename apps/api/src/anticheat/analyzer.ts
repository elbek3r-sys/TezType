/**
 * Anti-cheat tahlili (hujjat 8.5) — sof funksiyalar, I/O siz.
 *
 * Jang davomida har bir o‘yinchi uchun `KeystrokeLog` yig‘iladi (serverda
 * qabul qilingan tugmalar vaqti, rad etilgan paste/sintetik urinishlar), jang
 * tugagach `analyzeKeystrokes` bilan baholanadi.
 *
 * Belgilar:
 *  - `wpm_250`          — 10 s lik eng yaxshi oynada yalpi WPM ≥ 250 (inson uchun deyarli imkonsiz).
 *  - `uniform_rhythm`   — tugmalar oralig‘i juda bir tekis (variatsiya koeffitsienti < 0.12;
 *                          odamda odatda 0.3–0.6). So‘z orasidagi pauzalar chiqarib tashlanadi,
 *                          shuning uchun «so‘zlar orasida pauza qo‘shadigan» skript ham ushlanadi.
 *  - `burst_injection`  — oraliqlarning ≥ 25% i < 12 ms (dastur bir zumda tugma quyadi).
 *  - `multi_char_input` — bir paketda bir nechta belgili «tugma» (rasmiy mijoz buni yubormaydi).
 *  - `paste_attempts`   — 3+ marta paste/drop urinishi (bittasi tasodif bo‘lishi mumkin — bloklanadi, lekin belgi qo‘yilmaydi).
 *  - `synthetic_input`  — brauzer `isTrusted === false` hodisalari (dasturiy KeyboardEvent).
 *  - `rate_limit`       — server qat’iy chegarasidan (sekundiga 30 tugma) oshgan paketlar ≥ 5.
 */

export interface KeystrokeLog {
  /** Qabul qilingan tugmalar vaqti (jang soati, ms), o‘sish tartibida. */
  times: number[];
  pasteAttempts: number;
  multiCharRejected: number;
  untrusted: number;
  rateRejected: number;
}

export function emptyLog(): KeystrokeLog {
  return { times: [], pasteAttempts: 0, multiCharRejected: 0, untrusted: 0, rateRejected: 0 };
}

export type CheatReason =
  | 'wpm_250'
  | 'uniform_rhythm'
  | 'burst_injection'
  | 'multi_char_input'
  | 'paste_attempts'
  | 'synthetic_input'
  | 'rate_limit';

export interface AntiCheatConfig {
  maxHumanWpm: number;
  wpmWindowMs: number;
  minKeysForRhythm: number;
  minCv: number;
  /** Shundan uzun oraliq «o‘ylash pauzasi» — tahlildan chiqariladi. */
  idleGapMs: number;
  /** Eng uzun oraliqlarning qancha ulushi (so‘z orasidagi pauzalar) ritm tahlilidan chiqariladi. */
  trimTopFraction: number;
  burstMs: number;
  burstFraction: number;
  minKeysForBurst: number;
  pasteAttemptsToFlag: number;
  rateRejectsToFlag: number;
  /** Server qat’iy chegarasi: 1 s oynada shundan ko‘p tugma rad etiladi. */
  hardMaxKeysPerSecond: number;
  /**
   * Server tomonidagi paste aniqlash (mijoz `PASTE` yubormasa ham): bitta paketda kamida
   * shuncha ketma-ket tugma, har oraliq `pasteBurstIntervalMs` dan kichik → butun paket rad.
   * Odamning eng tez «rollover»i 2–3 tugma; 4 tugma < 3 ms — dasturiy kiritish.
   * Mijoz `t` uchun `KeyboardEvent.timeStamp` ishlatishi SHART (performance.now() handler ichida
   * sekin qurilmada tiqilib qolgan hodisalarni bir vaqtga yig‘ib yuborishi mumkin).
   */
  pasteBurstKeys: number;
  pasteBurstIntervalMs: number;
  /**
   * AC-F2 (auto-repeat): bir xil tugma ketma-ket shuncha marta, har oraliq ≤ `autoRepeatIntervalMs`
   * bo‘lsa — bu tugmani bosib turish (OS auto-repeat). Bunday tugmalar rad etiladi, lekin flag
   * berilmaydi va tahlil logiga yozilmaydi.
   */
  autoRepeatRun: number;
  autoRepeatIntervalMs: number;
  /** AC-F3: 10 s oyna yopilmagan (qisqa log) zaxira `wpm_250` yo‘li uchun minimal davomiylik, ms. */
  minFallbackSpanMs: number;
}

export const DEFAULT_ANTICHEAT: AntiCheatConfig = {
  maxHumanWpm: 250,
  wpmWindowMs: 10_000,
  minKeysForRhythm: 40,
  minCv: 0.12,
  idleGapMs: 2000,
  trimTopFraction: 0.15,
  burstMs: 12,
  burstFraction: 0.25,
  minKeysForBurst: 20,
  pasteAttemptsToFlag: 3,
  rateRejectsToFlag: 5,
  hardMaxKeysPerSecond: 30,
  pasteBurstKeys: 4,
  pasteBurstIntervalMs: 3,
  autoRepeatRun: 5,
  autoRepeatIntervalMs: 45,
  minFallbackSpanMs: 5_000,
};

/** AC-F2: bir xil tugmalar ketma-ketligi holati (o‘yinchi bo‘yicha, paketlar orasida saqlanadi). */
export interface RepeatRun {
  key: string;
  t: number;
  n: number;
}

/** Keyingi tugmani hisobga oladi; `true` — auto-repeat (rad etilsin). */
export function isAutoRepeat(run: RepeatRun, key: string, t: number, cfg: Pick<AntiCheatConfig, 'autoRepeatRun' | 'autoRepeatIntervalMs'> = DEFAULT_ANTICHEAT): boolean {
  run.n = key === run.key && t - run.t >= 0 && t - run.t <= cfg.autoRepeatIntervalMs ? run.n + 1 : 1;
  run.key = key;
  run.t = t;
  return run.n >= cfg.autoRepeatRun;
}

/** Paket ichidagi paste-burst: `minKeys` ketma-ket tugma, har oraliq < `maxIntervalMs`. */
export function hasPasteBurst(clientTs: readonly number[], cfg: Pick<AntiCheatConfig, 'pasteBurstKeys' | 'pasteBurstIntervalMs'> = DEFAULT_ANTICHEAT): boolean {
  let run = 1;
  for (let i = 1; i < clientTs.length; i++) {
    const d = clientTs[i]! - clientTs[i - 1]!;
    run = d >= 0 && d < cfg.pasteBurstIntervalMs ? run + 1 : 1;
    if (run >= cfg.pasteBurstKeys) return true;
  }
  return false;
}

/**
 * Jang PAYTIDA (jonli) shubha: natijani kutmasdan aniqlanadi. Jang tugagach `analyzeKeystrokes`
 * bilan birlashtiriladi; reytingli jangda raqib MB yo‘qotmaydi (`protectOpponentsOfSuspicious`).
 */
export function liveReasons(log: KeystrokeLog, nowMs: number, cfg: AntiCheatConfig = DEFAULT_ANTICHEAT): CheatReason[] {
  const out: CheatReason[] = [];
  if (log.multiCharRejected > 0) out.push('multi_char_input');
  if (log.untrusted > 0) out.push('synthetic_input');
  if (log.pasteAttempts >= cfg.pasteAttemptsToFlag) out.push('paste_attempts');
  if (log.rateRejected >= cfg.rateRejectsToFlag) out.push('rate_limit');
  // Oxirgi 10 s dagi tugmalar ≥ 250 WPM ekvivalenti (yalpi): 250 × 5 / 6 ≈ 208 tugma.
  const need = Math.ceil((cfg.maxHumanWpm * 5 * cfg.wpmWindowMs) / 60_000);
  let n = 0;
  for (let i = log.times.length - 1; i >= 0 && nowMs - log.times[i]! < cfg.wpmWindowMs; i--) n++;
  if (n >= need) out.push('wpm_250');
  return out;
}

export interface AntiCheatFeatures {
  keys: number;
  meanIntervalMs: number | null;
  sdIntervalMs: number | null;
  /** So‘z pauzalarisiz variatsiya koeffitsienti. */
  cv: number | null;
  /** Faol vaqt bo‘yicha yalpi WPM. */
  activeWpm: number | null;
  /** Eng yaxshi 10 s oyna, yalpi WPM. */
  peakWpm: number | null;
  burstFraction: number | null;
  pasteAttempts: number;
  multiCharRejected: number;
  untrusted: number;
  rateRejected: number;
}

export interface AntiCheatVerdict {
  suspicious: boolean;
  /** 0..1 — taxminiy ishonch (moderator navbatini saralash uchun). */
  score: number;
  reasons: CheatReason[];
  features: AntiCheatFeatures;
}

const WEIGHTS: Record<CheatReason, number> = {
  wpm_250: 0.5,
  uniform_rhythm: 0.5,
  burst_injection: 0.4,
  multi_char_input: 0.6,
  paste_attempts: 0.3,
  synthetic_input: 0.6,
  rate_limit: 0.4,
};

export function analyzeKeystrokes(log: KeystrokeLog, cfg: AntiCheatConfig = DEFAULT_ANTICHEAT): AntiCheatVerdict {
  const t = log.times;
  const intervals: number[] = [];
  for (let i = 1; i < t.length; i++) {
    const d = t[i]! - t[i - 1]!;
    if (d >= 0 && d <= cfg.idleGapMs) intervals.push(d);
  }

  const mean = intervals.length ? avg(intervals) : null;
  const sd = intervals.length > 1 ? stdev(intervals) : null;

  // So‘z orasidagi uzun pauzalarni chiqarib, faqat «ichki ritm»ni baholaymiz.
  const sorted = [...intervals].sort((a, b) => a - b);
  const core = sorted.slice(0, Math.max(2, Math.ceil(sorted.length * (1 - cfg.trimTopFraction))));
  const coreMean = core.length ? avg(core) : 0;
  const cv = core.length > 1 && coreMean > 0 ? stdev(core) / coreMean : null;

  const activeMs = intervals.reduce((s, d) => s + d, 0);
  const activeWpm = activeMs > 0 ? (intervals.length / 5) / (activeMs / 60_000) : null;
  const peakWpm = peakWindowWpm(t, cfg.wpmWindowMs);
  const burst = intervals.length ? intervals.filter((d) => d < cfg.burstMs).length / intervals.length : null;

  const reasons: CheatReason[] = [];
  const windowCovered = t.length > 1 && t[t.length - 1]! - t[0]! >= cfg.wpmWindowMs;
  if ((windowCovered && peakWpm !== null && peakWpm >= cfg.maxHumanWpm) || (!windowCovered && t.length >= cfg.minKeysForRhythm && t[t.length - 1]! - t[0]! >= cfg.minFallbackSpanMs && activeWpm !== null && activeWpm >= cfg.maxHumanWpm)) {
    reasons.push('wpm_250');
  }
  if (t.length >= cfg.minKeysForRhythm && cv !== null && cv < cfg.minCv) reasons.push('uniform_rhythm');
  if (t.length >= cfg.minKeysForBurst && burst !== null && burst >= cfg.burstFraction) reasons.push('burst_injection');
  if (log.multiCharRejected > 0) reasons.push('multi_char_input');
  if (log.pasteAttempts >= cfg.pasteAttemptsToFlag) reasons.push('paste_attempts');
  if (log.untrusted > 0) reasons.push('synthetic_input');
  if (log.rateRejected >= cfg.rateRejectsToFlag) reasons.push('rate_limit');

  const score = Math.min(1, reasons.reduce((s, r) => s + WEIGHTS[r], 0));
  return {
    suspicious: reasons.length > 0,
    score: round(score, 3),
    reasons,
    features: {
      keys: t.length,
      meanIntervalMs: mean === null ? null : round(mean, 2),
      sdIntervalMs: sd === null ? null : round(sd, 2),
      cv: cv === null ? null : round(cv, 4),
      activeWpm: activeWpm === null ? null : round(activeWpm, 1),
      peakWpm: peakWpm === null ? null : round(peakWpm, 1),
      burstFraction: burst === null ? null : round(burst, 3),
      pasteAttempts: log.pasteAttempts,
      multiCharRejected: log.multiCharRejected,
      untrusted: log.untrusted,
      rateRejected: log.rateRejected,
    },
  };
}

/** Sirpanuvchi oynadagi eng ko‘p tugma → yalpi WPM. Oyna to‘liq bo‘lmasa, `null`. */
export function peakWindowWpm(times: readonly number[], windowMs: number): number | null {
  if (times.length < 2 || times[times.length - 1]! - times[0]! < windowMs) return null;
  let best = 0;
  let j = 0;
  for (let i = 0; i < times.length; i++) {
    while (times[i]! - times[j]! > windowMs) j++;
    best = Math.max(best, i - j + 1);
  }
  return (best / 5) / (windowMs / 60_000);
}

/** Jonli tekshiruv: oxirgi 1 s ichida qabul qilingan tugmalar soni. */
export function keysInLastSecond(times: readonly number[], nowMs: number): number {
  let n = 0;
  for (let i = times.length - 1; i >= 0 && nowMs - times[i]! < 1000; i--) n++;
  return n;
}

function avg(xs: readonly number[]): number {
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}
function stdev(xs: readonly number[]): number {
  const m = avg(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}
function round(x: number, d: number): number {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}
