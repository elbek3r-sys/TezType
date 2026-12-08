import { describe, expect, it } from 'vitest';
import { getCurrentTarget } from '../src/engine.js';
import { ofType, Sim } from './helpers.js';

/** B hujum qilib A ning so‘zlarini zaiflashtiradi. */
function damaged() {
  const sim = Sim.create();
  sim.type('B', 'kitobkitob'); // kitob: 1 qatlam
  sim.send({ type: 'SELECT_TARGET', playerId: 'B', wordIndex: 1, nowMs: sim.t + 1 });
  sim.type('B', 'maktabmaktab'); // maktab: 1
  sim.send({ type: 'SELECT_TARGET', playerId: 'B', wordIndex: 2, nowMs: sim.t + 1 });
  sim.type('B', 'daftar'); // daftar: 2
  sim.switchMode('A', sim.t + 1, 'restore');
  sim.t += 1000;
  return sim;
}

describe('tiklash rejimi', () => {
  it('avval eng zaiflashgan so‘z tanlanadi', () => {
    const sim = damaged();
    expect(sim.player('A').words.map((w) => w.layers)).toEqual([1, 1, 2, 3, 3]);
    expect(getCurrentTarget(sim.state, 'A')).toMatchObject({ mode: 'restore', ownerId: 'A', wordIndex: 0 });
  });

  it('1 qatlam = o‘z so‘zini 2 marta ketma-ket xatosiz yozish', () => {
    const sim = damaged();
    const first = sim.type('A', 'kitob');
    expect(ofType(first, 'WORD_DONE')[0]).toMatchObject({ mode: 'restore', restoreStreak: 1, restoreRequired: 2 });
    expect(ofType(first, 'LAYER_CHANGE')).toHaveLength(0);
    expect(ofType(first, 'SHADOW_UPDATE')).toHaveLength(0);
    const second = sim.type('A', 'kitob');
    expect(ofType(second, 'LAYER_CHANGE')[0]).toMatchObject({ ownerId: 'A', wordIndex: 0, delta: 1, layers: 2, cause: 'restore' });
    expect(sim.player('A').layersRestored).toBe(1);
  });

  it('tiklashda hujum qilinmaydi (raqib so‘zlari o‘zgarmaydi)', () => {
    const sim = damaged();
    const before = sim.player('B').words.map((w) => w.layers);
    sim.type('A', 'kitobkitob');
    expect(sim.player('B').words.map((w) => w.layers)).toEqual(before);
  });

  it('xato ketma-ketlikni nolga tushiradi', () => {
    const sim = damaged();
    sim.type('A', 'kitob');
    sim.type('A', 'kx');
    sim.t += 300;
    const ev = sim.type('A', 'kitob');
    expect(ofType(ev, 'WORD_DONE')[0]).toMatchObject({ restoreStreak: 1 });
    expect(sim.player('A').words[0]!.layers).toBe(1);
  });

  it('rejim almashtirilganda ketma-ketlik nolga tushadi (config qarori)', () => {
    const sim = damaged();
    sim.type('A', 'kitob'); // streak 1
    sim.switchMode('A', sim.t + 1100); // → attack
    sim.switchMode('A', sim.t + 1100); // → restore
    const ev = sim.type('A', 'kitob');
    expect(ofType(ev, 'WORD_DONE')[0]).toMatchObject({ restoreStreak: 1 });
    expect(sim.player('A').words[0]!.layers).toBe(1);
  });

  it('config: resetStreakOnModeSwitch=false bo‘lsa ketma-ketlik saqlanadi', () => {
    const sim = Sim.create({ config: { restore: { resetStreakOnModeSwitch: false } } });
    sim.type('B', 'kitob');
    sim.switchMode('A', sim.t + 1, 'restore');
    sim.type('A', 'kitob');
    sim.switchMode('A', sim.t + 1100);
    sim.switchMode('A', sim.t + 1100);
    const ev = sim.type('A', 'kitob');
    expect(ofType(ev, 'LAYER_CHANGE')[0]).toMatchObject({ delta: 1, layers: 3 });
  });

  it('jangda ko‘pi bilan 4 qatlam tiklanadi', () => {
    const sim = damaged();
    for (let i = 0; i < 4; i++) {
      const target = getCurrentTarget(sim.state, 'A')!;
      sim.type('A', target.word + target.word);
    }
    expect(sim.player('A').layersRestored).toBe(4);
    expect(sim.player('A').words.map((w) => w.layers)).toEqual([3, 3, 2, 3, 3]);
    expect(getCurrentTarget(sim.state, 'A')).toBeNull();
    expect(sim.type('A', 'd')[0]).toMatchObject({ type: 'INPUT_IGNORED', reason: 'no_target' });
  });

  it('to‘liq qatlamli so‘zni tiklab bo‘lmaydi', () => {
    const sim = Sim.create();
    sim.switchMode('A', 10, 'restore');
    expect(sim.type('A', 'k')[0]).toMatchObject({ type: 'INPUT_IGNORED', reason: 'no_target' });
    expect(sim.send({ type: 'SELECT_TARGET', playerId: 'A', wordIndex: 0, nowMs: sim.t + 1 })[0]).toMatchObject({ reason: 'invalid_target' });
  });

  it('batamom yo‘qolgan so‘zni qaytarib bo‘lmaydi', () => {
    const sim = damaged();
    sim.send({ type: 'SELECT_TARGET', playerId: 'B', wordIndex: 0, nowMs: sim.t + 1 });
    sim.type('B', 'kitob');
    expect(sim.player('A').words[0]!.lost).toBe(true);
    expect(sim.send({ type: 'SELECT_TARGET', playerId: 'A', wordIndex: 0, nowMs: sim.t + 1 })[0]).toMatchObject({ reason: 'invalid_target' });
    expect(getCurrentTarget(sim.state, 'A')!.wordIndex).toBe(1);
  });

  it('tiklanayotgan so‘z yo‘qolsa urinish bekor qilinadi', () => {
    const sim = damaged();
    sim.type('A', 'kit');
    sim.send({ type: 'SELECT_TARGET', playerId: 'B', wordIndex: 0, nowMs: sim.t + 1 });
    const ev = sim.type('B', 'kitob');
    expect(ofType(ev, 'WORD_RESET')[0]).toMatchObject({ playerId: 'A', reason: 'target_lost', prevPos: 3 });
    expect(sim.player('A').attempt).toBeNull();
  });
});
