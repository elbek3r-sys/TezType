import type { Redis } from 'ioredis';
import type { Clock } from '../clock.js';
import type { RedisKeys } from './keys.js';

export interface RateRule {
  bucket: string;
  limit: number;
  windowMs: number;
}

/** Redis da qat’iy oynali hisoblagich (INCR + PEXPIRE). Bir nechta instans uchun umumiy. */
export class RateLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly keys: RedisKeys,
    private readonly clock: Clock,
  ) {}

  async hit(rule: RateRule, id: string, cost = 1): Promise<{ allowed: boolean; count: number; resetMs: number }> {
    const window = Math.floor(this.clock.now() / rule.windowMs);
    const key = this.keys.rateLimit(rule.bucket, id, window);
    const [[, count]] = (await this.redis.multi().incrby(key, cost).pexpire(key, rule.windowMs * 2).exec()) as [[unknown, number]];
    return { allowed: count <= rule.limit, count, resetMs: (window + 1) * rule.windowMs - this.clock.now() };
  }
}

/** Standart qoidalar. `rateRules(scale)` — testlar/yuklama sinovi uchun chegaralarni ko‘paytirish. */
export const RATE_RULES = {
  /** REST umumiy: IP bo‘yicha 120/daqiqa */
  rest: { bucket: 'rest', limit: 120, windowMs: 60_000 },
  /** Ro‘yxatdan o‘tish/kirish: IP bo‘yicha 10/daqiqa (parol tanlash hujumi) */
  auth: { bucket: 'auth', limit: 10, windowMs: 60_000 },
  /** Kirish: bitta login bo‘yicha 10 ta / 15 daqiqa — ko‘p IP dan bitta hisobga parol tanlashni to‘xtatadi. */
  loginAccount: { bucket: 'login', limit: 10, windowMs: 15 * 60_000 },
  /** Xonaga qo‘shilish: foydalanuvchi bo‘yicha 20 ta / 10 daqiqa (6 belgili kodni tanlab topishga qarshi). */
  roomJoin: { bucket: 'roomjoin', limit: 20, windowMs: 10 * 60_000 },
  /** WS xabarlari: foydalanuvchi bo‘yicha 40/sekund (50–100 ms paketlar ≈ 10–20/s) */
  wsMessages: { bucket: 'wsmsg', limit: 40, windowMs: 1000 },
  /** WS ulanish (upgrade): IP bo‘yicha 30/daqiqa (ulanish bo‘roni, HELLO tanlash) */
  wsConnect: { bucket: 'wsconn', limit: 30, windowMs: 60_000 },
  /** Emotsiya: 1 ta / 3 s */
  emote: { bucket: 'emote', limit: 1, windowMs: 3000 },
  /** Shikoyat: 10 ta / soat */
  report: { bucket: 'report', limit: 10, windowMs: 3_600_000 },
  /** Xona yaratish: 10 ta / soat */
  room: { bucket: 'room', limit: 10, windowMs: 3_600_000 },
} satisfies Record<string, RateRule>;

export type RateRules = typeof RATE_RULES;

export function rateRules(scale = 1): RateRules {
  const out = {} as Record<string, RateRule>;
  for (const [k, r] of Object.entries(RATE_RULES)) out[k] = { ...r, limit: Math.max(1, Math.round(r.limit * scale)) };
  return out as RateRules;
}
