/**
 * Offline jang simulyatori: agentlarni (botlar, skriptlangan o‘yinchilar)
 * vaqt tartibida `@teztype/core` ga ulaydi. Sozlash, bot-vs-bot va testlar uchun.
 */

import {
  createBattle,
  getCurrentTarget,
  getPlayer,
  step,
  type BattleInput,
  type BattleState,
  type CreateBattleParams,
  type PlayerId,
  type TypingEvent,
} from '@teztype/core';
import type { BattleAgent } from './bot.js';

export interface RunBattleOptions {
  params: CreateBattleParams;
  agents: readonly BattleAgent[];
  /** Simulyatsiya chegarasi (cheksiz vaqtli jang uchun majburiy to‘xtash). */
  maxMs?: number;
  /**
   * Berilsa — o‘yin sikli kabi har `frameMs` da `tick` chaqiriladi (masalan 16).
   * Berilmasa — har bir agent aynan o‘z `nextActionAtMs` vaqtida chaqiriladi.
   */
  frameMs?: number;
}

export interface RunBattleResult {
  state: BattleState;
  events: TypingEvent[];
  inputs: BattleInput[];
}

export function runBattle(opts: RunBattleOptions): RunBattleResult {
  let { state, events } = createBattle(opts.params);
  const all: TypingEvent[] = [...events];
  const inputs: BattleInput[] = [];
  const start = opts.params.nowMs;
  const maxT = start + (opts.maxMs ?? 30 * 60_000);

  const apply = (input: BattleInput) => {
    const r = step(state, input);
    state = r.state;
    all.push(...r.events);
    inputs.push(input);
  };

  // Har bir agent jang boshida bir marta «ko‘radi».
  for (const a of opts.agents) for (const i of a.tick(start, state)) apply(i);

  let t = start;
  for (let guard = 0; state.status === 'active' && guard < 2_000_000; guard++) {
    if (opts.frameMs) {
      t += opts.frameMs;
    } else {
      t = Math.min(...opts.agents.map((a) => a.nextActionAtMs()));
      if (!Number.isFinite(t)) t = state.endsAtMs ?? maxT;
      t = Math.max(t, state.nowMs);
    }
    if (state.endsAtMs !== null && t >= state.endsAtMs) {
      // Kadr rejimida muddatgacha qolgan harakatlar oxirgi marta bajariladi.
      if (opts.frameMs) for (const a of opts.agents) for (const i of a.tick(state.endsAtMs - 1, state)) apply(i);
      if (state.status === 'active') {
        const r = step(state, { type: 'TICK', nowMs: state.endsAtMs });
        state = r.state;
        all.push(...r.events);
      }
      break;
    }
    if (t > maxT) break;
    for (const a of opts.agents) {
      if (a.nextActionAtMs() <= t) for (const i of a.tick(t, state)) apply(i);
      if (state.status !== 'active') break;
    }
  }
  return { state, events: all, inputs };
}

/**
 * Oddiy skriptlangan raqib: doimiy tezlikda, xatosiz, faqat hujum qiladi.
 * `startAtMs`/`stopAtMs` bilan faollik oynasi beriladi.
 */
export class ScriptedTypist implements BattleAgent {
  private next: number;
  constructor(
    readonly id: PlayerId,
    private readonly opts: { keyMs: number; startAtMs?: number; stopAtMs?: number; targetWord?: number } = { keyMs: 200 },
  ) {
    this.next = opts.startAtMs ?? 0;
  }

  nextActionAtMs(): number {
    return this.next;
  }

  tick(nowMs: number, s: BattleState): BattleInput[] {
    if (s.status !== 'active' || this.next > nowMs) return [];
    if (this.opts.stopAtMs !== undefined && nowMs >= this.opts.stopAtMs) {
      this.next = Infinity;
      return [];
    }
    const t = Math.max(this.next, s.nowMs);
    this.next = t + this.opts.keyMs;
    const me = getPlayer(s, this.id)!;
    if (me.mode !== 'attack') return [{ type: 'SWITCH_MODE', playerId: this.id, mode: 'attack', nowMs: t }];
    if (this.opts.targetWord !== undefined && !me.attempt) {
      const opp = s.players.find((p) => p.id !== this.id)!;
      if (!opp.words[this.opts.targetWord]?.lost && me.selectedTarget.attack !== this.opts.targetWord) {
        return [{ type: 'SELECT_TARGET', playerId: this.id, wordIndex: this.opts.targetWord, nowMs: t }];
      }
    }
    const cur = getCurrentTarget(s, this.id);
    if (!cur) return [];
    return [{ type: 'KEY', playerId: this.id, key: [...cur.word][cur.pos]!, nowMs: t }];
  }
}

/** Hech narsa qilmaydigan raqib (botning sof tezligini o‘lchash uchun). */
export class IdleAgent implements BattleAgent {
  constructor(readonly id: PlayerId) {}
  nextActionAtMs(): number {
    return Infinity;
  }
  tick(): BattleInput[] {
    return [];
  }
}
