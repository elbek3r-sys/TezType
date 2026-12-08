/**
 * TezType WebSocket protokoli (server-authoritative).
 *
 * Mijoz faqat NIYATLARNI yuboradi: tugmalar (KEYS), rejim almashtirish
 * (MODE_SWITCH), nishon tanlash (SELECT_TARGET). Haqiqiy holat serverda
 * `@teztype/core` orqali hisoblanadi va hodisalar (KEY_CHECK, SHADOW_UPDATE,
 * LAYER_CHANGE, WORD_LOST, BATTLE_END, …) ikkala o‘yinchiga yuboriladi.
 *
 * Har bir xabar — bitta JSON obyekt, `type` maydoni bilan.
 */
import { z } from 'zod';
import type { BattleResult, BattleState, Mode, TypingEvent } from '@teztype/core';

export const PROTOCOL_VERSION = 1;

/** Oldindan belgilangan emotsiyalar/iboralar. Erkin matnli chat yo‘q (hujjat 7.2). */
export const EMOTES = {
  salom: 'Salom!',
  omad: 'Omad!',
  zor: 'Zoʻr!',
  rahmat: 'Rahmat!',
  yaxshi_oyin: 'Yaxshi oʻyin!',
  voy: 'Voy!',
  kulgu: '😄',
  olov: '🔥',
} as const;
export type EmoteId = keyof typeof EMOTES;
export const EMOTE_IDS = Object.keys(EMOTES) as [EmoteId, ...EmoteId[]];

/** Bir paketdagi tugmalar chegarasi (50–100 ms paketda odam 1–3 ta tugma bosadi). */
export const MAX_KEYS_PER_PACKET = 32;

// ───────────────────────────── mijoz → server ─────────────────────────────

const matchId = z.string().min(1).max(64);
/** Mijozning monoton soati (performance.now()), ms. Faqat paket ichidagi oraliqlar uchun ishlatiladi. */
const clientT = z.number().finite().nonnegative().max(1e12);

export const KeyStroke = z.object({
  /** Aynan bitta belgi. Bir nechta belgi = joylashtirish (paste) va rad etiladi. */
  k: z.string().min(1).max(16),
  t: clientT,
});

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('HELLO'), token: z.string().min(10).max(4096), protocol: z.number().int().optional() }),
  z.object({ type: z.literal('PONG'), nonce: z.string().max(64) }),
  z.object({ type: z.literal('QUEUE_JOIN'), arena: z.literal('public') }),
  z.object({ type: z.literal('QUEUE_LEAVE') }),
  /** Bot bilan jang: taklifni qabul qilish yoki to‘g‘ridan-to‘g‘ri Bot Arena. */
  z.object({ type: z.literal('BOT_BATTLE'), level: z.number().int().min(1).max(6).optional() }),
  z.object({
    type: z.literal('KEYS'),
    matchId,
    /** Paket tartib raqami (ACK uchun). */
    seq: z.number().int().nonnegative(),
    keys: z.array(KeyStroke).min(1).max(MAX_KEYS_PER_PACKET),
    /** Brauzer `event.isTrusted === false` bo‘lgan (sintetik) hodisalar soni. */
    untrusted: z.number().int().nonnegative().max(10_000).optional(),
  }),
  z.object({ type: z.literal('MODE_SWITCH'), matchId, mode: z.enum(['attack', 'restore']).optional(), t: clientT }),
  z.object({ type: z.literal('SELECT_TARGET'), matchId, wordIndex: z.number().int().min(0).max(9), t: clientT }),
  /** Mijoz `paste`/`drop` hodisasini ushlab qoldi (matn yuborilmaydi). */
  z.object({ type: z.literal('PASTE'), matchId, length: z.number().int().nonnegative().max(100_000) }),
  z.object({ type: z.literal('EMOTE'), matchId, emote: z.enum(EMOTE_IDS) }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;
export type ClientMessageType = ClientMessage['type'];

// ───────────────────────────── server → mijoz ─────────────────────────────

export interface PublicUser {
  id: string;
  nickname: string;
  ageGroup: 'kids' | 'teen' | 'pro';
  role: 'student' | 'teacher' | 'parent' | 'admin';
}

export interface OpponentInfo {
  playerId: string;
  nickname: string;
  isBot: boolean;
  botLevel?: number;
  league?: string;
}

export type ArenaKind = 'bot' | 'friends' | 'class' | 'public';

/**
 * Mijozga ko‘rsatiladigan jang holati. Raqibning ichki urinishi (`attempt`,
 * `parked`) olib tashlangan — mijoz faqat ekranda ko‘rinadigan narsani oladi.
 */
export type BattleView = Omit<BattleState, 'players'> & {
  players: [BattlePlayerView, BattlePlayerView];
};
export type BattlePlayerView = Omit<BattleState['players'][number], 'attempt' | 'parked'> & {
  attempt: BattleState['players'][number]['attempt'] | null;
  parked: BattleState['players'][number]['parked'] | null;
};

export type InputRejectReason =
  | 'paste'
  | 'multi_char'
  | 'rate_limit'
  /** Tugma bosib turilgan (OS auto-repeat): rad etiladi, flag berilmaydi. */
  | 'auto_repeat'
  | 'not_in_battle'
  | 'battle_not_started'
  | 'battle_ended'
  | 'stale_packet';

export type ErrorCode =
  | 'bad_message'
  | 'unauthorized'
  | 'hello_timeout'
  | 'rate_limited'
  | 'kids_public_locked'
  /** FX-11: ommaviy arena feature flag bilan yopilgan. */
  | 'arena_closed'
  | 'account_restricted'
  | 'account_flagged'
  | 'daily_limit_reached'
  | 'already_in_battle'
  | 'already_queued'
  | 'bot_level_not_allowed'
  | 'not_found'
  | 'internal';

export interface RatingChange {
  mbBefore: number;
  mbAfter: number;
  ratingBefore: number;
  ratingAfter: number;
  league: string;
  capped: boolean;
}

export type ServerMessage =
  | { type: 'WELCOME'; protocol: number; user: PublicUser; serverTime: number; activeMatchId: string | null }
  | { type: 'ERROR'; code: ErrorCode; message: string; ref?: string }
  | { type: 'PING'; nonce: string }
  | { type: 'PING_RESULT'; matchId: string; rttMs: number; warning: boolean }
  | { type: 'QUEUE_STATUS'; status: 'queued' | 'left'; poolKey?: string; since?: number }
  | { type: 'BOT_OFFER'; level: number; reason: string; waitedMs: number }
  | {
      type: 'MATCH_FOUND';
      matchId: string;
      arena: ArenaKind;
      you: string;
      opponent: OpponentInfo;
      /** Shuncha ms dan keyin BATTLE_START (ping o‘lchanadi). */
      startsInMs: number;
    }
  | {
      type: 'BATTLE_START';
      matchId: string;
      you: string;
      /** Jang soati (ms) — `events[].t`, `endsAtMs` shu soatda. */
      battleNow: number;
      view: BattleView;
    }
  /** Qayta ulanganda: to‘liq holat. */
  | { type: 'BATTLE_SNAPSHOT'; matchId: string; you: string; battleNow: number; view: BattleView; opponent: OpponentInfo }
  /** `@teztype/core` hodisalari, bitta `step` (yoki bir nechta) natijasi. */
  | { type: 'BATTLE_EVENTS'; matchId: string; events: TypingEvent[] }
  | { type: 'KEYS_ACK'; matchId: string; seq: number; accepted: number; rejected: number }
  | { type: 'INPUT_REJECTED'; matchId: string; reason: InputRejectReason; seq?: number }
  | { type: 'EMOTE'; matchId: string; from: string; emote: EmoteId; text: string }
  | {
      type: 'BATTLE_RESULT';
      matchId: string;
      result: BattleResult;
      /** Faqat Ommaviy Arenada. */
      rating?: RatingChange;
      /** Hisob tekshiruvga yuborildimi (reyting o‘zgarishi to‘xtatilgan). */
      underReview?: boolean;
    }
  | { type: 'MATCH_CANCELLED'; matchId: string; reason: string };

export type ServerMessageType = ServerMessage['type'];
export type ServerMessageOf<T extends ServerMessageType> = Extract<ServerMessage, { type: T }>;

export function parseClientMessage(raw: unknown): { ok: true; msg: ClientMessage } | { ok: false; error: string } {
  const r = ClientMessageSchema.safeParse(raw);
  return r.success ? { ok: true, msg: r.data } : { ok: false, error: r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
}

export type { Mode };
