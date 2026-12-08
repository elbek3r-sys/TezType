import { describe, expect, it } from 'vitest';
import { ofType, Sim, B_WORDS } from './helpers.js';

describe('g‘alaba shartlari', () => {
  it('raqibning barcha 5 ta so‘zi yo‘qolsa — g‘alaba', () => {
    const sim = Sim.create();
    for (const w of B_WORDS) sim.type('A', w.repeat(3));
    const end = ofType(sim.events, 'BATTLE_END');
    expect(end).toHaveLength(1);
    expect(end[0]!.result).toMatchObject({ winnerId: 'A', loserId: 'B', reason: 'all_words_lost' });
    expect(ofType(sim.events, 'WORD_LOST')).toHaveLength(5);
    expect(sim.state.status).toBe('ended');
    expect(sim.type('B', 'k')[0]).toMatchObject({ type: 'INPUT_IGNORED', reason: 'battle_ended' });
  });

  it('vaqt tugasa — tirik so‘z + qatlam ko‘p tomon yutadi', () => {
    const sim = Sim.create();
    sim.type('A', 'bahor');
    const ev = sim.tick(500_000);
    expect(ev[0]).toMatchObject({ type: 'BATTLE_END', t: 180_000 });
    expect(sim.state.result).toMatchObject({ winnerId: 'A', reason: 'timeout', decidedBy: 'score', durationMs: 180_000 });
    expect(sim.state.result!.players[0]).toMatchObject({ score: 20, aliveWords: 5, layersLeft: 15 });
    expect(sim.state.result!.players[1]).toMatchObject({ score: 19, layersLeft: 14 });
  });

  it('teng bo‘lsa — aniqlik yuqorisi yutadi', () => {
    const sim = Sim.create();
    sim.type('A', 'bx');
    sim.t += 300;
    sim.type('A', 'bahor');
    sim.type('B', 'kitob');
    sim.tick(180_000);
    expect(sim.state.result).toMatchObject({ winnerId: 'B', reason: 'timeout', decidedBy: 'accuracy' });
    expect(sim.state.result!.players[0].accuracy).toBeCloseTo((6 / 7) * 100, 1);
  });

  it('aniqlik ham teng bo‘lsa — durang', () => {
    const sim = Sim.create();
    sim.tick(180_000);
    expect(sim.state.result).toMatchObject({ winnerId: null, loserId: null, reason: 'timeout', decidedBy: 'draw' });
  });

  it('bolalar rejimida vaqt chegarasi yo‘q', () => {
    const sim = Sim.create({ ageMode: 'kids' });
    sim.tick(10 * 3_600_000);
    expect(sim.state.status).toBe('active');
  });

  it('15 soniyadan ortiq uzilish — texnik mag‘lubiyat', () => {
    const sim = Sim.create();
    expect(sim.send({ type: 'DISCONNECT', playerId: 'B', nowMs: 1000 })[0]).toMatchObject({ type: 'CONNECTION_CHANGE', connected: false, deadlineMs: 16_000 });
    expect(sim.type('B', 'k')[0]).toMatchObject({ reason: 'disconnected' });
    sim.tick(16_000);
    expect(sim.state.status).toBe('active');
    sim.tick(16_001);
    expect(sim.state.result).toMatchObject({ winnerId: 'A', reason: 'disconnect', endedAtMs: 16_000 });
  });

  it('15 soniya ichida qayta ulansa jang davom etadi', () => {
    const sim = Sim.create();
    sim.send({ type: 'DISCONNECT', playerId: 'B', nowMs: 1000 });
    sim.send({ type: 'RECONNECT', playerId: 'B', nowMs: 16_000 });
    sim.tick(60_000);
    expect(sim.state.status).toBe('active');
  });

  it('ikkalasi bir vaqtda uzilsa — durang', () => {
    const sim = Sim.create();
    sim.send({ type: 'DISCONNECT', playerId: 'A', nowMs: 1000 });
    sim.send({ type: 'DISCONNECT', playerId: 'B', nowMs: 1000 });
    sim.tick(20_000);
    expect(sim.state.result).toMatchObject({ winnerId: null, reason: 'double_disconnect' });
  });

  it('WPM va aniqlik hisoblanadi', () => {
    const sim = Sim.create();
    sim.type('A', 'bahor', 1000); // birinchi tugma 1000 ms da
    sim.tick(180_000);
    const a = sim.state.result!.players[0];
    expect(a.grossWpm).toBeCloseTo(5 / 5 / (179_000 / 60_000), 2);
    expect(a.netWpm).toBeCloseTo(a.grossWpm, 2);
    expect(a.accuracy).toBe(100);
    expect(sim.state.result!.players[1]).toMatchObject({ grossWpm: 0, accuracy: 0 });
  });
});
