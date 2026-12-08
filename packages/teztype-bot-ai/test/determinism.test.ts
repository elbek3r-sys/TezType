import { createBattle, replay, step, type BattleInput } from '@teztype/core';
import { describe, expect, it } from 'vitest';
import { BotPlayer, createBotPlayer, runBattle, Rng, type BotLevel } from '../src/index.js';
import { duel, HUMAN_WORDS, ignoredFor, seeds } from './helpers.js';

describe('Determinizm', () => {
  it('bir xil seed — aynan bir xil kirishlar va natija', () => {
    const a = duel({ level: 4, seed: 'same', opponent: { keyMs: 220 } });
    const b = duel({ level: 4, seed: 'same', opponent: { keyMs: 220 } });
    expect(a.result.inputs).toEqual(b.result.inputs);
    expect(a.result.state.result).toEqual(b.result.state.result);
  });

  it('boshqa seed — boshqa jang', () => {
    const a = duel({ level: 4, seed: 'one' });
    const b = duel({ level: 4, seed: 'two' });
    expect(a.botInputs).not.toEqual(b.botInputs);
  });

  it('kirishlar yadroning replay i bilan aynan qayta o‘ynaladi', () => {
    const bot = createBotPlayer({ id: 'bot', level: 5, seed: 'rp' });
    const params = { matchId: 'rp', arena: 'bot' as const, players: [{ id: 'h', words: HUMAN_WORDS }, { id: 'bot', words: bot.words }] as [{ id: string; words: string[] }, { id: string; words: string[] }], nowMs: 0 };
    const r = runBattle({ params, agents: [bot] });
    const rr = replay(params, r.inputs);
    expect(rr.state.result).toEqual(r.state.result);
  });

  it('serialize/restore: o‘rtada saqlab tiklangan bot xuddi shunday davom etadi', () => {
    const mk = () => createBotPlayer({ id: 'bot', level: 3, seed: 'ser' });
    let { state } = createBattle({ matchId: 's', arena: 'bot', players: [{ id: 'h', words: HUMAN_WORDS }, { id: 'bot', words: mk().words }], nowMs: 0 });
    const a = mk();
    const out: BattleInput[] = [];
    let b: BotPlayer | null = null;
    let sB = state;
    const outB: BattleInput[] = [];
    for (let t = 0; t <= 20_000; t += 50) {
      if (t === 5_000) {
        b = BotPlayer.restore(JSON.parse(JSON.stringify(a.serialize())));
        sB = state;
      }
      for (const i of a.tick(t, state)) { out.push(i); state = step(state, i).state; }
      if (b) for (const i of b.tick(t, sB)) { outB.push(i); sB = step(sB, i).state; }
    }
    const after = out.filter((i) => i.nowMs >= 5_000);
    expect(outB).toEqual(after);
    expect(after.length).toBeGreaterThan(10);
  });

  it('tick() kirish holatini o‘zgartirmaydi', () => {
    const bot = createBotPlayer({ id: 'bot', level: 6, seed: 'mut' });
    const { state } = createBattle({ matchId: 'x', arena: 'bot', players: [{ id: 'h', words: HUMAN_WORDS }, { id: 'bot', words: bot.words }], nowMs: 0 });
    const snap = JSON.stringify(state);
    bot.tick(0, state);
    bot.tick(5_000, state);
    expect(JSON.stringify(state)).toBe(snap);
  });

  it('kam chaqirilganda ham (har 500 ms) kirishlar vaqti hech qachon orqaga ketmaydi', () => {
    for (const level of [1, 3, 6] as BotLevel[]) {
      const d = duel({ level, seed: `coarse${level}`, frameMs: 500, opponent: { keyMs: 300 } });
      expect(ignoredFor(d)).toEqual([]);
      const ts = d.result.inputs.map((i) => i.nowMs);
      for (let i = 1; i < ts.length; i++) expect(ts[i]!).toBeGreaterThanOrEqual(ts[i - 1]!);
    }
  });

  it('jang tugagach bot hech narsa yubormaydi', () => {
    const d = duel({ level: 6, seed: 'end' });
    const bot = d.bot;
    expect(bot.tick(d.result.state.nowMs + 10_000, d.result.state)).toEqual([]);
    expect(bot.nextActionAtMs()).toBe(Infinity);
  });

  it('RNG: seed bilan takrorlanadi, holati saqlanadi', () => {
    const a = new Rng('x');
    const b = new Rng('x');
    const xs = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(xs);
    const c = Rng.fromState(a.state());
    expect(c.next()).toBe(a.next());
    for (let i = 0; i < 1000; i++) {
      const v = a.int(3, 7);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
    }
  });
});

describe('Bot vs bot', () => {
  function vs(la: BotLevel, lb: BotLevel, seed: string) {
    const a = createBotPlayer({ id: 'A', level: la, seed: `${seed}a` });
    const b = createBotPlayer({ id: 'B', level: lb, seed: `${seed}b` });
    const r = runBattle({
      params: { matchId: seed, arena: 'public', players: [{ id: 'A', words: a.words }, { id: 'B', words: b.words }], nowMs: 0 },
      agents: [a, b],
    });
    expect(r.events.filter((e) => e.type === 'INPUT_IGNORED')).toEqual([]);
    return r.state.result!;
  }

  it('Afsona (6) har doim Yangi (1) ni yutadi', () => {
    for (const s of seeds(10, 'x')) expect(vs(6, 1, s).winnerId).toBe('A');
  });

  it('har bir daraja bir pog‘ona pastini ko‘pincha yutadi (≥ 70%)', () => {
    for (let l = 1; l < 6; l++) {
      let wins = 0;
      for (const s of seeds(20, `l${l}_`)) if (vs((l + 1) as BotLevel, l as BotLevel, s).winnerId === 'A') wins++;
      expect(wins, `${l + 1} vs ${l}`).toBeGreaterThanOrEqual(14);
    }
  });

  it('bolalar rejimi: cheksiz vaqt, 1–3 darajali botlar o‘zaro jangni tugatadi', () => {
    const a = createBotPlayer({ id: 'A', level: 3, seed: 'ka', age: 'kids' });
    const b = createBotPlayer({ id: 'B', level: 1, seed: 'kb', age: 'kids' });
    const r = runBattle({ params: { matchId: 'k', arena: 'bot', ageMode: 'kids', players: [{ id: 'A', words: a.words }, { id: 'B', words: b.words }], nowMs: 0 }, agents: [a, b] });
    expect(r.state.endsAtMs).toBeNull();
    expect(r.state.result!.reason).toBe('all_words_lost');
  });
});
