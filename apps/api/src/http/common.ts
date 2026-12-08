import type { FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { TokenClaims } from '../auth/tokens.js';
import type { AppContext } from '../context.js';
import { getUser, type Role, type UserRow } from '../domain/repo.js';
import type { RateRule } from '../redis/rateLimit.js';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(400, 'bad_request', 'Notoʻgʻri soʻrov.', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  return r.data;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: TokenClaims;
  }
}

/** `Authorization: Bearer <jwt>` → foydalanuvchi (faol bo‘lishi shart). */
export async function requireUser(ctx: AppContext, req: FastifyRequest, roles?: Role[]): Promise<UserRow> {
  const h = req.headers.authorization;
  const token = h?.startsWith('Bearer ') ? h.slice(7) : null;
  const claims = token ? await ctx.tokens.verify(token) : null;
  if (!claims) throw new HttpError(401, 'unauthorized', 'Kirish talab qilinadi.');
  const user = await getUser(ctx.db, claims.sub);
  if (!user || user.status !== 'active') throw new HttpError(401, 'unauthorized', 'Hisob faol emas.');
  if (roles && !roles.includes(user.role)) throw new HttpError(403, 'forbidden', 'Bu amal uchun ruxsat yoʻq.');
  return user;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** URL dagi id UUID bo‘lmasa — 404 (PostgreSQL 22P02 xatosi 500 bo‘lib logni to‘ldirmasin). */
export function requireUuid(id: string, what = 'Obyekt'): string {
  if (!UUID_RE.test(id)) throw new HttpError(404, 'not_found', `${what} topilmadi.`);
  return id;
}

export async function rateLimit(ctx: AppContext, rule: RateRule, id: string, reply?: FastifyReply): Promise<void> {
  const r = await ctx.rate.hit(rule, id);
  if (!r.allowed) {
    reply?.header('retry-after', Math.ceil(r.resetMs / 1000));
    throw new HttpError(429, 'rate_limited', 'Juda koʻp soʻrov. Birozdan keyin urinib koʻring.');
  }
}
