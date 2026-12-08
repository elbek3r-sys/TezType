/**
 * Tanaffus eslatmasi (FX-10, KG-06): bolalar qobig‘ida 20 daqiqa uzluksiz o‘yindan keyin,
 * jang yoki dars **tugagach** (o‘rtasida emas) 60 soniyalik «Ko‘zlaringizga dam bering» ekrani.
 * 5 daqiqadan uzun tanaffus «uzluksiz o‘yin» hisobini noldan boshlaydi.
 */

export const BREAK_AFTER_MS = 20 * 60_000;
export const BREAK_LENGTH_MS = 60_000;
/** Shundan uzun faoliyatsizlik — hisob qaytadan boshlanadi. */
export const PLAY_IDLE_RESET_MS = 5 * 60_000;

export interface PlaySession {
  /** Uzluksiz o‘yin boshlangan payt (devor soati, ms). */
  startedAt: number | null;
  /** Oxirgi faoliyat (jang/dars boshlanishi yoki tugashi). */
  lastActiveAt: number | null;
  /** Tanaffus shu paytgacha davom etadi. */
  breakUntil: number | null;
}

export const NO_PLAY: PlaySession = { startedAt: null, lastActiveAt: null, breakUntil: null };

/** Jang/dars boshlandi yoki davom etmoqda. */
export function notePlay(s: PlaySession, now: number): PlaySession {
  const fresh = s.startedAt === null || s.lastActiveAt === null || now - s.lastActiveAt > PLAY_IDLE_RESET_MS;
  return { ...s, startedAt: fresh ? now : s.startedAt, lastActiveAt: now };
}

/** Jang/dars tugadi: 20 daqiqa to‘lgan bo‘lsa — 60 s tanaffus boshlanadi va hisob nolga tushadi. */
export function endPlay(s: PlaySession, now: number): PlaySession {
  const n = notePlay(s, now);
  if (now - n.startedAt! < BREAK_AFTER_MS) return n;
  return { startedAt: null, lastActiveAt: null, breakUntil: now + BREAK_LENGTH_MS };
}

/** Tanaffusning qolgan vaqti (ms); 0 — tanaffus yo‘q. */
export function breakRemainingMs(s: PlaySession, now: number): number {
  return s.breakUntil === null ? 0 : Math.max(0, s.breakUntil - now);
}
