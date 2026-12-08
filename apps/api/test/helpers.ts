import { inject } from 'vitest';
import { generateBalancedDeck, getDefaultLexicon } from '@teztype/dictionary';
import { TezTypeClient, type ServerMessageOf } from '@teztype/protocol';
import type { TypingEvent } from '@teztype/core';
import { buildApp, type App, type BuildOptions } from '../src/app.js';
import type { Clock } from '../src/clock.js';

let uniq = 0;
export function nick(prefix = 'u'): string {
  const letters = 'abcdefghjkmnprstuvxyz';
  let s = prefix;
  for (let i = 0; i < 8; i++) s += letters[Math.floor(Math.random() * letters.length)];
  return `${s}_${(uniq++).toString(36)}`;
}

export interface TestApp {
  app: App;
  base: string;
  wsUrl: string;
  close(): Promise<void>;
}

export async function startApp(opts: BuildOptions & { clock?: Clock } = {}): Promise<TestApp> {
  const app = await buildApp({
    ...opts,
    config: {
      databaseUrl: inject('databaseUrl'),
      redisUrl: inject('redisUrl'),
      redisPrefix: `tt:test:${Math.random().toString(36).slice(2, 8)}:`,
      jwtSecret: 'test-secret-test-secret-test-secret!',
      countdownMs: 300,
      battleLoopMs: 10,
      matchmakingTickMs: 1_000_000,
      logLevel: process.env.TEST_LOG ?? 'silent',
      rateLimitScale: 100,
      devExposeConsentToken: true,
      ...opts.config,
    },
    loops: { matchmaking: false, ...opts.loops },
  });
  await app.http.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.http.server.address() as { port: number };
  return {
    app,
    base: `http://127.0.0.1:${addr.port}`,
    wsUrl: `ws://127.0.0.1:${addr.port}/ws`,
    close: () => app.close(),
  };
}

export async function api<T = any>(t: TestApp, method: string, path: string, body?: unknown, token?: string): Promise<{ status: number; body: T }> {
  const res = await fetch(t.base + path, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

export interface TestUser {
  id: string;
  nickname: string;
  token: string;
}

export async function registerUser(t: TestApp, ageGroup: 'teen' | 'pro' = 'pro', role: 'student' | 'teacher' | 'parent' = 'student'): Promise<TestUser> {
  const nickname = nick(role[0]);
  const r = await api(t, 'POST', '/auth/register', {
    nickname,
    password: 'parol12345',
    ageGroup,
    role,
    ...(role !== 'student' ? { email: `${nickname}@example.test` } : {}),
  });
  if (r.status !== 201) throw new Error(`register failed: ${JSON.stringify(r.body)}`);
  return { id: r.body.user.id, nickname, token: r.body.token };
}

/** Foydalanuvchi uchun lug‘atdan yaroqli 5 ta jon so‘zini saqlaydi (kanonik shakl qaytariladi). */
export async function setLifeWords(t: TestApp, u: TestUser, ageGroup: 'kids' | 'teen' | 'pro' = 'pro', seed = u.id): Promise<string[]> {
  const deck = generateBalancedDeck(`test:${seed}`, { ageGroup, lexicon: getDefaultLexicon() });
  const r = await api(t, 'PUT', '/me/life-words', { words: deck.words }, u.token);
  if (r.status !== 200) throw new Error(`life words failed: ${JSON.stringify(r.body)}`);
  return deck.words;
}

export async function connect(t: TestApp, u: TestUser, batchMs = 30): Promise<TezTypeClient> {
  const c = new TezTypeClient({ url: t.wsUrl, token: u.token, batchMs });
  await c.connect();
  return c;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Kutish: shart bajarilguncha (real vaqt). */
export async function until(pred: () => boolean | Promise<boolean>, timeoutMs = 5000, stepMs = 10): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await pred()) return;
    await sleep(stepMs);
  }
  throw new Error('until: timeout');
}

export function eventsOf(c: TezTypeClient, matchId: string): TypingEvent[] {
  return c.log.flatMap((m) => (m.type === 'BATTLE_EVENTS' && m.matchId === matchId ? m.events : []));
}

/**
 * «Odam» kabi yozish: har tugma orasida tasodifiy `minMs..maxMs` (real vaqt), mijoz soati `performance.now()`.
 * Paketlar `batchMs` da yuboriladi.
 */
export async function humanType(c: TezTypeClient, matchId: string, text: string, minMs = 55, maxMs = 120): Promise<void> {
  for (const ch of text) {
    c.key(matchId, ch);
    await sleep(minMs + Math.random() * (maxMs - minMs));
  }
  c.flush();
}

export type BattleStart = ServerMessageOf<'BATTLE_START'>;
