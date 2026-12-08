/**
 * Juftlashtirish navbati — sof funksiyalar (Redis/serverdagi navbat ustida
 * chaqiriladi). Vaqt faqat `nowMs` orqali keladi, natija deterministik.
 */

import { recommendBotLevel, type BotLevel } from './botLevel.js';
import { DEFAULT_MATCHMAKING_CONFIG, type MatchmakingConfig } from './config.js';
import { checkPair, type PairRejectReason } from './constraints.js';
import { resolvePool, type PoolIneligibleReason } from './pools.js';
import type { PlayerId, PlayerProfile, PoolScope, SkillRecord } from './types.js';

export interface QueueEntry {
  playerId: PlayerId;
  record: SkillRecord;
  profile: PlayerProfile;
  scope: PoolScope;
  poolKey: string;
  enqueuedAtMs: number;
  /** Bot taklif qilingan vaqt (`null` — hali yo‘q). Taklifdan keyin ham odam qidirish davom etadi. */
  botOfferedAtMs: number | null;
}

export interface QueueState {
  entries: QueueEntry[];
}

export interface MatchProposal {
  poolKey: string;
  players: [PlayerId, PlayerId];
  mb: [number, number];
  /** Birinchi o‘yinchining kutilgan natijasi. */
  expected: number;
  diff: number;
  window: number;
  waitedMs: [number, number];
  createdAtMs: number;
}

export type BotOfferReason = 'timeout' | PoolIneligibleReason;

export interface BotOffer {
  playerId: PlayerId;
  level: BotLevel;
  reason: BotOfferReason;
  waitedMs: number;
}

export interface EnqueueRequest {
  record: SkillRecord;
  profile: PlayerProfile;
  scope?: PoolScope;
  nowMs: number;
}

export type EnqueueResult =
  | { status: 'queued'; state: QueueState; poolKey: string }
  | { status: 'already_queued'; state: QueueState }
  /** Odamlar hovuziga kira olmaydi — darhol bot taklifi. */
  | { status: 'bot_only'; state: QueueState; offer: BotOffer };

export function createQueue(): QueueState {
  return { entries: [] };
}

export function enqueue(state: QueueState, req: EnqueueRequest, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): EnqueueResult {
  const id = req.record.playerId;
  if (state.entries.some((e) => e.playerId === id)) return { status: 'already_queued', state };
  const scope = req.scope ?? { kind: 'public' };
  const pool = resolvePool(req.profile, scope, cfg);
  if (!pool.ok) {
    return {
      status: 'bot_only',
      state,
      offer: { playerId: id, level: recommendBotLevel(req.record, req.profile.ageGroup, cfg), reason: pool.reason, waitedMs: 0 },
    };
  }
  const entry: QueueEntry = {
    playerId: id,
    record: req.record,
    profile: req.profile,
    scope,
    poolKey: pool.poolKey,
    enqueuedAtMs: req.nowMs,
    botOfferedAtMs: null,
  };
  return { status: 'queued', state: { entries: [...state.entries, entry] }, poolKey: pool.poolKey };
}

export function dequeue(state: QueueState, playerId: PlayerId): QueueState {
  return { entries: state.entries.filter((e) => e.playerId !== playerId) };
}

export interface TickResult {
  state: QueueState;
  matches: MatchProposal[];
  botOffers: BotOffer[];
}

/**
 * Navbatni bir marta aylanib chiqadi:
 * 1. Eng uzoq kutganlardan boshlab har biriga eng yaqin MB li mos raqib
 *    (teng bo‘lsa — uzoqroq kutgani, keyin id) tanlanadi.
 * 2. Juftlanganlar navbatdan chiqariladi.
 * 3. `botOfferAfterMs` dan ko‘p kutgan va hali taklif olmaganlarga bot taklif qilinadi.
 */
export function tickQueue(state: QueueState, nowMs: number, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): TickResult {
  const order = [...state.entries].sort((x, y) => x.enqueuedAtMs - y.enqueuedAtMs || cmp(x.playerId, y.playerId));
  const taken = new Set<PlayerId>();
  const matches: MatchProposal[] = [];

  for (const a of order) {
    if (taken.has(a.playerId)) continue;
    let best: { b: QueueEntry; diff: number; expected: number; window: number; mbA: number; mbB: number } | null = null;
    for (const b of order) {
      if (b === a || taken.has(b.playerId)) continue;
      const c = checkPair(side(a, nowMs), side(b, nowMs), cfg);
      if (!c.ok) continue;
      if (!best || c.diff < best.diff) best = { b, diff: c.diff, expected: c.expectedA, window: c.window, mbA: c.mbA, mbB: c.mbB };
    }
    if (best) {
      taken.add(a.playerId);
      taken.add(best.b.playerId);
      matches.push({
        poolKey: a.poolKey,
        players: [a.playerId, best.b.playerId],
        mb: [best.mbA, best.mbB],
        expected: best.expected,
        diff: best.diff,
        window: best.window,
        waitedMs: [nowMs - a.enqueuedAtMs, nowMs - best.b.enqueuedAtMs],
        createdAtMs: nowMs,
      });
    }
  }

  const botOffers: BotOffer[] = [];
  const entries: QueueEntry[] = [];
  for (const e of state.entries) {
    if (taken.has(e.playerId)) continue;
    const waited = nowMs - e.enqueuedAtMs;
    if (e.botOfferedAtMs === null && waited >= cfg.matching.botOfferAfterMs) {
      botOffers.push({ playerId: e.playerId, level: recommendBotLevel(e.record, e.profile.ageGroup, cfg), reason: 'timeout', waitedMs: waited });
      entries.push({ ...e, botOfferedAtMs: nowMs });
    } else {
      entries.push(e);
    }
  }
  return { state: { entries }, matches, botOffers };
}

/** Diagnostika: nega bu ikki o‘yinchi hozir juftlanmaydi. */
export function explainPair(state: QueueState, a: PlayerId, b: PlayerId, nowMs: number, cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG): PairRejectReason | 'ok' | 'not_queued' {
  const ea = state.entries.find((e) => e.playerId === a);
  const eb = state.entries.find((e) => e.playerId === b);
  if (!ea || !eb) return 'not_queued';
  const c = checkPair(side(ea, nowMs), side(eb, nowMs), cfg);
  return c.ok ? 'ok' : c.reason;
}

function side(e: QueueEntry, nowMs: number) {
  return { record: e.record, poolKey: e.poolKey, waitedMs: nowMs - e.enqueuedAtMs };
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Holatni ichida saqlovchi qulay o‘ram (server xizmati uchun). */
export class Matchmaker {
  private state: QueueState = createQueue();
  constructor(private readonly cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG) {}

  enqueue(req: EnqueueRequest): EnqueueResult {
    const r = enqueue(this.state, req, this.cfg);
    this.state = r.state;
    return r;
  }

  dequeue(playerId: PlayerId): void {
    this.state = dequeue(this.state, playerId);
  }

  tick(nowMs: number): Omit<TickResult, 'state'> {
    const r = tickQueue(this.state, nowMs, this.cfg);
    this.state = r.state;
    return { matches: r.matches, botOffers: r.botOffers };
  }

  get size(): number {
    return this.state.entries.length;
  }

  snapshot(): QueueState {
    return structuredClone(this.state);
  }
}
