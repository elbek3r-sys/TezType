import { describe, expect, it } from 'vitest';
import { getCurrentTarget } from '../src/engine.js';
import { ofType, Sim } from './helpers.js';

describe('rejim almashtirish', () => {
  it('MODE_SWITCH va 1 soniyalik sovish', () => {
    const sim = Sim.create();
    expect(sim.switchMode('A', 1000)[0]).toMatchObject({ type: 'MODE_SWITCH', from: 'attack', to: 'restore', cooldownUntilMs: 2000, resumedPos: null });
    expect(sim.switchMode('A', 1999)[0]).toMatchObject({ type: 'INPUT_IGNORED', reason: 'cooldown' });
    expect(sim.switchMode('A', 2000)[0]).toMatchObject({ type: 'MODE_SWITCH', to: 'attack' });
    expect(sim.switchMode('A', 3500, 'attack')[0]).toMatchObject({ type: 'INPUT_IGNORED', reason: 'same_mode' });
  });

  it('yarim so‘z 3 soniya ichida qaytilsa davom etadi', () => {
    const sim = Sim.create();
    sim.type('A', 'bah');
    const t = sim.t;
    sim.switchMode('A', t + 10);
    const ev = sim.switchMode('A', t + 1500);
    expect(ev[0]).toMatchObject({ type: 'MODE_SWITCH', to: 'attack', resumedPos: 3 });
    expect(getCurrentTarget(sim.state, 'A')).toMatchObject({ wordIndex: 0, pos: 3 });
    const done = sim.type('A', 'or');
    expect(ofType(done, 'LAYER_CHANGE')).toHaveLength(1);
  });

  it('3 soniyadan keyin yarim so‘z boshidan boshlanadi', () => {
    const sim = Sim.create();
    sim.type('A', 'bah');
    const t = sim.t + 10;
    sim.switchMode('A', t);
    const ev = sim.switchMode('A', t + 3500);
    const reset = ofType(ev, 'WORD_RESET')[0]!;
    expect(reset).toMatchObject({ reason: 'parked_expired', prevPos: 3, t: t + 3000 });
    expect(ofType(ev, 'MODE_SWITCH')[0]).toMatchObject({ resumedPos: null });
    expect(getCurrentTarget(sim.state, 'A')!.pos).toBe(0);
  });

  it('rejim o‘zgarganda soya saqlanadi va 3 soniyada yo‘qoladi', () => {
    const sim = Sim.create();
    sim.type('A', 'bah');
    const t = sim.t + 10;
    const ev = sim.switchMode('A', t);
    expect(ofType(ev, 'SHADOW_UPDATE')[0]).toMatchObject({ ownerId: 'B', progress: 3, visible: true, fadeAtMs: t + 3000 });
    const fade = sim.tick(t + 3000);
    expect(fade.map((e) => e.type)).toEqual(['WORD_RESET', 'SHADOW_UPDATE']);
    expect(ofType(fade, 'SHADOW_UPDATE')[0]).toMatchObject({ visible: false });
    expect(sim.player('B').shadow).toBeNull();
  });

  it('hujumga tez qaytilsa soya yana faollashadi', () => {
    const sim = Sim.create();
    sim.type('A', 'bah');
    sim.switchMode('A', sim.t + 10);
    const ev = sim.switchMode('A', sim.t + 1000);
    expect(ofType(ev, 'SHADOW_UPDATE')[0]).toMatchObject({ progress: 3, fadeAtMs: null, visible: true });
    expect(sim.player('B').shadow).toMatchObject({ progress: 3, fadeAtMs: null });
  });

  it('har bir rejimning yarim so‘zi alohida saqlanadi', () => {
    const sim = Sim.create();
    sim.type('B', 'kitob'); // A.kitob → 2
    sim.type('A', 'ba');
    sim.switchMode('A', sim.t + 10); // restore
    sim.type('A', 'ki');
    sim.switchMode('A', sim.t + 1000); // attack → resume 2
    expect(getCurrentTarget(sim.state, 'A')).toMatchObject({ mode: 'attack', pos: 2 });
    sim.switchMode('A', sim.t + 1000); // restore → resume 2
    expect(getCurrentTarget(sim.state, 'A')).toMatchObject({ mode: 'restore', word: 'kitob', pos: 2 });
  });
});
