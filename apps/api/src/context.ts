import type { FastifyBaseLogger } from 'fastify';
import type { Redis } from 'ioredis';
import type { TokenService } from './auth/tokens.js';
import type { BattleManager } from './battle/manager.js';
import type { ResultService } from './battle/results.js';
import type { Clock } from './clock.js';
import type { AppConfig } from './config.js';
import type { Db } from './db/pool.js';
import type { FeatureFlags } from './flags.js';
import type { MatchmakingService } from './matchmaking/service.js';
import type { Metrics } from './obs/metrics.js';
import type { Bus } from './redis/bus.js';
import type { RedisKeys } from './redis/keys.js';
import type { RateLimiter, RateRules } from './redis/rateLimit.js';

/** Barcha xizmatlar uchun umumiy kontekst (oddiy DI). */
export interface AppContext {
  cfg: AppConfig;
  db: Db;
  redis: Redis;
  redisSub: Redis;
  keys: RedisKeys;
  bus: Bus;
  clock: Clock;
  rate: RateLimiter;
  rules: RateRules;
  tokens: TokenService;
  log: FastifyBaseLogger;
  battles: BattleManager;
  results: ResultService;
  mm: MatchmakingService;
  metrics: Metrics;
  flags: FeatureFlags;
}
