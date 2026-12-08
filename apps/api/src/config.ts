/** Muhit o‘zgaruvchilari → typed config. */

import { flagsFromEnv, type Flags } from './flags.js';
export interface AppConfig {
  port: number;
  host: string;
  databaseUrl: string;
  redisUrl: string;
  jwtSecret: string;
  /** Redis kalitlari prefiksi (testlarda har bir ishga tushirish uchun alohida). */
  redisPrefix: string;
  /** Instans identifikatori (bir nechta API instansi Redis orqali ishlaydi). */
  instanceId: string;
  /** Jang oldidan sanoq (ping o‘lchanadi), ms. */
  countdownMs: number;
  /** Ping shu qiymatdan katta bo‘lsa ogohlantirish. */
  pingWarnMs: number;
  /** Juftlashtirish navbati aylanishi, ms. */
  matchmakingTickMs: number;
  /** Jang taymerlari (TICK) uchun server sikli, ms. */
  battleLoopMs: number;
  /** Rivojlanish rejimi: ota-ona tasdig‘i tokeni javobda qaytariladi (email yuborish o‘rniga). */
  devExposeConsentToken: boolean;
  corsOrigin: string | boolean;
  /** Rate-limit chegaralari ko‘paytiruvchisi (1 = standart). */
  rateLimitScale: number;
  logLevel: string;
  /**
   * Fastify `trustProxy`: X-Forwarded-For ga ishonish. STANDART: false — aks holda har kim
   * sarlavhani soxtalashtirib IP bo‘yicha rate-limitni chetlab o‘tadi. Load balancer orqasida
   * `TRUST_PROXY=1` (hop soni) yoki CIDR ro‘yxati (`10.0.0.0/8,172.16.0.0/12`).
   */
  trustProxy: boolean | number | string;
  /** `GET /metrics` uchun Bearer token. Bo‘sh — production da /metrics yopiq, dev da ochiq. */
  metricsToken: string;
  /** Node/proses standart metrikalari (CPU, xotira, event loop lag). */
  defaultMetrics: boolean;
  /** SIGTERM dan keyin to‘liq yopilishni kutish chegarasi (ms). */
  shutdownTimeoutMs: number;
  /** Fon tozalash: typing_events saqlash muddati (kun). 0 — o‘chiq. */
  typingEventsRetentionDays: number;
  /** Ishga tushishda migratsiya + seed (FX-04). `MIGRATE_ON_BOOT`, standart: dev da 1, production da 0. */
  migrateOnBoot: boolean;
  /**
   * FX-06: bolalarning o‘zi ro‘yxatdan o‘tishi (ota-ona emaili bilan). Pochta xizmati ulanmaguncha
   * production’da yopiq (`REGISTRATION_KIDS_ENABLED`, standart: dev 1, production 0). Ota-ona o‘z
   * hisobidan bola hisobini ochishi (`POST /parent/children`) bunga bog‘liq emas.
   */
  registrationKidsEnabled: boolean;
  /** FX-11: feature flag’larning env standarti (Redis `cfg:*` ustidan yozadi). */
  flagDefaults: Flags;
  isProduction: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, overrides: Partial<AppConfig> = {}): AppConfig {
  const isProd = env.NODE_ENV === 'production';
  const jwtSecret = env.JWT_SECRET ?? (isProd ? '' : 'dev-only-secret-change-me-please-32b');
  if (isProd && jwtSecret.length < 32) throw new Error('JWT_SECRET kamida 32 belgi bo‘lishi kerak (production).');
  if (isProd && env.DEV_EXPOSE_CONSENT_TOKEN === '1') throw new Error('DEV_EXPOSE_CONSENT_TOKEN=1 production da taqiqlangan (bola hisobini ota-onasiz tasdiqlash mumkin bo‘lib qoladi).');
  return {
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? '0.0.0.0',
    databaseUrl: env.DATABASE_URL ?? 'postgres://teztype:teztype@localhost:5432/teztype',
    redisUrl: env.REDIS_URL ?? 'redis://localhost:6379',
    jwtSecret,
    redisPrefix: env.REDIS_PREFIX ?? 'tt:',
    instanceId: env.INSTANCE_ID ?? `api-${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
    countdownMs: Number(env.COUNTDOWN_MS ?? 3000),
    pingWarnMs: Number(env.PING_WARN_MS ?? 250),
    matchmakingTickMs: Number(env.MATCHMAKING_TICK_MS ?? 1000),
    battleLoopMs: Number(env.BATTLE_LOOP_MS ?? 50),
    devExposeConsentToken: env.DEV_EXPOSE_CONSENT_TOKEN ? env.DEV_EXPOSE_CONSENT_TOKEN === '1' : !isProd,
    corsOrigin: env.CORS_ORIGIN ?? (isProd ? false : true),
    rateLimitScale: Number(env.RATE_LIMIT_SCALE ?? 1),
    logLevel: env.LOG_LEVEL ?? (isProd ? 'info' : 'warn'),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    metricsToken: env.METRICS_TOKEN ?? '',
    defaultMetrics: env.DEFAULT_METRICS ? env.DEFAULT_METRICS === '1' : isProd,
    shutdownTimeoutMs: Number(env.SHUTDOWN_TIMEOUT_MS ?? 10_000),
    migrateOnBoot: env.MIGRATE_ON_BOOT ? env.MIGRATE_ON_BOOT === '1' : !isProd,
    registrationKidsEnabled: env.REGISTRATION_KIDS_ENABLED ? env.REGISTRATION_KIDS_ENABLED === '1' : !isProd,
    flagDefaults: flagsFromEnv(env, !isProd),
    typingEventsRetentionDays: Number(env.TYPING_EVENTS_RETENTION_DAYS ?? 30),
    isProduction: isProd,
    ...overrides,
  };
}

export function parseTrustProxy(v: string | undefined): boolean | number | string {
  if (v === undefined || v === '' || v === '0' || v === 'false') return false;
  if (v === 'true') return true;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}
