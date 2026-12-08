/**
 * Ilovani yig‘ish: Fastify (REST + WebSocket), PostgreSQL, Redis, xizmatlar.
 * `buildApp()` testlarda ham ishlatiladi (soat, config almashtiriladi).
 */
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import { TokenService } from './auth/tokens.js';
import { BattleManager } from './battle/manager.js';
import { ResultService } from './battle/results.js';
import { systemClock, type Clock } from './clock.js';
import { loadConfig, type AppConfig } from './config.js';
import { FeatureFlags } from './flags.js';
import type { AppContext } from './context.js';
import { migrate } from './db/migrate.js';
import { createPool } from './db/pool.js';
import { seed } from './db/seed.js';
import { authRoutes } from './http/auth.routes.js';
import { HttpError } from './http/common.js';
import { friendRoutes } from './http/friends.routes.js';
import { meRoutes } from './http/me.routes.js';
import { moderationRoutes } from './http/moderation.routes.js';
import { parentRoutes } from './http/parent.routes.js';
import { roomRoutes } from './http/rooms.routes.js';
import { MatchmakingService } from './matchmaking/service.js';
import { createMetrics } from './obs/metrics.js';
import { Maintenance } from './db/maintenance.js';
import { Bus } from './redis/bus.js';
import { createRedis, watchRedisErrors } from './redis/client.js';
import { RedisKeys } from './redis/keys.js';
import { RateLimiter, rateRules } from './redis/rateLimit.js';
import { Gateway } from './ws/gateway.js';

export interface BuildOptions {
  config?: Partial<AppConfig>;
  clock?: Clock;
  /** Ishga tushganda migratsiya va seed (standart: `cfg.migrateOnBoot`, ya’ni `MIGRATE_ON_BOOT`). */
  migrate?: boolean;
  /** Fon sikllari (jang, navbat). Testlarda navbatni qo‘lda aylantirish uchun o‘chiriladi. */
  loops?: { battles?: boolean; matchmaking?: boolean; maintenance?: boolean };
}

export interface App {
  http: FastifyInstance;
  ctx: AppContext;
  gateway: Gateway;
  close(): Promise<void>;
  /** Readiness ni 503 ga o‘tkazadi (SIGTERM: avval drain, keyin close). */
  drain(): void;
  maintenance: Maintenance;
}

export async function buildApp(opts: BuildOptions = {}): Promise<App> {
  const cfg = loadConfig(process.env, opts.config);
  const http = Fastify({
    logger: {
      level: cfg.logLevel,
      base: { service: 'teztype-api', instance: cfg.instanceId },
      // Token va parollar logga tushmasin.
      redact: { paths: ['req.headers.authorization', 'password', '*.password', 'token', '*.token'], censor: '[yashirilgan]' },
    },
    bodyLimit: 64 * 1024,
    trustProxy: typeof cfg.trustProxy === 'number' ? (_addr: string, hop: number) => hop < (cfg.trustProxy as number) : cfg.trustProxy,
  });
  const db = createPool(cfg.databaseUrl);
  const redis = createRedis(cfg.redisUrl);
  const redisSub = createRedis(cfg.redisUrl);
  const keys = new RedisKeys(cfg.redisPrefix);
  const clock = opts.clock ?? systemClock;

  const ctx = { cfg, db, redis, redisSub, keys, clock, log: http.log, metrics: createMetrics({ defaultMetrics: cfg.defaultMetrics }) } as AppContext;
  ctx.flags = new FeatureFlags(redis, keys, { ...cfg.flagDefaults, registration_kids: cfg.registrationKidsEnabled }, (name, value) =>
    http.log.warn({ evt: 'flag.changed', flag: name, value }, `feature flag ${name} = ${value ? 1 : 0}`),
  );
  for (const [r, client] of [[redis, 'main'], [redisSub, 'sub']] as const) {
    watchRedisErrors(r, client, (err, first) => {
      ctx.metrics.redisErrors.inc({ client });
      if (first) http.log.warn({ evt: 'redis.error', client, err: err.message }, 'redis connection error');
    });
  }
  ctx.bus = new Bus(redis, redisSub, keys);
  ctx.rate = new RateLimiter(redis, keys, clock);
  ctx.rules = rateRules(cfg.rateLimitScale);
  ctx.tokens = new TokenService(cfg.jwtSecret);
  ctx.results = new ResultService(ctx);
  ctx.battles = new BattleManager(ctx);
  ctx.mm = new MatchmakingService(ctx);
  const gateway = new Gateway(ctx);

  if (opts.migrate ?? cfg.migrateOnBoot) {
    await migrate(db);
    await seed(db);
  }

  await http.register(cors, { origin: cfg.corsOrigin });
  await http.register(websocket, { options: { maxPayload: 16 * 1024 } });

  http.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.status).send({ error: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) });
    }
    const e = err as { statusCode?: number; message: string };
    if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ error: 'bad_request', message: e.message });
    http.log.error({ err }, 'request failed');
    return reply.code(500).send({ error: 'internal', message: 'Server xatosi.' });
  });

  // Xavfsizlik sarlavhalari: API faqat JSON qaytaradi — brauzer uni sahifa sifatida ko‘rsatmasin,
  // iframe ga joylanmasin, token/shaxsiy javoblar keshlanmasin.
  http.addHook('onSend', async (_req, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('content-security-policy', "default-src 'none'; frame-ancestors 'none'");
    reply.header('cross-origin-resource-policy', 'same-site');
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    if (cfg.isProduction) reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains');
    return payload;
  });

  // REST metrikalari (marshrut shabloni bo‘yicha — kardinallik past).
  http.addHook('onResponse', async (req, reply) => {
    const route = req.routeOptions.url ?? 'unknown';
    if (route === '/ws' || route === '/metrics') return;
    ctx.metrics.httpRequests.inc({ route, status: String(reply.statusCode) });
    ctx.metrics.httpDuration.observe({ route }, reply.elapsedTime / 1000);
  });

  // Umumiy REST rate-limit (Redis, IP bo‘yicha). WS ulanishlari ham IP bo‘yicha cheklanadi.
  http.addHook('onRequest', async (req, reply) => {
    if (req.url.startsWith('/health') || req.url === '/metrics') return;
    if (req.url.startsWith('/ws')) {
      const r = await ctx.rate.hit(ctx.rules.wsConnect, req.ip);
      if (!r.allowed) {
        ctx.metrics.wsRejected.inc({ reason: 'connect_rate' });
        reply.header('retry-after', Math.ceil(r.resetMs / 1000));
        return reply.code(429).send({ error: 'rate_limited', message: 'Juda koʻp ulanish.' });
      }
      return;
    }
    const r = await ctx.rate.hit(ctx.rules.rest, req.ip);
    if (!r.allowed) {
      reply.header('retry-after', Math.ceil(r.resetMs / 1000));
      return reply.code(429).send({ error: 'rate_limited', message: 'Juda koʻp soʻrov.' });
    }
  });

  let draining = false;
  /** Liveness: jarayon tirik (DB/Redis ga bog‘liq emas — k8s qayta ishga tushirmasin). */
  http.get('/health/live', async () => ({ ok: true }));
  /** Readiness: DB + Redis; to‘xtash boshlanganda 503 (load balancer yangi ulanish yubormasin). */
  http.get('/health', async (_req, reply) => {
    if (draining) return reply.code(503).send({ ok: false, draining: true });
    await db.query('SELECT 1');
    await redis.ping();
    return { ok: true, instance: cfg.instanceId, battles: ctx.battles.localCount, connections: gateway.connections };
  });
  http.get('/metrics', async (req, reply) => {
    const h = req.headers.authorization;
    const open = !cfg.metricsToken && !cfg.isProduction;
    if (!open && (!cfg.metricsToken || h !== `Bearer ${cfg.metricsToken}`)) return reply.code(401).send({ error: 'unauthorized', message: 'METRICS_TOKEN kerak.' });
    ctx.metrics.battlesActive.set(ctx.battles.localCount);
    ctx.metrics.wsConnections.set(gateway.connections);
    reply.header('content-type', ctx.metrics.registry.contentType);
    return ctx.metrics.registry.metrics();
  });
  http.get('/ws', { websocket: true }, (socket, req) => gateway.accept(socket, req.ip));

  authRoutes(http, ctx);
  meRoutes(http, ctx);
  roomRoutes(http, ctx);
  parentRoutes(http, ctx);
  moderationRoutes(http, ctx);
  friendRoutes(http, ctx);

  await ctx.flags.refresh().catch((err) => http.log.warn({ err, evt: 'flag.refresh_failed' }, 'feature flags: using env defaults'));
  ctx.flags.start();

  const maintenance = new Maintenance(ctx);
  if (opts.loops?.battles !== false) {
    // Oldingi ishga tushirishdan qolgan janglar: snapshot bo‘lsa — tiklanadi, bo‘lmasa — bekor qilinadi.
    await ctx.battles.recoverOnStartup().catch((err) => http.log.error({ err }, 'startup recovery failed'));
    ctx.battles.start();
  }
  if (opts.loops?.matchmaking !== false) ctx.mm.start();
  if (opts.loops?.maintenance !== false && opts.loops?.battles !== false) maintenance.start();

  return {
    http,
    ctx,
    gateway,
    maintenance,
    drain() {
      draining = true;
    },
    async close() {
      draining = true;
      maintenance.stop();
      ctx.flags.stop();
      gateway.closeAll();
      await ctx.mm.stop();
      await ctx.battles.stop();
      await http.close();
      await db.end();
      redis.disconnect();
      redisSub.disconnect();
    },
  };
}
