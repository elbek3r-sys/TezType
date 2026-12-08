import { describe, expect, it } from 'vitest';
import { createBattle, replay, step } from '../src/engine.js';
import type { BattleInput, BattleState } from '../src/types.js';
import { A_WORDS, B_WORDS } from './helpers.js';

const params = {
  matchId: 'm_det',
  arena: 'bot' as const,
  players: [
    { id: 'A', words: A_WORDS },
    { id: 'B', words: B_WORDS },
  ] as [{ id: string; words: string[] }, { id: string; words: string[] }],
  nowMs: 0,
};

/** Soxta tasodifiy (deterministik) kirishlar generatori. */
function scriptedInputs(seed: number, n: number): BattleInput[] {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const letters = 'abdhiklmnoqrstuvxyz\'';
  const out: BattleInput[] = [];
  let t = 0;
  for (let i = 0; i < n; i++) {
    t += Math.floor(rnd() * 400);
    const pid = rnd() < 0.5 ? 'A' : 'B';
    const r = rnd();
    if (r < 0.03) out.push({ type: 'SWITCH_MODE', playerId: pid, nowMs: t });
    else if (r < 0.05) out.push({ type: 'SELECT_TARGET', playerId: pid, wordIndex: Math.floor(rnd() * 5), nowMs: t });
    else out.push({ type: 'KEY', playerId: pid, key: letters[Math.floor(rnd() * letters.length)]!, nowMs: t });
  }
  return out;
}

/** Botga o‘xshash: maqsad so‘zni to‘g‘ri yozadi, vaqti-vaqti bilan xato qiladi. */
function botInputs(): BattleInput[] {
  let s = createBattle(params).state;
  const inputs: BattleInput[] = [];
  let t = 0;
  for (let i = 0; i < 2000 && s.status === 'active'; i++) {
    const pid = i % 2 === 0 ? 'A' : 'B';
    const p = s.players.find((x) => x.id === pid)!;
    const opp = s.players.find((x) => x.id !== pid)!;
    t += 70 + (i % 7) * 20;
    let input: BattleInput;
    if (i % 97 === 50) input = { type: 'SWITCH_MODE', playerId: pid, nowMs: t };
    else {
      const owner = p.mode === 'attack' ? opp : p;
      const idx = p.attempt?.wordIndex ?? owner.words.findIndex((w) => !w.lost && (p.mode === 'attack' || w.layers < w.maxLayers));
      const word = owner.words[Math.max(0, idx)]!.text;
      const ch = i % 41 === 0 ? 'z' : ([...word][p.attempt?.pos ?? 0] ?? 'a');
      input = { type: 'KEY', playerId: pid, key: ch, nowMs: t };
    }
    inputs.push(input);
    s = step(s, input).state;
  }
  inputs.push({ type: 'TICK', nowMs: t + 200_000 });
  return inputs;
}

describe('determinizm', () => {
  it('bir xil kirishlar — bir xil holat va hodisalar', () => {
    for (const inputs of [scriptedInputs(42, 3000), botInputs()]) {
      const r1 = replay(params, inputs);
      const r2 = replay(params, inputs);
      expect(r1.state).toEqual(r2.state);
      expect(r1.events).toEqual(r2.events);
    }
  });

  it('bot jangi oxirigacha yetadi va BATTLE_END bitta', () => {
    const r = replay(params, botInputs());
    expect(r.state.status).toBe('ended');
    expect(r.events.filter((e) => e.type === 'BATTLE_END')).toHaveLength(1);
    const seqs = r.events.map((e) => e.seq);
    expect(seqs).toEqual(seqs.map((_, i) => i + 1));
  });

  it('kirish holati o‘zgartirilmaydi', () => {
    let s = createBattle(params).state;
    for (const input of scriptedInputs(7, 500)) {
      const snapshot = JSON.stringify(s);
      const next = step(s, input).state;
      expect(JSON.stringify(s)).toBe(snapshot);
      s = next;
    }
  });

  it('holat JSON orqali serializatsiya qilinadi va davom ettiriladi', () => {
    const inputs = scriptedInputs(99, 2000);
    const full = replay(params, inputs);
    let s: BattleState = createBattle(params).state;
    inputs.forEach((input, i) => {
      if (i % 50 === 0) s = JSON.parse(JSON.stringify(s));
      s = step(s, input).state;
    });
    expect(s).toEqual(full.state);
  });

  it('natija TICK chastotasiga bog‘liq emas', () => {
    const inputs = scriptedInputs(1234, 1500);
    const withTicks: BattleInput[] = [];
    let last = 0;
    for (const input of inputs) {
      for (let t = last + 37; t < input.nowMs; t += 37) withTicks.push({ type: 'TICK', nowMs: t });
      withTicks.push(input);
      last = input.nowMs;
    }
    const end = { type: 'TICK' as const, nowMs: last + 400_000 };
    const a = replay(params, [...inputs, end]);
    const b = replay(params, [...withTicks, end]);
    expect(b.state).toEqual(a.state);
    expect(b.events).toEqual(a.events);
  });

  it('vaqt orqaga ketsa kirish rad etiladi', () => {
    const { state } = createBattle({ ...params, nowMs: 1000 });
    const r = step(state, { type: 'KEY', playerId: 'A', key: 'b', nowMs: 999 });
    expect(r.events[0]).toMatchObject({ type: 'INPUT_IGNORED', reason: 'time_regression' });
    expect(r.state.players[0].stats.keystrokes).toBe(0);
  });
});
