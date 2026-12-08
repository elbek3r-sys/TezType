/**
 * Mijoz soatini server soatiga bog‘lash (server-authoritative vaqt).
 *
 * Mijoz tugmalarni 50–100 ms li paketlarda, o‘z monoton soati (`t`) bilan
 * yuboradi. Server mijoz soatiga ishonmaydi: paketning OXIRGI tugmasi server
 * qabul qilgan paytga teng deb olinadi, qolganlari mijoz ko‘rsatgan oraliqlar
 * bilan orqaga suriladi, lekin:
 *  - `maxBackdateMs` (300 ms) dan ortiq orqaga ketmaydi (o‘tmishga «tugma
 *    yozib» taymerlarni aldab bo‘lmaydi);
 *  - avvalgi qabul qilingan kirishdan oldinga o‘tmaydi (monotonlik — core
 *    `time_regression` bermaydi);
 *  - kelajakka ketmaydi.
 * Paket ichidagi oraliqlar saqlanadi — anti-cheat ritm tahlili shu oraliqlardan foydalanadi.
 */
export interface KeyTimingInput {
  /** Server qabul qilgan vaqt (jang soati, ms). */
  recvMs: number;
  /** Mijoz `t` qiymatlari (paket tartibida). */
  clientTs: readonly number[];
  /** Shu o‘yinchidan oxirgi qabul qilingan kirish vaqti (jang soati). */
  lastMs: number;
  /** Jang holatidagi `nowMs` (core monotonligi uchun). */
  stateNowMs: number;
  maxBackdateMs?: number;
}

export function mapKeyTimes({ recvMs, clientTs, lastMs, stateNowMs, maxBackdateMs = 300 }: KeyTimingInput): number[] {
  if (clientTs.length === 0) return [];
  // Mijoz soati orqaga ketsa (buzilgan/soxta) — o‘sib boruvchi maksimum olinadi (oraliq 0).
  const mono: number[] = [];
  for (const c of clientTs) mono.push(Math.max(c, mono.length ? mono[mono.length - 1]! : c));
  const lastClient = mono[mono.length - 1]!;
  const floor = Math.max(lastMs, stateNowMs, recvMs - maxBackdateMs);
  const out: number[] = [];
  let prev = floor;
  for (const c of mono) {
    let t = Math.round(recvMs - (lastClient - c));
    if (t < prev) t = prev;
    if (t > recvMs) t = recvMs;
    out.push(t);
    prev = t;
  }
  return out;
}
