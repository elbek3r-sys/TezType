/**
 * BotPlayer — `setTimeout`siz, tashqi vaqt bilan ishlaydigan odamsimon bot.
 *
 *   const bot = createBotPlayer({ id: 'bot_3', level: 3, seed: 'm_102' });
 *   // o‘yin sikli (yoki server) har kadrda:
 *   for (const input of bot.tick(nowMs, state)) state = step(state, input).state;
 *
 * Bot faqat oddiy yadro kirishlarini (`KEY`, `SWITCH_MODE`, `SELECT_TARGET`)
 * qaytaradi; ular odam o‘yinchinikidek tekshiriladi (xato jazosi, sovish,
 * so‘z boshidan qayta yozish). Barcha tasodif seed li RNG dan.
 */

import {
  getCurrentTarget,
  getPlayer,
  step,
  type AgeMode,
  type BattleInput,
  type BattleState,
  type Mode,
  type PlayerId,
} from '@teztype/core';
import { botDeck, type DeckGenerator } from './deck.js';
import { wrongKeyFor } from './keyboard.js';
import { isDigraphPair } from './digraph.js';
import {
  BOT_LEVELS,
  BotLevelNotAllowedError,
  isBotLevelAllowed,
  nominalKeyMs,
  type BotAgeGroup,
  type BotLevel,
  type BotLevelProfile,
} from './levels.js';
import { observe, type Observation } from './observe.js';
import { Rng, type RngState } from './rng.js';
import { decideSmart, pickAttackTarget, restorableWords, type TacticDecision } from './tactics.js';

/** Jang simulyatori bilan ishlaydigan har qanday ishtirokchi. */
export interface BattleAgent {
  readonly id: PlayerId;
  /** Keyingi harakat vaqti (ms). `Infinity` — boshqa harakat yo‘q. */
  nextActionAtMs(): number;
  /** `nowMs` gacha bo‘lgan harakatlarni qaytaradi. Har kirishda `nowMs ≥ snapshot.nowMs`. */
  tick(nowMs: number, snapshot: BattleState): BattleInput[];
}

export interface BotPlayerOptions {
  id: PlayerId;
  level: number;
  /** Bot xulqi va so‘zlari uchun seed. */
  seed: string | number;
  /** Jang yosh rejimi yoki yosh guruhi. `kids` da faqat 1–3 daraja. */
  age?: BotAgeGroup;
  /** So‘zlarni qo‘lda berish (aks holda `generateBalancedDeck`). */
  words?: readonly string[];
  deckGenerator?: DeckGenerator;
  /** Ichki qarorlar jurnalini yozish (test/sozlash uchun). */
  trace?: boolean;
  /**
   * Daraja profilini qisman almashtirish (masalan, o‘yinchiga kalibratsiyalangan
   * «soya bot»: `calibration.ts` → `botProfileOverride`). Berilmasa — daraja profili o‘zgarishsiz.
   */
  profile?: BotProfileOverride;
}

/** Kalibratsiya orqali almashtiriladigan profil maydonlari. */
export type BotProfileOverride = Partial<Pick<BotLevelProfile, 'wpm' | 'wordErrorRate' | 'restore' | 'restoreChance' | 'digraphFactor'>>;

export type BotTraceEntry =
  | { t: number; kind: 'plan'; mode: Mode; wordIndex: number; fromPos: number; len: number; factor: number; pace: number; errorAt: number | null }
  | { t: number; kind: 'error'; pos: number; expected: string; typed: string; pauseMs: number }
  | { t: number; kind: 'tactic'; decision: TacticDecision }
  | { t: number; kind: 'switch'; to: Mode }
  | { t: number; kind: 'select'; mode: Mode; wordIndex: number };

interface WordPlan {
  key: string;
  pos: number;
  len: number;
  errorAt: number | null;
  factor: number;
}

interface BotInternal {
  nextAtMs: number | null;
  plan: WordPlan | null;
  /** Temp regulyatori (o‘lchangan WPM maqsadga yaqin bo‘lsin). */
  pace: number;
  /** Sodda tiklash: shu `layersRestored` ga yetguncha tiklash. */
  restoreGoal: number | null;
  /** Ko‘rilgan zarar (yangi zarar bo‘lsagina tiklash haqida o‘ylanadi). */
  damageSeen: number;
}

export interface BotSnapshot {
  id: PlayerId;
  level: BotLevel;
  age: BotAgeGroup;
  words: string[];
  rng: RngState;
  st: BotInternal;
  /** Kalibratsiyalangan profil (bo‘lsa). */
  profile?: BotProfileOverride;
}

export class BotPlayer implements BattleAgent {
  readonly id: PlayerId;
  readonly level: BotLevel;
  readonly profile: BotLevelProfile;
  readonly age: BotAgeGroup;
  /** Botning 5 ta jon so‘zi (`createBattle` ga beriladi). */
  readonly words: string[];
  readonly trace: BotTraceEntry[] | null;
  private rng: Rng;
  private st: BotInternal;
  private penaltyMs = 0;
  private readonly override: BotProfileOverride | undefined;

  constructor(opts: BotPlayerOptions) {
    const age = opts.age ?? 'standard';
    if (!isBotLevelAllowed(opts.level, age)) throw new BotLevelNotAllowedError(opts.level, age);
    this.id = opts.id;
    this.level = opts.level;
    this.override = opts.profile ? { ...opts.profile } : undefined;
    this.profile = this.override ? Object.freeze({ ...BOT_LEVELS[opts.level], ...this.override }) : BOT_LEVELS[opts.level];
    this.age = age;
    this.words = opts.words ? [...opts.words] : botDeck(opts.seed, age, opts.deckGenerator);
    this.rng = new Rng(`${opts.seed}:bot:${opts.id}:${opts.level}`);
    this.st = { nextAtMs: null, plan: null, pace: 1, restoreGoal: null, damageSeen: 0 };
    this.trace = opts.trace ? [] : null;
  }

  static restore(snap: BotSnapshot, opts: { trace?: boolean } = {}): BotPlayer {
    const b = new BotPlayer({
      id: snap.id,
      level: snap.level,
      seed: 0,
      age: snap.age,
      words: snap.words,
      trace: opts.trace ?? false,
      ...(snap.profile ? { profile: snap.profile } : {}),
    });
    b.rng = Rng.fromState(snap.rng);
    b.st = structuredClone(snap.st);
    return b;
  }

  serialize(): BotSnapshot {
    return {
      id: this.id,
      level: this.level,
      age: this.age,
      words: [...this.words],
      rng: this.rng.state(),
      st: structuredClone(this.st),
      ...(this.override ? { profile: { ...this.override } } : {}),
    };
  }

  /** Bot uchun nominal tugma vaqti (ms). */
  get nominalKeyMs(): number {
    return nominalKeyMs(this.profile.wpm);
  }

  nextActionAtMs(): number {
    return this.st.nextAtMs ?? -Infinity;
  }

  tick(nowMs: number, snapshot: BattleState): BattleInput[] {
    if (snapshot.status !== 'active') {
      this.st.nextAtMs = Infinity;
      return [];
    }
    if (this.st.nextAtMs === null) {
      const [lo, hi] = this.profile.startDelayMs;
      this.st.nextAtMs = Math.max(nowMs, snapshot.startedAtMs) + Math.round(this.rng.uniform(lo, hi));
    }
    const out: BattleInput[] = [];
    let local = snapshot;
    for (let guard = 0; guard < 256 && this.st.nextAtMs <= nowMs; guard++) {
      if (local.status !== 'active') {
        this.st.nextAtMs = Infinity;
        break;
      }
      const t = Math.max(this.st.nextAtMs, local.nowMs);
      const d = this.decide(local, t);
      this.st.nextAtMs = Math.max(d.next, t + 1);
      if (d.input) {
        out.push(d.input);
        // O‘z harakatining natijasini ko‘rish uchun shu qoidalar bilan mahalliy qadam.
        local = step(local, d.input).state;
      }
    }
    return out;
  }

  // ───────────────────────── qaror ─────────────────────────

  private decide(s: BattleState, t: number): { input?: BattleInput; next: number } {
    const me = getPlayer(s, this.id);
    if (!me) throw new Error(`Bot ${this.id} bu jangda yo‘q.`);
    if (!me.connected) return { next: t + 500 };
    if (t < me.errorLockUntilMs) return { next: me.errorLockUntilMs };

    // Taktika faqat so‘z chegarasida (urinish yo‘q yoki boshida) — odam kabi.
    if (!me.attempt || me.attempt.pos === 0) {
      const obs = observe(s, this.id, t);
      const dec = this.tactics(obs);
      if (this.trace) this.trace.push({ t, kind: 'tactic', decision: dec });
      if (dec.mode !== me.mode) {
        // 1 s sovish qoidasi: muddat tugashini kutadi, hech qachon erta bosmaydi.
        if (t < me.modeCooldownUntilMs) return { next: me.modeCooldownUntilMs };
        if (this.trace) this.trace.push({ t, kind: 'switch', to: dec.mode });
        this.st.plan = null;
        return { input: { type: 'SWITCH_MODE', playerId: this.id, mode: dec.mode, nowMs: t }, next: t + this.actionDelay() };
      }
      if (dec.target !== null) {
        const current = me.attempt?.wordIndex ?? obs.me.defaultTarget;
        if (current !== dec.target) {
          if (this.trace) this.trace.push({ t, kind: 'select', mode: me.mode, wordIndex: dec.target });
          this.st.plan = null;
          return { input: { type: 'SELECT_TARGET', playerId: this.id, wordIndex: dec.target, nowMs: t }, next: t + Math.round(this.actionDelay() / 2) };
        }
      }
    }

    this.penaltyMs = s.rules.errorPenaltyMs;
    const cur = getCurrentTarget(s, this.id);
    if (!cur) return { next: t + 300 };
    const key = `${cur.mode}:${cur.ownerId}:${cur.wordIndex}`;
    let plan = this.st.plan;
    if (!plan || plan.key !== key || plan.pos !== cur.pos) plan = this.newPlan(key, cur.mode, cur.wordIndex, cur.word, cur.pos, me.stats, t);

    const chars = [...cur.word];
    const expected = chars[cur.pos]!;
    const nominal = this.nominalKeyMs;

    if (plan.errorAt === cur.pos) {
      // Xato so‘z o‘rtasida: qo‘shni tugma, so‘ng 180–400 ms pauza (xato jazosidan qisqa emas).
      const typed = wrongKeyFor(expected, (xs) => this.rng.pick(xs));
      const penalty = s.rules.errorPenaltyMs;
      const lo = Math.max(180, penalty + 1);
      const pauseMs = Math.round(lo <= 400 ? this.rng.uniform(lo, 400) : penalty + this.rng.uniform(1, 60));
      if (this.trace) this.trace.push({ t, kind: 'error', pos: cur.pos, expected, typed, pauseMs });
      this.st.plan = null; // yadro so‘zni boshidan boshlaydi — yangi urinish, yangi reja
      return { input: { type: 'KEY', playerId: this.id, key: typed, nowMs: t }, next: t + pauseMs };
    }

    plan.pos += 1;
    let next: number;
    if (plan.pos >= plan.len) {
      this.st.plan = null;
      next = t + Math.round(nominal * this.rng.uniform(1.0, 2.0)); // keyingi so‘zga qarash
    } else {
      this.st.plan = plan;
      let iv = (nominal / (plan.factor * this.st.pace)) * this.rng.uniform(0.8, 1.2);
      // Birikmaning ikkinchi tugmasi (oʻ, gʻ, sh, ch, ng): kalibratsiyalangan koeffitsient (standart 1 — o‘zgarishsiz).
      const df = this.profile.digraphFactor;
      if (df !== undefined && df !== 1 && isDigraphPair(chars[plan.pos - 1] ?? '', chars[plan.pos] ?? '')) iv *= df;
      next = t + Math.max(30, Math.round(iv));
    }
    return { input: { type: 'KEY', playerId: this.id, key: expected, nowMs: t }, next };
  }

  private newPlan(
    key: string,
    mode: Mode,
    wordIndex: number,
    word: string,
    fromPos: number,
    stats: { keystrokes: number; firstKeyAtMs: number | null },
    t: number,
  ): WordPlan {
    const len = [...word].length;
    // Temp: (1) oldindan hisob — so‘zlar orasidagi qarash va xato pauzasi
    // vaqtini so‘z ichidagi tugmalardan «qaytarib olish»; (2) yumshoq teskari
    // aloqa — haqiqiy/ideal vaqt nisbati (proporsional, to‘planmaydi).
    const nominal = this.nominalKeyMs;
    const pauseMean = 0.5 * (Math.max(180, this.penaltyMs + 1) + 400);
    const overhead = 0.5 + this.profile.wordErrorRate * Math.max(0, pauseMean / nominal - 1);
    const ff = len > 1 ? (len - 1) / Math.max(0.5 * (len - 1), len - 1 - overhead) : 1;
    let fb = 1;
    if (stats.firstKeyAtMs !== null && stats.keystrokes >= 8) {
      const ideal = (stats.keystrokes - 1) * nominal;
      const actual = Math.max(1, t - stats.firstKeyAtMs);
      fb = Math.min(1.3, Math.max(0.8, Math.pow(actual / ideal, 0.8)));
    }
    this.st.pace = ff * fb;
    const factor = this.rng.uniform(0.85, 1.15); // so‘z tezligi ±15%
    let errorAt: number | null = null;
    if (this.rng.chance(this.profile.wordErrorRate)) {
      const lo = Math.max(1, Math.round(len * 0.25));
      const hi = Math.max(lo, Math.min(len - 2, Math.round(len * 0.75)));
      const from = Math.max(lo, fromPos);
      if (from <= hi) errorAt = this.rng.int(from, hi);
    }
    const plan = { key, pos: fromPos, len, errorAt, factor };
    if (this.trace) this.trace.push({ t, kind: 'plan', mode, wordIndex, fromPos, len, factor, pace: this.st.pace, errorAt });
    return plan;
  }

  private actionDelay(): number {
    const [lo, hi] = this.profile.actionDelayMs;
    return Math.round(this.rng.uniform(lo, hi));
  }

  private tactics(obs: Observation): TacticDecision {
    const behavior = this.profile.restore;
    const attackDefault: TacticDecision = { mode: 'attack', target: null, reason: 'default' };
    if (behavior === 'never') return attackDefault;
    if (behavior === 'smart') {
      const myRate = (1 / this.nominalKeyMs) * (1 - this.profile.wordErrorRate * 0.5);
      const switchCost = obs.rules.modeSwitchCooldownMs + this.profile.actionDelayMs[1];
      const d = decideSmart(obs, myRate, switchCost);
      return d.mode === 'attack' ? { ...d, target: pickAttackTarget(obs) } : d;
    }
    // rare / basic: yangi zarar ko‘rilganda ehtimol bilan bitta qatlam tiklaydi.
    const damage = obs.me.words.reduce((s, w) => s + (w.maxLayers - w.layers), 0);
    const canRestore = restorableWords(obs).length > 0;
    if (damage > this.st.damageSeen) {
      this.st.damageSeen = damage;
      if (this.st.restoreGoal === null && canRestore && this.rng.chance(this.profile.restoreChance)) {
        this.st.restoreGoal = obs.me.layersRestored + 1;
      }
    }
    if (this.st.restoreGoal !== null) {
      if (obs.me.layersRestored >= this.st.restoreGoal || !canRestore) {
        this.st.restoreGoal = null;
        return { mode: 'attack', target: null, reason: 'restore_done' };
      }
      return { mode: 'restore', target: null, reason: 'naive_restore' };
    }
    return attackDefault;
  }
}

export function createBotPlayer(opts: BotPlayerOptions): BotPlayer {
  return new BotPlayer(opts);
}

/** Bolalar rejimi uchun qulay: `AgeMode` dan bot yosh guruhi. */
export function botAgeFromBattle(ageMode: AgeMode): BotAgeGroup {
  return ageMode;
}
