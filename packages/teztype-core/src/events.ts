/**
 * Typing Event zanjiri (hujjat 8.3):
 * SESSION_START → FIRST_KEY → KEY_CHECK → SHADOW_UPDATE → WORD_DONE / WORD_RESET
 * → MODE_SWITCH → LAYER_CHANGE / WORD_LOST → BATTLE_END
 *
 * Qo‘shimcha xizmat hodisalari: TARGET_SELECT, CONNECTION_CHANGE, INPUT_IGNORED.
 * Har bir hodisada `t` (ms) va `seq` (jang ichidagi tartib raqami) bor.
 */

import type { AgeMode, ArenaType } from './config.js';
import type { BattleResult, Mode, PlayerId } from './types.js';

interface Base {
  matchId: string;
  /** Hodisa vaqti, ms. Taymer hodisalarida — taymer muddati (tick oralig‘iga bog‘liq emas). */
  t: number;
  seq: number;
}

export interface SessionStartEvent extends Base {
  type: 'SESSION_START';
  arena: ArenaType;
  ageMode: AgeMode;
  timeLimitMs: number | null;
  endsAtMs: number | null;
  players: { playerId: PlayerId; words: string[]; layersPerWord: number }[];
}

export interface FirstKeyEvent extends Base {
  type: 'FIRST_KEY';
  playerId: PlayerId;
}

export interface KeyCheckEvent extends Base {
  type: 'KEY_CHECK';
  playerId: PlayerId;
  mode: Mode;
  ownerId: PlayerId;
  wordIndex: number;
  pos: number;
  expected: string;
  typed: string;
  ok: boolean;
}

export interface ShadowUpdateEvent extends Base {
  type: 'SHADOW_UPDATE';
  /** Soya kimning so‘zi ostida (himoyalanuvchi). */
  ownerId: PlayerId;
  attackerId: PlayerId;
  wordIndex: number;
  progress: number;
  /** `false` — soya yo‘qoldi. */
  visible: boolean;
  /** Soya qachon yo‘qoladi (`null` — faol). */
  fadeAtMs: number | null;
}

export interface WordDoneEvent extends Base {
  type: 'WORD_DONE';
  playerId: PlayerId;
  mode: Mode;
  ownerId: PlayerId;
  wordIndex: number;
  /** Faqat tiklashda: ketma-ket xatosiz yozishlar / kerakli soni. */
  restoreStreak?: number;
  restoreRequired?: number;
}

export type WordResetReason = 'error' | 'parked_expired' | 'retarget' | 'target_lost';

export interface WordResetEvent extends Base {
  type: 'WORD_RESET';
  playerId: PlayerId;
  mode: Mode;
  ownerId: PlayerId;
  wordIndex: number;
  reason: WordResetReason;
  /** Tushib ketgan progress. */
  prevPos: number;
}

export interface ModeSwitchEvent extends Base {
  type: 'MODE_SWITCH';
  playerId: PlayerId;
  from: Mode;
  to: Mode;
  cooldownUntilMs: number;
  /** Saqlangan yarim so‘z davom ettirildi: qaysi pozitsiyadan (`null` — yo‘q). */
  resumedPos: number | null;
}

export interface LayerChangeEvent extends Base {
  type: 'LAYER_CHANGE';
  ownerId: PlayerId;
  wordIndex: number;
  delta: -1 | 1;
  layers: number;
  cause: 'attack' | 'restore';
  byPlayerId: PlayerId;
}

export interface WordLostEvent extends Base {
  type: 'WORD_LOST';
  ownerId: PlayerId;
  wordIndex: number;
  byPlayerId: PlayerId;
  aliveWords: number;
}

export interface BattleEndEvent extends Base {
  type: 'BATTLE_END';
  result: BattleResult;
}

export interface TargetSelectEvent extends Base {
  type: 'TARGET_SELECT';
  playerId: PlayerId;
  mode: Mode;
  wordIndex: number;
}

export interface ConnectionChangeEvent extends Base {
  type: 'CONNECTION_CHANGE';
  playerId: PlayerId;
  connected: boolean;
  /** Uzilganda: texnik mag‘lubiyat muddati. */
  deadlineMs: number | null;
}

export type IgnoreReason =
  | 'battle_ended'
  | 'time_regression'
  | 'unknown_player'
  | 'disconnected'
  | 'invalid_key'
  | 'error_penalty'
  | 'no_target'
  | 'cooldown'
  | 'same_mode'
  | 'invalid_target'
  | 'already_connected'
  | 'unknown_input';

export interface InputIgnoredEvent extends Base {
  type: 'INPUT_IGNORED';
  playerId: PlayerId | null;
  inputType: string;
  reason: IgnoreReason;
}

export type TypingEvent =
  | SessionStartEvent
  | FirstKeyEvent
  | KeyCheckEvent
  | ShadowUpdateEvent
  | WordDoneEvent
  | WordResetEvent
  | ModeSwitchEvent
  | LayerChangeEvent
  | WordLostEvent
  | BattleEndEvent
  | TargetSelectEvent
  | ConnectionChangeEvent
  | InputIgnoredEvent;

export type TypingEventType = TypingEvent['type'];

/** `seq`, `matchId`, `t` siz hodisa (dvigatel ichida to‘ldiriladi). */
export type EventDraft = TypingEvent extends infer E
  ? E extends TypingEvent
    ? Omit<E, keyof Base>
    : never
  : never;
