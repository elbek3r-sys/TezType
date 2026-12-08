/** Server hodisalaridan ko‘rinish qurish: haqiqiy core hodisalari bilan core holatiga solishtiriladi. */
import { createBattle, step, type BattleInput, type BattleState, type TypingEvent } from '@teztype/core';
import type { BattleView } from '@teztype/protocol';
import { describe, expect, it } from 'vitest';
import { applyEvents, battleClock, startOnlineBattle } from '../src/controller/online';
import { WORDS } from './helpers';

const OPP = ['bahor', 'yulduz', 'olmaxon', 'kapalak', 'shamol'];

function hide(s: BattleState, you: string): BattleView {
  const v = structuredClone(s) as BattleView;
  for (const p of v.players) if (p.id !== you) {
    p.attempt = null;
    p.parked = null;
  }
  return v;
}

describe('online view reducer', () => {
  it('core hodisalaridan qatlam, yo‘qotish, soya, rejim va natija to‘g‘ri tiklanadi', () => {
    let { state, events } = createBattle({ matchId: 'm', arena: 'public', players: [{ id: 'me', words: WORDS }, { id: 'op', words: OPP }], nowMs: 0 });
    const start = hide(state, 'me');
    const all: TypingEvent[] = [...events];
    const inputs: BattleInput[] = [];
    let t = 100;
    // op «bahor»… emas: op hujumi — me ning 0-so‘zi "kitob" ni 3 marta yozib yo‘qotadi; me tiklashga o‘tadi.
    for (let r = 0; r < 2; r++) for (const k of 'kitob') inputs.push({ type: 'KEY', playerId: 'op', key: k, nowMs: (t += 120) });
    inputs.push({ type: 'SWITCH_MODE', playerId: 'me', mode: 'restore', nowMs: (t += 50) });
    for (const k of 'kit') inputs.push({ type: 'KEY', playerId: 'me', key: k, nowMs: (t += 150) });
    inputs.push({ type: 'SWITCH_MODE', playerId: 'me', mode: 'attack', nowMs: (t += 1200) });
    for (const k of 'bax') inputs.push({ type: 'KEY', playerId: 'me', key: k, nowMs: (t += 150) });
    for (const k of 'kitob') inputs.push({ type: 'KEY', playerId: 'op', key: k, nowMs: (t += 120) });
    inputs.push({ type: 'TICK', nowMs: 4 * 60_000 });
    for (const i of inputs) {
      const r = step(state, i);
      state = r.state;
      all.push(...r.events);
    }
    let ob = startOnlineBattle('m', 'me', start, 0, 5000);
    // Paketlarga bo‘lib, takrorlar bilan:
    ob = applyEvents(ob, all.slice(0, 20));
    ob = applyEvents(ob, all.slice(10));
    const v = ob.view;
    for (let i = 0; i < 2; i++) {
      expect(v.players[i]!.words.map((w) => [w.layers, w.lost])).toEqual(state.players[i]!.words.map((w) => [w.layers, w.lost]));
      expect(v.players[i]!.mode).toBe(state.players[i]!.mode);
      expect(v.players[i]!.stats.keystrokes).toBe(state.players[i]!.stats.keystrokes);
      expect(v.players[i]!.stats.errors).toBe(state.players[i]!.stats.errors);
    }
    expect(v.players[0]!.words[0]!.lost).toBe(true);
    expect(v.status).toBe('ended');
    expect(ob.result).toEqual(state.result);
    expect(v.seq).toBe(state.seq);
    expect(ob.events).toHaveLength(all.length - 1); // SESSION_START (seq ≤ view.seq) qo‘shilmaydi
    expect(battleClock(ob, 6000)).toBe(1000);
  });
});
