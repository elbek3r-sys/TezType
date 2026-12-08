/**
 * Server-authoritative jang: holat serverdan (`BATTLE_START`/`BATTLE_SNAPSHOT`
 * view) va `BATTLE_EVENTS` (core TypingEvent) orqali quriladi. Mijoz `step()`
 * ni chaqirmaydi — faqat hodisalarni ko‘rinishga qo‘llaydi. Har `seq` bir marta.
 */

import type { BattleResult, Mode, TypingEvent } from '@teztype/core';
import type { BattlePlayerView, BattleView } from '@teztype/protocol';

export interface OnlineBattle {
  matchId: string;
  you: string;
  view: BattleView;
  /** `performance.now()` − `battleNow`: mahalliy jang soati uchun. */
  clockOffsetMs: number;
  /** Shu jangdagi barcha hodisalar (kalibratsiya logi uchun). */
  events: TypingEvent[];
  result: BattleResult | null;
}

export function startOnlineBattle(matchId: string, you: string, view: BattleView, battleNow: number, perfNow: number): OnlineBattle {
  return { matchId, you, view: structuredClone(view), clockOffsetMs: perfNow - battleNow, events: [], result: view.result };
}

/** Qayta ulanishda: to‘liq holat almashadi, oldingi hodisalar saqlanadi. */
export function snapshotOnlineBattle(prev: OnlineBattle | null, matchId: string, you: string, view: BattleView, battleNow: number, perfNow: number): OnlineBattle {
  const next = startOnlineBattle(matchId, you, view, battleNow, perfNow);
  if (prev && prev.matchId === matchId) next.events = prev.events;
  return next;
}

export function battleClock(b: OnlineBattle, perfNow: number): number {
  return perfNow - b.clockOffsetMs;
}

function player(view: BattleView, id: string): BattlePlayerView | undefined {
  return view.players.find((p) => p.id === id);
}

/** Hodisalarni ko‘rinishga qo‘llaydi (yangi obyekt qaytaradi). Takroriy `seq` tashlanadi. */
export function applyEvents(b: OnlineBattle, events: readonly TypingEvent[]): OnlineBattle {
  const view = structuredClone(b.view);
  const log = [...b.events];
  let result = b.result;
  for (const e of events) {
    if (e.seq <= view.seq) continue;
    view.seq = e.seq;
    view.nowMs = Math.max(view.nowMs, e.t);
    log.push(e);
    switch (e.type) {
      case 'FIRST_KEY': {
        const p = player(view, e.playerId);
        if (p && p.stats.firstKeyAtMs === null) p.stats.firstKeyAtMs = e.t;
        break;
      }
      case 'KEY_CHECK': {
        const p = player(view, e.playerId);
        if (!p) break;
        p.stats.keystrokes += 1;
        if (e.ok) p.stats.correct += 1;
        else {
          p.stats.errors += 1;
          p.stats.errorKeys[e.expected] = (p.stats.errorKeys[e.expected] ?? 0) + 1;
        }
        // O‘z urinishimiz (raqibniki yashirin, soya orqali ko‘rinadi).
        if (e.playerId === b.you) {
          p.attempt = { mode: e.mode, ownerId: e.ownerId, wordIndex: e.wordIndex, pos: e.ok ? e.pos + 1 : 0, startedAtMs: p.attempt?.startedAtMs ?? e.t };
        }
        break;
      }
      case 'SHADOW_UPDATE': {
        const owner = player(view, e.ownerId);
        if (owner) owner.shadow = e.visible ? { attackerId: e.attackerId, wordIndex: e.wordIndex, progress: e.progress, fadeAtMs: e.fadeAtMs } : null;
        break;
      }
      case 'WORD_DONE': {
        const p = player(view, e.playerId);
        if (!p) break;
        p.stats.wordsCompleted += 1;
        if (p.attempt && p.attempt.wordIndex === e.wordIndex && p.attempt.mode === e.mode) p.attempt = null;
        if (e.mode === 'restore') p.restoreStreak = e.restoreStreak !== undefined && e.restoreRequired !== undefined && e.restoreStreak < e.restoreRequired ? { wordIndex: e.wordIndex, count: e.restoreStreak } : null;
        break;
      }
      case 'WORD_RESET': {
        const p = player(view, e.playerId);
        if (!p) break;
        if (e.reason === 'error') {
          if (p.attempt) p.attempt = { ...p.attempt, pos: 0 };
          if (e.mode === 'restore' && p.restoreStreak) p.restoreStreak = { ...p.restoreStreak, count: 0 };
        } else {
          if (p.attempt && p.attempt.wordIndex === e.wordIndex && p.attempt.mode === e.mode) p.attempt = null;
          if (p.parked && p.parked[e.mode]?.attempt.wordIndex === e.wordIndex) p.parked = { ...p.parked, [e.mode]: null };
        }
        break;
      }
      case 'MODE_SWITCH': {
        const p = player(view, e.playerId);
        if (!p) break;
        const parked = p.parked ?? { attack: null, restore: null };
        if (p.attempt && p.attempt.pos > 0) parked[e.from as Mode] = { attempt: p.attempt, expiresAtMs: e.t + view.rules.partialHoldMs };
        const resumed = parked[e.to as Mode];
        p.attempt = e.resumedPos !== null && resumed ? { ...resumed.attempt, pos: e.resumedPos } : null;
        if (e.resumedPos !== null) parked[e.to as Mode] = null;
        if (e.playerId === b.you) p.parked = parked;
        p.mode = e.to;
        p.modeCooldownUntilMs = e.cooldownUntilMs;
        if (view.rules.resetStreakOnModeSwitch) p.restoreStreak = null;
        break;
      }
      case 'LAYER_CHANGE': {
        const owner = player(view, e.ownerId);
        const w = owner?.words[e.wordIndex];
        if (w) w.layers = e.layers;
        if (owner && e.cause === 'restore' && e.byPlayerId === e.ownerId) owner.layersRestored += 1;
        break;
      }
      case 'WORD_LOST': {
        const owner = player(view, e.ownerId);
        const w = owner?.words[e.wordIndex];
        if (w) {
          w.lost = true;
          w.layers = 0;
        }
        break;
      }
      case 'TARGET_SELECT': {
        const p = player(view, e.playerId);
        if (p) p.selectedTarget = { ...p.selectedTarget, [e.mode]: e.wordIndex };
        break;
      }
      case 'CONNECTION_CHANGE': {
        const p = player(view, e.playerId);
        if (p) {
          p.connected = e.connected;
          p.disconnectedAtMs = e.connected ? null : e.t;
        }
        break;
      }
      case 'BATTLE_END':
        view.status = 'ended';
        view.result = e.result;
        result = e.result;
        break;
      default:
        break;
    }
  }
  return { ...b, view, events: log, result };
}
