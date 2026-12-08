/**
 * Sessiya logi: jangdagi `@teztype/core` hodisalaridan (KEY_CHECK, WORD_DONE,
 * WORD_RESET, MODE_SWITCH, LAYER_CHANGE, BATTLE_END) bitta o‘yinchining
 * yozish xulqini ajratib oladi. Kalibratsiya (`calibration.ts`) faqat shu
 * logdan foydalanadi — manba mahalliy `ArenaMatch` bo‘ladimi yoki server
 * `BATTLE_EVENTS` oqimi, farqi yo‘q.
 *
 * Qoidalar:
 * - Har bir tugma = 1 bosish: oʻ = o + ', sh = s + h (birikmalar 2 tugma).
 * - Urinish (attempt) — bitta so‘zni boshidan yozish. Xato bilan tugagani
 *   «xato urinish», WORD_DONE bilan tugagani «muvaffaqiyatli urinish».
 * - Oraliqlar ajratiladi: muvaffaqiyatli urinish ichidagi oddiy oraliqlar,
 *   birikma ikkinchi tugmasiga oraliqlar va xato urinishdagi oraliqlar.
 * - Rejim almashib saqlangan (parked) so‘z davom ettirilganda, tanaffus
 *   oralig‘i hisobga olinmaydi.
 * - Tugallanmagan so‘zlar (jang tugadi, yarim so‘z muddati o‘tdi, nishon
 *   yo‘qoldi) tashlab yuboriladi.
 */

import type { AgeMode, ArenaType, BattleEndReason, Mode, PlayerId, TypingEvent } from '@teztype/core';
import { isDigraphPair } from './digraph.js';

export const SESSION_LOG_VERSION = 1;

export interface KeySample {
  t: number;
  pos: number;
  expected: string;
  typed: string;
  ok: boolean;
}

export interface WordAttemptLog {
  mode: Mode;
  ownerId: PlayerId;
  wordIndex: number;
  outcome: 'done' | 'error';
  keys: KeySample[];
}

export interface SessionLog {
  version: typeof SESSION_LOG_VERSION;
  matchId: string;
  playerId: PlayerId;
  arena: ArenaType | null;
  ageMode: AgeMode | null;
  firstKeyAtMs: number | null;
  lastKeyAtMs: number | null;
  /** Shu o‘yinchining barcha tekshirilgan tugmalari (KEY_CHECK). */
  keystrokes: number;
  correct: number;
  /** Xatosiz tugatilgan so‘zlar (hujum + tiklash). */
  wordsDone: number;
  /** Xato bilan uzilgan urinishlar. */
  errorAttempts: number;
  /** Tashlab yuborilgan tugallanmagan urinishlar. */
  discardedAttempts: number;
  /** Muvaffaqiyatli urinishlardagi oddiy (birikma bo‘lmagan) oraliqlar, ms. */
  okIntervals: number[];
  /** Muvaffaqiyatli urinishlarda birikma ikkinchi tugmasigacha oraliqlar, ms. */
  digraphIntervals: number[];
  /** Xato urinishlardagi oraliqlar (xato tugmagacha bo‘lgani ham), ms. */
  errorIntervals: number[];
  restore: {
    /** O‘z so‘ziga zarar yetgan va tiklash mumkin bo‘lgan holatlar. */
    opportunities: number;
    /** Zarardan keyin tiklash rejimiga o‘tishlar. */
    switches: number;
    layersRestored: number;
  };
  result: { won: boolean | null; reason: BattleEndReason; durationMs: number } | null;
  attempts: WordAttemptLog[];
}

interface Pending {
  mode: Mode;
  ownerId: PlayerId;
  wordIndex: number;
  keys: KeySample[];
  /** Keyingi oraliq hisobga olinmasin (rejim almashuvidan keyin davom). */
  gap: boolean;
  intervals: { ms: number; digraph: boolean }[];
}

const keyOf = (mode: Mode, ownerId: PlayerId, wordIndex: number) => `${mode}|${ownerId}|${wordIndex}`;

export interface BuildSessionLogOptions {
  /** Har bir urinishning tugmalarini saqlash (standart `false` — localStorage hajmini tejash). */
  keepAttempts?: boolean;
  /** Sezilarli tanaffusdan uzun oraliqlar (ms) olib tashlanadi. Standart 3000. */
  maxIntervalMs?: number;
  /** Bir jangda tiklanadigan qatlamlar chegarasi (core `restoreLimit`, standart 4). */
  restoreLimit?: number;
  /**
   * Hodisalarda `SESSION_START` bo‘lmasa (onlayn jang: mijoz oqimga keyin qo‘shiladi) — arena va
   * yosh rejimi shu yerdan olinadi (FX-09). `SESSION_START` bo‘lsa, u ustun.
   */
  arena?: ArenaType;
  ageMode?: AgeMode;
}

/** Hodisalar oqimidan `playerId` uchun sessiya logini quradi. Hodisalar `seq` tartibida bo‘lishi kerak. */
export function buildSessionLog(events: readonly TypingEvent[], playerId: PlayerId, opts: BuildSessionLogOptions = {}): SessionLog {
  const maxIv = opts.maxIntervalMs ?? 3000;
  const log: SessionLog = {
    version: SESSION_LOG_VERSION,
    matchId: events[0]?.matchId ?? '',
    playerId,
    arena: opts.arena ?? null,
    ageMode: opts.ageMode ?? null,
    firstKeyAtMs: null,
    lastKeyAtMs: null,
    keystrokes: 0,
    correct: 0,
    wordsDone: 0,
    errorAttempts: 0,
    discardedAttempts: 0,
    okIntervals: [],
    digraphIntervals: [],
    errorIntervals: [],
    restore: { opportunities: 0, switches: 0, layersRestored: 0 },
    result: null,
    attempts: [],
  };
  const pending = new Map<string, Pending>();
  const restoreLimit = opts.restoreLimit ?? 4;
  let damagedSinceSwitch = false;
  let lastSeq = -Infinity;

  const finish = (p: Pending, outcome: 'done' | 'error') => {
    pending.delete(keyOf(p.mode, p.ownerId, p.wordIndex));
    if (outcome === 'done') {
      log.wordsDone += 1;
      for (const iv of p.intervals) (iv.digraph ? log.digraphIntervals : log.okIntervals).push(iv.ms);
    } else {
      log.errorAttempts += 1;
      for (const iv of p.intervals) log.errorIntervals.push(iv.ms);
    }
    if (opts.keepAttempts) log.attempts.push({ mode: p.mode, ownerId: p.ownerId, wordIndex: p.wordIndex, outcome, keys: p.keys });
  };

  for (const e of events) {
    if (e.seq <= lastSeq) continue; // takroriy hodisa (qayta ulanish) — bir marta
    lastSeq = e.seq;
    switch (e.type) {
      case 'SESSION_START': {
        log.matchId = e.matchId;
        log.arena = e.arena;
        log.ageMode = e.ageMode;
        break;
      }
      case 'KEY_CHECK': {
        if (e.playerId !== playerId) break;
        log.keystrokes += 1;
        if (e.ok) log.correct += 1;
        log.firstKeyAtMs ??= e.t;
        log.lastKeyAtMs = e.t;
        const k = keyOf(e.mode, e.ownerId, e.wordIndex);
        let p = pending.get(k);
        if (!p || e.pos === 0) {
          if (p) {
            // Yangi urinish eskisini almashtirdi — eski tugallanmagan.
            log.discardedAttempts += 1;
          }
          p = { mode: e.mode, ownerId: e.ownerId, wordIndex: e.wordIndex, keys: [], gap: false, intervals: [] };
          pending.set(k, p);
        }
        const prev = p.keys[p.keys.length - 1];
        if (prev && !p.gap) {
          const ms = e.t - prev.t;
          if (ms >= 0 && ms <= maxIv) p.intervals.push({ ms, digraph: e.ok && isDigraphPair(prev.expected, e.expected) });
        }
        p.gap = false;
        p.keys.push({ t: e.t, pos: e.pos, expected: e.expected, typed: e.typed, ok: e.ok });
        if (!e.ok) finish(p, 'error');
        break;
      }
      case 'WORD_DONE': {
        if (e.playerId !== playerId) break;
        const p = pending.get(keyOf(e.mode, e.ownerId, e.wordIndex));
        if (p) finish(p, 'done');
        break;
      }
      case 'WORD_RESET': {
        if (e.playerId !== playerId || e.reason === 'error') break;
        const k = keyOf(e.mode, e.ownerId, e.wordIndex);
        if (pending.delete(k)) log.discardedAttempts += 1;
        break;
      }
      case 'MODE_SWITCH': {
        if (e.playerId !== playerId) break;
        for (const p of pending.values()) p.gap = true;
        if (e.to === 'restore' && damagedSinceSwitch) {
          log.restore.switches += 1;
          damagedSinceSwitch = false;
        }
        break;
      }
      case 'LAYER_CHANGE': {
        if (e.ownerId !== playerId) break;
        if (e.delta === 1) log.restore.layersRestored += 1;
        else if (e.layers > 0 && log.restore.layersRestored < restoreLimit) {
          log.restore.opportunities += 1;
          damagedSinceSwitch = true;
        }
        break;
      }
      case 'BATTLE_END': {
        log.discardedAttempts += pending.size;
        pending.clear();
        const r = e.result;
        log.result = { won: r.winnerId === null ? null : r.winnerId === playerId, reason: r.reason, durationMs: r.durationMs };
        break;
      }
      default:
        break;
    }
  }
  // Jang tugamagan oqim (masalan, uzilish): qolganlar tugallanmagan.
  log.discardedAttempts += pending.size;
  return log;
}

/** Sessiya logining tuzilishini tekshiradi (localStorage dan tiklashda). */
export function isSessionLog(v: unknown): v is SessionLog {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  const nums = ['keystrokes', 'correct', 'wordsDone', 'errorAttempts', 'discardedAttempts'];
  const arrs = ['okIntervals', 'digraphIntervals', 'errorIntervals'];
  return (
    o.version === SESSION_LOG_VERSION &&
    typeof o.matchId === 'string' &&
    typeof o.playerId === 'string' &&
    nums.every((k) => typeof o[k] === 'number' && Number.isFinite(o[k]) && (o[k] as number) >= 0) &&
    arrs.every((k) => Array.isArray(o[k]) && (o[k] as unknown[]).every((x) => typeof x === 'number' && Number.isFinite(x))) &&
    typeof o.restore === 'object' &&
    o.restore !== null
  );
}
