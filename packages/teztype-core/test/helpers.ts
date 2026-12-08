import { createBattle, step, type CreateBattleParams } from '../src/engine.js';
import type { TypingEvent } from '../src/events.js';
import type { BattleInput, BattleState, PlayerId } from '../src/types.js';

export const A_WORDS = ['kitob', 'maktab', 'daftar', 'quyosh', "o'qituvchi"]; // 33
export const B_WORDS = ['bahor', 'yulduz', 'osmon', 'kapalak', 'olmaxon']; // 30

export function newBattle(over: Partial<CreateBattleParams> = {}) {
  return createBattle({
    matchId: 'm_1',
    arena: 'bot',
    players: [
      { id: 'A', words: A_WORDS },
      { id: 'B', words: B_WORDS },
    ],
    nowMs: 0,
    ...over,
  });
}

/** Kirishlarni ketma-ket bajaruvchi kichik yordamchi. */
export class Sim {
  events: TypingEvent[] = [];
  constructor(
    public state: BattleState,
    public t = 0,
  ) {}

  static create(over: Partial<CreateBattleParams> = {}) {
    const r = newBattle(over);
    const sim = new Sim(r.state, over.nowMs ?? 0);
    sim.events.push(...r.events);
    return sim;
  }

  send(input: BattleInput): TypingEvent[] {
    const r = step(this.state, input);
    this.state = r.state;
    this.t = Math.max(this.t, input.nowMs);
    this.events.push(...r.events);
    return r.events;
  }

  /** Matnni harfma-harf yozadi (har tugma orasida `gap` ms). */
  type(playerId: PlayerId, text: string, gap = 100): TypingEvent[] {
    const out: TypingEvent[] = [];
    for (const ch of [...text]) {
      this.t += gap;
      out.push(...this.send({ type: 'KEY', playerId, key: ch, nowMs: this.t }));
    }
    return out;
  }

  switchMode(playerId: PlayerId, at = this.t, mode?: 'attack' | 'restore') {
    this.t = at;
    return this.send({ type: 'SWITCH_MODE', playerId, nowMs: at, ...(mode ? { mode } : {}) });
  }

  tick(at: number) {
    this.t = at;
    return this.send({ type: 'TICK', nowMs: at });
  }

  wait(ms: number) {
    return this.tick(this.t + ms);
  }

  player(id: PlayerId) {
    return this.state.players.find((p) => p.id === id)!;
  }
}

export const ofType = <T extends TypingEvent['type']>(events: TypingEvent[], type: T) =>
  events.filter((e): e is Extract<TypingEvent, { type: T }> => e.type === type);
