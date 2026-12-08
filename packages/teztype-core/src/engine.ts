/**
 * TezType jang dvigateli — sof, deterministik holat mashinasi.
 *
 *   createBattle(params)   → { state, events: [SESSION_START] }
 *   step(state, input)     → { state, events }
 *
 * Qoidalar:
 * - Hech qanday `Date.now()`, `Math.random()`, taymer yoki I/O yo‘q. Vaqt faqat
 *   `input.nowMs` orqali keladi; bir xil kirishlar ketma-ketligi har doim bir
 *   xil holat va hodisalarni beradi.
 * - Kirish holati o‘zgartirilmaydi (yangi nusxa qaytariladi).
 * - Taymerlar (soya yo‘qolishi, yarim so‘z muddati, uzilish, jang vaqti)
 *   o‘zining aniq muddatida, keyingi kirishdan OLDIN ishlaydi, hodisa vaqti
 *   esa muddatning o‘zi bo‘ladi — natija tick chastotasiga bog‘liq emas.
 */

import {
  resolveRules,
  type AgeMode,
  type ArenaType,
  type BattleRules,
  type DeepPartial,
  type TezTypeConfig,
  createConfig,
} from './config.js';
import type { Dictionary } from './dictionary.js';
import type { EventDraft, IgnoreReason, TypingEvent, WordResetReason } from './events.js';
import { normalizeKey, toDisplay, type NormalizeOptions } from './normalize.js';
import { compareAccuracy, summarizePlayer, battleScore } from './stats.js';
import type {
  Attempt,
  BattleEndReason,
  BattleInput,
  BattleState,
  Mode,
  PlayerId,
  PlayerState,
  TimeoutTiebreak,
} from './types.js';
import { LifeWordsInvalidError, validateLifeWords } from './validation.js';

export interface StepResult {
  state: BattleState;
  events: TypingEvent[];
}

export interface CreateBattleParams {
  matchId: string;
  arena: ArenaType;
  ageMode?: AgeMode;
  players: [{ id: PlayerId; words: readonly string[] }, { id: PlayerId; words: readonly string[] }];
  /** Seans boshlanish vaqti (ms). Jang vaqti shu nuqtadan hisoblanadi. */
  nowMs: number;
  /** To‘liq config yoki standartga qo‘shiladigan qisman o‘zgartirishlar. */
  config?: TezTypeConfig | DeepPartial<TezTypeConfig>;
  /** Berilsa — lug‘at/qora ro‘yxat/bolalar ro‘yxati tekshiriladi. */
  dictionary?: Dictionary;
  /** `false` — jon so‘zlari validatsiyasini o‘tkazib yuborish (masalan, oldindan tekshirilgan). */
  validate?: boolean;
}

// ───────────────────────────── yaratish ─────────────────────────────

export function createBattle(params: CreateBattleParams): StepResult {
  const ageMode = params.ageMode ?? 'standard';
  const config = createConfig(params.config ?? {});
  const rules = resolveRules(config, params.arena, ageMode);
  const [a, b] = params.players;
  if (!a || !b) throw new Error('Jangda aynan 2 ta o‘yinchi bo‘lishi kerak.');
  if (a.id === b.id) throw new Error('O‘yinchilar id lari har xil bo‘lishi kerak.');

  const players = params.players.map((p) => {
    const v = validateLifeWords(p.words, { config, ageMode, ...(params.dictionary ? { dictionary: params.dictionary } : {}) });
    if (params.validate !== false && !v.ok) throw new LifeWordsInvalidError(p.id, v.issues);
    return newPlayer(p.id, v.words, rules);
  }) as [PlayerState, PlayerState];

  const state: BattleState = {
    matchId: params.matchId,
    arena: params.arena,
    ageMode,
    rules,
    status: 'active',
    startedAtMs: params.nowMs,
    nowMs: params.nowMs,
    endsAtMs: rules.timeLimitMs === null ? null : params.nowMs + rules.timeLimitMs,
    players,
    seq: 0,
    result: null,
  };
  const ctx: Ctx = { s: state, events: [] };
  emit(ctx, {
    type: 'SESSION_START',
    arena: state.arena,
    ageMode,
    timeLimitMs: rules.timeLimitMs,
    endsAtMs: state.endsAtMs,
    players: players.map((p) => ({ playerId: p.id, words: p.words.map((w) => w.display), layersPerWord: rules.layersPerWord })),
  });
  return { state, events: ctx.events };
}

function newPlayer(id: PlayerId, words: string[], rules: BattleRules): PlayerState {
  return {
    id,
    words: words.map((text) => ({
      text,
      display: toDisplay(text, rules.canonicalApostrophe),
      layers: rules.layersPerWord,
      maxLayers: rules.layersPerWord,
      lost: false,
    })),
    mode: 'attack',
    modeCooldownUntilMs: 0,
    attempt: null,
    parked: { attack: null, restore: null },
    selectedTarget: { attack: null, restore: null },
    restoreStreak: null,
    layersRestored: 0,
    errorLockUntilMs: 0,
    shadow: null,
    connected: true,
    disconnectedAtMs: null,
    stats: { keystrokes: 0, correct: 0, errors: 0, wordsCompleted: 0, netChars: 0, errorKeys: {}, firstKeyAtMs: null },
  };
}

// ───────────────────────────── step ─────────────────────────────

interface Ctx {
  s: BattleState;
  events: TypingEvent[];
}

export function step(prev: BattleState, input: BattleInput): StepResult {
  const ctx: Ctx = { s: structuredClone(prev), events: [] };
  const s = ctx.s;
  const playerId = 'playerId' in input ? input.playerId : null;

  if (s.status === 'ended') {
    // Jang tugagach TICK jim o‘tkaziladi; boshqa kirishlar haqida xabar beriladi.
    return input.type === 'TICK' ? { state: prev, events: [] } : ignore(ctx, input, playerId, 'battle_ended');
  }
  if (!Number.isFinite(input.nowMs) || input.nowMs < s.nowMs) return ignore(ctx, input, playerId, 'time_regression');

  advanceTime(ctx, input.nowMs);
  if ((s.status as BattleState['status']) === 'ended') {
    // Jang shu kirishdan oldin (taymer bo‘yicha) tugadi — kirishning o‘zi qabul qilinmaydi.
    return input.type === 'TICK' ? done(ctx) : ignore(ctx, input, playerId, 'battle_ended');
  }
  s.nowMs = input.nowMs;

  if (input.type === 'TICK') return done(ctx);

  const p = playerId === null ? undefined : s.players.find((x) => x.id === playerId);
  if (!p) return ignore(ctx, input, playerId, 'unknown_player');

  switch (input.type) {
    case 'KEY':
      handleKey(ctx, p, input.key);
      break;
    case 'SWITCH_MODE':
      handleSwitchMode(ctx, p, input.mode);
      break;
    case 'SELECT_TARGET':
      handleSelectTarget(ctx, p, input.wordIndex);
      break;
    case 'DISCONNECT':
      if (!p.connected) return ignore(ctx, input, playerId, 'disconnected');
      p.connected = false;
      p.disconnectedAtMs = s.nowMs;
      emit(ctx, { type: 'CONNECTION_CHANGE', playerId: p.id, connected: false, deadlineMs: s.nowMs + s.rules.disconnectTimeoutMs });
      break;
    case 'RECONNECT':
      if (p.connected) return ignore(ctx, input, playerId, 'already_connected');
      p.connected = true;
      p.disconnectedAtMs = null;
      emit(ctx, { type: 'CONNECTION_CHANGE', playerId: p.id, connected: true, deadlineMs: null });
      break;
    default:
      return ignore(ctx, input, playerId, 'unknown_input');
  }
  return done(ctx);
}

/** Boshlang‘ich parametrlar va kirishlar ro‘yxatidan jangni qayta o‘ynash. */
export function replay(params: CreateBattleParams, inputs: readonly BattleInput[]): StepResult {
  let { state, events } = createBattle(params);
  const all = [...events];
  for (const input of inputs) {
    const r = step(state, input);
    state = r.state;
    all.push(...r.events);
  }
  return { state, events: all };
}

function done(ctx: Ctx): StepResult {
  return { state: ctx.s, events: ctx.events };
}

function ignore(ctx: Ctx, input: BattleInput, playerId: PlayerId | null, reason: IgnoreReason): StepResult {
  emit(ctx, { type: 'INPUT_IGNORED', playerId, inputType: (input as { type: string }).type, reason });
  return done(ctx);
}

function emit(ctx: Ctx, draft: EventDraft, t: number = ctx.s.nowMs): void {
  ctx.s.seq += 1;
  ctx.events.push({ ...draft, matchId: ctx.s.matchId, t, seq: ctx.s.seq } as TypingEvent);
}

// ───────────────────────────── taymerlar ─────────────────────────────

type TimerKind = 'parked' | 'shadow' | 'disconnect' | 'timeout';
const TIMER_PRIORITY: Record<TimerKind, number> = { parked: 0, shadow: 1, disconnect: 2, timeout: 3 };

interface DueTimer {
  at: number;
  kind: TimerKind;
  playerIdx: number;
  mode?: Mode;
}

function collectDue(s: BattleState, now: number): DueTimer | null {
  const due: DueTimer[] = [];
  s.players.forEach((p, playerIdx) => {
    for (const mode of ['attack', 'restore'] as const) {
      const pk = p.parked[mode];
      if (pk && pk.expiresAtMs <= now) due.push({ at: pk.expiresAtMs, kind: 'parked', playerIdx, mode });
    }
    if (p.shadow?.fadeAtMs != null && p.shadow.fadeAtMs <= now) {
      due.push({ at: p.shadow.fadeAtMs, kind: 'shadow', playerIdx });
    }
    if (!p.connected && p.disconnectedAtMs !== null) {
      const deadline = p.disconnectedAtMs + s.rules.disconnectTimeoutMs;
      // «15 soniyadan ortiq» — muddatning o‘zida qayta ulanish hali mumkin.
      if (now > deadline) due.push({ at: deadline, kind: 'disconnect', playerIdx });
    }
  });
  if (s.endsAtMs !== null && s.endsAtMs <= now) due.push({ at: s.endsAtMs, kind: 'timeout', playerIdx: -1 });
  if (due.length === 0) return null;
  due.sort((x, y) => x.at - y.at || TIMER_PRIORITY[x.kind] - TIMER_PRIORITY[y.kind] || x.playerIdx - y.playerIdx);
  return due[0]!;
}

function advanceTime(ctx: Ctx, now: number): void {
  const s = ctx.s;
  for (let timer = collectDue(s, now); timer && s.status === 'active'; timer = collectDue(s, now)) {
    s.nowMs = Math.max(s.nowMs, timer.at);
    const p = s.players[timer.playerIdx];
    switch (timer.kind) {
      case 'parked': {
        const pk = p!.parked[timer.mode!]!;
        p!.parked[timer.mode!] = null;
        emitReset(ctx, p!, pk.attempt, 'parked_expired');
        break;
      }
      case 'shadow': {
        const sh = p!.shadow!;
        p!.shadow = null;
        emit(ctx, { type: 'SHADOW_UPDATE', ownerId: p!.id, attackerId: sh.attackerId, wordIndex: sh.wordIndex, progress: 0, visible: false, fadeAtMs: null });
        break;
      }
      case 'disconnect': {
        const other = s.players[1 - timer.playerIdx]!;
        const otherDeadline = !other.connected && other.disconnectedAtMs !== null ? other.disconnectedAtMs + s.rules.disconnectTimeoutMs : null;
        if (otherDeadline !== null && otherDeadline === timer.at) {
          endBattle(ctx, null, 'double_disconnect');
        } else {
          endBattle(ctx, other.id, 'disconnect');
        }
        break;
      }
      case 'timeout':
        resolveTimeout(ctx);
        break;
    }
  }
}

// ───────────────────────────── nishon ─────────────────────────────

function opponentOf(s: BattleState, p: PlayerState): PlayerState {
  return s.players[0].id === p.id ? s.players[1] : s.players[0];
}

function canRestoreWord(p: PlayerState, i: number): boolean {
  const w = p.words[i];
  return !!w && !w.lost && w.layers < w.maxLayers;
}

function isValidTarget(s: BattleState, p: PlayerState, mode: Mode, i: number): boolean {
  if (mode === 'attack') {
    const w = opponentOf(s, p).words[i];
    return !!w && !w.lost;
  }
  return p.layersRestored < s.rules.restoreLimit && canRestoreWord(p, i);
}

/**
 * Joriy rejimdagi nishon so‘z indeksi.
 * Hujum: tanlangan (tirik bo‘lsa) yoki chapdan birinchi tirik so‘z.
 * Tiklash: davom etayotgan ketma-ketlik so‘zi → tanlangan → eng zaiflashgani (teng bo‘lsa chapdagisi).
 */
export function resolveTarget(s: BattleState, p: PlayerState, mode: Mode = p.mode): number | null {
  if (mode === 'attack') {
    const opp = opponentOf(s, p);
    const sel = p.selectedTarget.attack;
    if (sel !== null && isValidTarget(s, p, 'attack', sel)) return sel;
    const i = opp.words.findIndex((w) => !w.lost);
    return i === -1 ? null : i;
  }
  if (p.layersRestored >= s.rules.restoreLimit) return null;
  if (p.restoreStreak && canRestoreWord(p, p.restoreStreak.wordIndex)) return p.restoreStreak.wordIndex;
  const sel = p.selectedTarget.restore;
  if (sel !== null && canRestoreWord(p, sel)) return sel;
  let best: number | null = null;
  p.words.forEach((w, i) => {
    if (!canRestoreWord(p, i)) return;
    if (best === null || w.layers < p.words[best]!.layers) best = i;
  });
  return best;
}

// ───────────────────────────── tugma ─────────────────────────────

function normOpts(r: BattleRules): NormalizeOptions {
  return { apostropheVariants: r.apostropheVariants, canonicalApostrophe: r.canonicalApostrophe, caseSensitive: r.caseSensitive };
}

function handleKey(ctx: Ctx, p: PlayerState, key: string): void {
  const s = ctx.s;
  const input = { type: 'KEY' } as BattleInput;
  if (!p.connected) return void ignore(ctx, input, p.id, 'disconnected');
  const typed = normalizeKey(key, normOpts(s.rules));
  if (typed === null) return void ignore(ctx, input, p.id, 'invalid_key');
  if (s.nowMs < p.errorLockUntilMs) return void ignore(ctx, input, p.id, 'error_penalty');

  if (!p.attempt) {
    const target = resolveTarget(s, p);
    if (target === null) return void ignore(ctx, input, p.id, 'no_target');
    const ownerId = p.mode === 'attack' ? opponentOf(s, p).id : p.id;
    p.attempt = { mode: p.mode, ownerId, wordIndex: target, pos: 0, startedAtMs: s.nowMs };
  }
  const a = p.attempt;
  const owner = a.ownerId === p.id ? p : opponentOf(s, p);
  const word = owner.words[a.wordIndex]!;

  if (p.stats.firstKeyAtMs === null) {
    p.stats.firstKeyAtMs = s.nowMs;
    emit(ctx, { type: 'FIRST_KEY', playerId: p.id });
  }

  const chars = [...word.text];
  const expected = chars[a.pos]!;
  const ok = typed === expected;
  p.stats.keystrokes += 1;
  emit(ctx, { type: 'KEY_CHECK', playerId: p.id, mode: a.mode, ownerId: a.ownerId, wordIndex: a.wordIndex, pos: a.pos, expected, typed, ok });

  if (ok) {
    p.stats.correct += 1;
    a.pos += 1;
    if (a.mode === 'attack') {
      owner.shadow = { attackerId: p.id, wordIndex: a.wordIndex, progress: a.pos, fadeAtMs: null };
      emit(ctx, { type: 'SHADOW_UPDATE', ownerId: owner.id, attackerId: p.id, wordIndex: a.wordIndex, progress: a.pos, visible: true, fadeAtMs: null });
    }
    if (a.pos >= chars.length) completeWord(ctx, p, owner, a, chars.length);
    return;
  }

  // Xato: so‘z boshidan, soya nolga, tugma qayd etiladi.
  p.stats.errors += 1;
  p.stats.errorKeys[expected] = (p.stats.errorKeys[expected] ?? 0) + 1;
  const prevPos = a.pos;
  a.pos = 0;
  if (a.mode === 'attack') fadeShadow(ctx, owner, p.id, true);
  if (a.mode === 'restore' && p.restoreStreak) p.restoreStreak = { wordIndex: p.restoreStreak.wordIndex, count: 0 };
  emit(ctx, { type: 'WORD_RESET', playerId: p.id, mode: a.mode, ownerId: a.ownerId, wordIndex: a.wordIndex, reason: 'error', prevPos });
  if (s.rules.errorPenaltyMs > 0) p.errorLockUntilMs = s.nowMs + s.rules.errorPenaltyMs;
}

/** Soyani 0 ga tushirib (xato) yoki saqlab (rejim almashuvi) yo‘qolish taymerini qo‘yadi. */
function fadeShadow(ctx: Ctx, owner: PlayerState, attackerId: PlayerId, resetProgress: boolean): void {
  const sh = owner.shadow;
  if (!sh || sh.attackerId !== attackerId) return;
  if (sh.fadeAtMs !== null && (sh.progress === 0 || !resetProgress)) return; // allaqachon yo‘qolmoqda
  owner.shadow = { ...sh, progress: resetProgress ? 0 : sh.progress, fadeAtMs: ctx.s.nowMs + ctx.s.rules.shadowFadeMs };
  emit(ctx, { type: 'SHADOW_UPDATE', ownerId: owner.id, attackerId, wordIndex: sh.wordIndex, progress: owner.shadow.progress, visible: true, fadeAtMs: owner.shadow.fadeAtMs });
}

function clearShadow(ctx: Ctx, owner: PlayerState, attackerId: PlayerId): void {
  const sh = owner.shadow;
  if (!sh || sh.attackerId !== attackerId) return;
  owner.shadow = null;
  emit(ctx, { type: 'SHADOW_UPDATE', ownerId: owner.id, attackerId, wordIndex: sh.wordIndex, progress: 0, visible: false, fadeAtMs: null });
}

function emitReset(ctx: Ctx, p: PlayerState, a: Attempt, reason: WordResetReason): void {
  emit(ctx, { type: 'WORD_RESET', playerId: p.id, mode: a.mode, ownerId: a.ownerId, wordIndex: a.wordIndex, reason, prevPos: a.pos });
}

function completeWord(ctx: Ctx, p: PlayerState, owner: PlayerState, a: Attempt, length: number): void {
  const s = ctx.s;
  p.stats.wordsCompleted += 1;
  p.stats.netChars += length;
  p.attempt = null;
  const word = owner.words[a.wordIndex]!;

  if (a.mode === 'attack') {
    emit(ctx, { type: 'WORD_DONE', playerId: p.id, mode: 'attack', ownerId: owner.id, wordIndex: a.wordIndex });
    clearShadow(ctx, owner, p.id);
    word.layers -= 1;
    emit(ctx, { type: 'LAYER_CHANGE', ownerId: owner.id, wordIndex: a.wordIndex, delta: -1, layers: word.layers, cause: 'attack', byPlayerId: p.id });
    if (word.layers <= 0) {
      word.layers = 0;
      word.lost = true;
      const aliveWords = owner.words.filter((w) => !w.lost).length;
      emit(ctx, { type: 'WORD_LOST', ownerId: owner.id, wordIndex: a.wordIndex, byPlayerId: p.id, aliveWords });
      onOwnWordLost(ctx, owner, a.wordIndex);
      if (p.selectedTarget.attack === a.wordIndex) p.selectedTarget.attack = null;
      if (aliveWords === 0) endBattle(ctx, p.id, 'all_words_lost');
    }
    return;
  }

  // Tiklash
  const prev = p.restoreStreak;
  const count = prev && prev.wordIndex === a.wordIndex ? prev.count + 1 : 1;
  const required = s.rules.restoreTypingsPerLayer;
  emit(ctx, { type: 'WORD_DONE', playerId: p.id, mode: 'restore', ownerId: p.id, wordIndex: a.wordIndex, restoreStreak: count, restoreRequired: required });
  if (count >= required) {
    word.layers = Math.min(word.maxLayers, word.layers + 1);
    p.layersRestored += 1;
    p.restoreStreak = null;
    emit(ctx, { type: 'LAYER_CHANGE', ownerId: p.id, wordIndex: a.wordIndex, delta: 1, layers: word.layers, cause: 'restore', byPlayerId: p.id });
    if (p.selectedTarget.restore === a.wordIndex && !canRestoreWord(p, a.wordIndex)) p.selectedTarget.restore = null;
  } else {
    p.restoreStreak = { wordIndex: a.wordIndex, count };
  }
}

/** O‘yinchining so‘zi yo‘qolganda uning shu so‘z bo‘yicha tiklash ishlarini bekor qiladi. */
function onOwnWordLost(ctx: Ctx, owner: PlayerState, wordIndex: number): void {
  if (owner.attempt && owner.attempt.mode === 'restore' && owner.attempt.wordIndex === wordIndex) {
    const a = owner.attempt;
    owner.attempt = null;
    emitReset(ctx, owner, a, 'target_lost');
  }
  const pk = owner.parked.restore;
  if (pk && pk.attempt.wordIndex === wordIndex) {
    owner.parked.restore = null;
    emitReset(ctx, owner, pk.attempt, 'target_lost');
  }
  if (owner.restoreStreak?.wordIndex === wordIndex) owner.restoreStreak = null;
  if (owner.selectedTarget.restore === wordIndex) owner.selectedTarget.restore = null;
}

// ───────────────────────────── rejim / nishon ─────────────────────────────

function handleSwitchMode(ctx: Ctx, p: PlayerState, requested: Mode | undefined): void {
  const s = ctx.s;
  const input = { type: 'SWITCH_MODE' } as BattleInput;
  const from = p.mode;
  const to: Mode = requested ?? (from === 'attack' ? 'restore' : 'attack');
  if (to === from) return void ignore(ctx, input, p.id, 'same_mode');
  if (s.nowMs < p.modeCooldownUntilMs) return void ignore(ctx, input, p.id, 'cooldown');

  // Yarim yozilgan so‘zni saqlab qo‘yish.
  const cur = p.attempt;
  p.attempt = null;
  p.parked[from] = cur && cur.pos > 0 ? { attempt: cur, expiresAtMs: s.nowMs + s.rules.partialHoldMs } : null;
  if (s.rules.resetStreakOnModeSwitch) p.restoreStreak = null;
  p.mode = to;
  p.modeCooldownUntilMs = s.nowMs + s.rules.modeSwitchCooldownMs;

  // Shu rejimda saqlangan yarim so‘z bo‘lsa — davom ettirish.
  let resumedPos: number | null = null;
  const pk = p.parked[to];
  let dropped: Attempt | null = null;
  if (pk) {
    p.parked[to] = null;
    if (isValidTarget(s, p, to, pk.attempt.wordIndex)) {
      p.attempt = pk.attempt;
      resumedPos = pk.attempt.pos;
    } else {
      dropped = pk.attempt;
    }
  }

  emit(ctx, { type: 'MODE_SWITCH', playerId: p.id, from, to, cooldownUntilMs: p.modeCooldownUntilMs, resumedPos });
  if (dropped) emitReset(ctx, p, dropped, 'target_lost');

  const opp = opponentOf(s, p);
  if (from === 'attack') fadeShadow(ctx, opp, p.id, false);
  if (to === 'attack' && p.attempt) {
    const a = p.attempt;
    opp.shadow = { attackerId: p.id, wordIndex: a.wordIndex, progress: a.pos, fadeAtMs: null };
    emit(ctx, { type: 'SHADOW_UPDATE', ownerId: opp.id, attackerId: p.id, wordIndex: a.wordIndex, progress: a.pos, visible: true, fadeAtMs: null });
  }
}

function handleSelectTarget(ctx: Ctx, p: PlayerState, wordIndex: number): void {
  const s = ctx.s;
  const mode = p.mode;
  if (!Number.isInteger(wordIndex) || !isValidTarget(s, p, mode, wordIndex)) {
    return void ignore(ctx, { type: 'SELECT_TARGET' } as BattleInput, p.id, 'invalid_target');
  }
  p.selectedTarget[mode] = wordIndex;
  const a = p.attempt;
  if (a && a.wordIndex !== wordIndex) {
    p.attempt = null;
    if (a.pos > 0) emitReset(ctx, p, a, 'retarget');
    if (mode === 'attack') clearShadow(ctx, opponentOf(s, p), p.id);
  }
  if (mode === 'restore' && p.restoreStreak && p.restoreStreak.wordIndex !== wordIndex) p.restoreStreak = null;
  emit(ctx, { type: 'TARGET_SELECT', playerId: p.id, mode, wordIndex });
}

// ───────────────────────────── yakun ─────────────────────────────

function resolveTimeout(ctx: Ctx): void {
  const [a, b] = ctx.s.players;
  const sa = battleScore(a).score;
  const sb = battleScore(b).score;
  if (sa !== sb) return endBattle(ctx, sa > sb ? a.id : b.id, 'timeout', 'score');
  const acc = compareAccuracy(a.stats, b.stats);
  if (acc !== 0) return endBattle(ctx, acc > 0 ? a.id : b.id, 'timeout', 'accuracy');
  endBattle(ctx, null, 'timeout', 'draw');
}

function endBattle(ctx: Ctx, winnerId: PlayerId | null, reason: BattleEndReason, decidedBy?: TimeoutTiebreak): void {
  const s = ctx.s;
  const t = s.nowMs;
  const loserId = winnerId === null ? null : s.players.find((p) => p.id !== winnerId)!.id;
  for (const p of s.players) {
    p.attempt = null;
    p.parked = { attack: null, restore: null };
  }
  s.status = 'ended';
  s.result = {
    winnerId,
    loserId,
    reason,
    ...(decidedBy ? { decidedBy } : {}),
    endedAtMs: t,
    durationMs: t - s.startedAtMs,
    players: [summarizePlayer(s.players[0], t), summarizePlayer(s.players[1], t)],
  };
  emit(ctx, { type: 'BATTLE_END', result: s.result });
}

// ───────────────────────────── selektorlar ─────────────────────────────

export function getPlayer(s: BattleState, playerId: PlayerId): PlayerState | undefined {
  return s.players.find((p) => p.id === playerId);
}

export function getOpponent(s: BattleState, playerId: PlayerId): PlayerState | undefined {
  const p = getPlayer(s, playerId);
  return p ? opponentOf(s, p) : undefined;
}

/** UI uchun: o‘yinchi hozir qaysi so‘zni yozishi kerak va qayergacha yozgan. */
export function getCurrentTarget(
  s: BattleState,
  playerId: PlayerId,
): { mode: Mode; ownerId: PlayerId; wordIndex: number; word: string; display: string; pos: number } | null {
  const p = getPlayer(s, playerId);
  if (!p || s.status === 'ended') return null;
  const wordIndex = p.attempt?.wordIndex ?? resolveTarget(s, p);
  if (wordIndex === null) return null;
  const owner = p.mode === 'attack' ? opponentOf(s, p) : p;
  const w = owner.words[wordIndex]!;
  return { mode: p.mode, ownerId: owner.id, wordIndex, word: w.text, display: w.display, pos: p.attempt?.pos ?? 0 };
}
