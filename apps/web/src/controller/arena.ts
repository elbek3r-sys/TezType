/**
 * ArenaMatch — mahalliy (oflayn) Bot Arena jangi.
 *
 * `@teztype/core` holat mashinasi + `@teztype/bot-ai` BotPlayer. Barcha
 * kirishlar (o‘yinchi tugmalari va bot harakatlari) va yadro hodisalari
 * (SESSION_START → FIRST_KEY → KEY_CHECK → SHADOW_UPDATE → MODE_SWITCH → …
 * → BATTLE_END) to‘liq yoziladi: jang yakunida `sessionLog()` haqiqiy
 * loglardan kalibratsiya uchun sessiya logini quradi.
 *
 * Vaqt tashqaridan (`performance.now()` yoki testda soxta soat) beriladi;
 * kech kelgan hodisa vaqti holat vaqtidan orqada bo‘lsa — holat vaqtiga
 * tenglashtiriladi (yadro `time_regression` bilan rad etmasin).
 */

import {
  botOptionsFromCalibration,
  buildSessionLog,
  createBotPlayer,
  type BotCalibrationProfile,
  type BotPlayer,
  type SessionLog,
} from '@teztype/bot-ai';
import {
  createBattle,
  getPlayer,
  step,
  type AgeMode,
  type BattleInput,
  type BattleResult,
  type BattleState,
  type Mode,
  type PlayerId,
  type PlayerSummary,
  type TypingEvent,
} from '@teztype/core';

export interface ArenaMatchOptions {
  matchId: string;
  playerId: PlayerId;
  playerWords: readonly string[];
  ageMode: AgeMode;
  nowMs: number;
  /** Oddiy daraja (1–6) yoki kalibratsiyalangan soya bot. */
  bot: { level: number; seed: string | number } | { calibration: BotCalibrationProfile; seed: string | number };
}

export const BOT_ID = 'bot';

export class ArenaMatch {
  readonly matchId: string;
  readonly playerId: PlayerId;
  readonly bot: BotPlayer;
  readonly isShadowBot: boolean;
  state: BattleState;
  readonly events: TypingEvent[] = [];
  readonly inputs: BattleInput[] = [];
  /** Har o‘zgarishda oshadi (UI qayta chizish uchun). */
  version = 0;

  constructor(opts: ArenaMatchOptions) {
    this.matchId = opts.matchId;
    this.playerId = opts.playerId;
    if (opts.playerId === BOT_ID) throw new Error('Oʻyinchi id si "bot" boʻlishi mumkin emas.');
    if ('calibration' in opts.bot) {
      const o = botOptionsFromCalibration(opts.bot.calibration, opts.ageMode);
      this.bot = createBotPlayer({ id: BOT_ID, level: o.level, seed: opts.bot.seed, age: opts.ageMode, profile: o.profile });
      this.isShadowBot = true;
    } else {
      this.bot = createBotPlayer({ id: BOT_ID, level: opts.bot.level, seed: opts.bot.seed, age: opts.ageMode });
      this.isShadowBot = false;
    }
    const r = createBattle({
      matchId: opts.matchId,
      arena: 'bot',
      ageMode: opts.ageMode,
      players: [
        { id: opts.playerId, words: opts.playerWords },
        { id: BOT_ID, words: this.bot.words },
      ],
      nowMs: opts.nowMs,
    });
    this.state = r.state;
    this.events.push(...r.events);
  }

  get ended(): boolean {
    return this.state.status === 'ended';
  }

  get result(): BattleResult | null {
    return this.state.result;
  }

  private apply(input: BattleInput): TypingEvent[] {
    const r = step(this.state, input);
    this.state = r.state;
    this.events.push(...r.events);
    this.inputs.push(input);
    this.version++;
    return r.events;
  }

  /** Bot harakatlari va taymerlarni `nowMs` gacha yurgizadi. */
  tick(nowMs: number): TypingEvent[] {
    if (this.ended) return [];
    const t = Math.max(nowMs, this.state.nowMs);
    const out: TypingEvent[] = [];
    for (const input of this.bot.tick(t, this.state)) {
      out.push(...this.apply(input));
      if (this.ended) return out;
    }
    if (t > this.state.nowMs) out.push(...this.apply({ type: 'TICK', nowMs: t }));
    return out;
  }

  /** O‘yinchi tugmasi: avval shu vaqtgacha bo‘lgan bot harakatlari, so‘ng tugma. */
  key(key: string, nowMs: number): TypingEvent[] {
    const pre = this.tick(nowMs);
    if (this.ended) return pre;
    return [...pre, ...this.apply({ type: 'KEY', playerId: this.playerId, key, nowMs: this.state.nowMs })];
  }

  switchMode(nowMs: number, mode?: Mode): TypingEvent[] {
    const pre = this.tick(nowMs);
    if (this.ended) return pre;
    return [...pre, ...this.apply({ type: 'SWITCH_MODE', playerId: this.playerId, nowMs: this.state.nowMs, ...(mode ? { mode } : {}) })];
  }

  selectTarget(wordIndex: number, nowMs: number): TypingEvent[] {
    const pre = this.tick(nowMs);
    if (this.ended) return pre;
    return [...pre, ...this.apply({ type: 'SELECT_TARGET', playerId: this.playerId, wordIndex, nowMs: this.state.nowMs })];
  }

  /** O‘yinchi jangdan chiqdi: uzilish (15 s dan keyin texnik mag‘lubiyat). */
  leave(nowMs: number): void {
    if (!this.ended) this.apply({ type: 'DISCONNECT', playerId: this.playerId, nowMs: Math.max(nowMs, this.state.nowMs) });
  }

  /**
   * Jangdan chiqish / yakunlashni majburlash: o‘yinchi uziladi va 15 s uzilish
   * muddati o‘tkaziladi — yadro qoidasi bo‘yicha texnik mag‘lubiyat.
   */
  finish(nowMs: number): void {
    if (this.ended) return;
    const t = Math.max(nowMs, this.state.nowMs);
    this.leave(t);
    this.tick(t + this.state.rules.disconnectTimeoutMs + 1);
  }

  me(): PlayerSummary | null {
    return this.result?.players.find((p) => p.playerId === this.playerId) ?? null;
  }

  /** O‘yinchining haqiqiy sessiya logi (kalibratsiya uchun). */
  sessionLog(): SessionLog {
    return buildSessionLog(this.events, this.playerId, { restoreLimit: this.state.rules.restoreLimit });
  }

  /** Botning sessiya logi (diagnostika: soya bot qanchalik o‘xshash). */
  botLog(): SessionLog {
    return buildSessionLog(this.events, BOT_ID, { restoreLimit: this.state.rules.restoreLimit });
  }

  playerState() {
    return getPlayer(this.state, this.playerId)!;
  }
}
