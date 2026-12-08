/**
 * Feature flag’lar (FX-11): rollback va hodisalarda kodni qaytarmasdan funksiyani 1 daqiqada yopish.
 *
 * Standart qiymat env’dan (`ARENA_PUBLIC_ENABLED` va h.k., `1`/`0`). Ustidan Redis `cfg:<nom>` kaliti
 * (`'1'` yoki `'0'`) yozadi — barcha instanslar uni `FLAG_REFRESH_MS` ichida (≤ 5 s) o‘qiydi,
 * qayta ishga tushirish kerak emas. Kalit o‘chirilsa — env qiymatiga qaytadi.
 *
 *   redis-cli SET tt:cfg:rated 0      # yangi janglar reytingsiz
 *   redis-cli DEL tt:cfg:rated        # env standartiga qaytarish
 *
 * Redis o‘qib bo‘lmasa oxirgi ma’lum qiymatlar saqlanadi.
 */
import type { Redis } from 'ioredis';
import type { RedisKeys } from './redis/keys.js';

export const FLAG_NAMES = ['arena_public', 'arena_public_kids', 'rated', 'registration_kids', 'anticheat_hard_flag'] as const;
export type FlagName = (typeof FLAG_NAMES)[number];
export type Flags = Record<FlagName, boolean>;

/** Barcha instanslar yangi qiymatni shu vaqt ichida ko‘radi (talab: ≤ 5 s). */
export const FLAG_REFRESH_MS = 2_000;

const ENV_NAMES: Record<FlagName, string> = {
  arena_public: 'ARENA_PUBLIC_ENABLED',
  arena_public_kids: 'ARENA_PUBLIC_KIDS_ENABLED',
  rated: 'RATED_ENABLED',
  registration_kids: 'REGISTRATION_KIDS_ENABLED',
  anticheat_hard_flag: 'ANTICHEAT_HARD_FLAG_ENABLED',
};

/** Env’dan standart qiymatlar. `registration_kids` ning standarti tashqaridan beriladi (dev 1, production 0). */
export function flagsFromEnv(env: NodeJS.ProcessEnv, registrationKidsDefault: boolean): Flags {
  const out = {} as Flags;
  for (const n of FLAG_NAMES) {
    const v = env[ENV_NAMES[n]];
    out[n] = v === undefined || v === '' ? (n === 'registration_kids' ? registrationKidsDefault : true) : v === '1';
  }
  return out;
}

export class FeatureFlags {
  private values: Flags;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly redis: Redis,
    private readonly keys: RedisKeys,
    private readonly defaults: Flags,
    private readonly onChange: (name: FlagName, value: boolean) => void = () => {},
  ) {
    this.values = { ...defaults };
  }

  get(name: FlagName): boolean {
    return this.values[name];
  }

  all(): Flags {
    return { ...this.values };
  }

  /** Redis’dan qayta o‘qish. Xato bo‘lsa oxirgi qiymatlar qoladi. */
  async refresh(): Promise<void> {
    const raw = await this.redis.mget(...FLAG_NAMES.map((n) => this.keys.cfg(n)));
    FLAG_NAMES.forEach((n, i) => {
      const r = raw[i];
      const next = r === '1' ? true : r === '0' ? false : this.defaults[n];
      if (next !== this.values[n]) {
        this.values[n] = next;
        this.onChange(n, next);
      }
    });
  }

  start(intervalMs = FLAG_REFRESH_MS): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.refresh().catch(() => {}), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
