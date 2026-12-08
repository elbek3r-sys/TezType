import { createBattle, step, type BattleInput, type BattleState, type TypingEvent } from '@teztype/core';
import { describe, expect, it } from 'vitest';
import { buildSessionLog, countDigraphs, isDigraphPair, isSessionLog } from '../src/index.js';

const A = ['kitob', 'maktab', 'daftar', 'quyosh', "o'qituvchi"];
const B = ['bahor', 'yulduz', 'osmon', 'kapalak', 'shamol'];

/** Kichik skript: tugmalar ro‘yxatini aniq vaqtlarda yuboradi. */
function play(inputs: BattleInput[], words: [string[], string[]] = [A, B]): { state: BattleState; events: TypingEvent[] } {
  let { state, events } = createBattle({ matchId: 'm1', arena: 'bot', players: [{ id: 'u', words: words[0] }, { id: 'b', words: words[1] }], nowMs: 0, validate: false });
  const all = [...events];
  for (const i of inputs) {
    const r = step(state, i);
    state = r.state;
    all.push(...r.events);
  }
  return { state, events: all };
}
const keys = (word: string, t0: number, dt: number, pid = 'u'): BattleInput[] => [...word].map((k, i) => ({ type: 'KEY', playerId: pid, key: k, nowMs: t0 + i * dt }));

describe('digraph', () => {
  it("o', g', sh, ch, ng — 2 tugmali birikmalar", () => {
    expect(isDigraphPair('o', "'")).toBe(true);
    expect(isDigraphPair('s', 'h')).toBe(true);
    expect(isDigraphPair('n', 'g')).toBe(true);
    expect(isDigraphPair('a', "'")).toBe(false);
    expect(countDigraphs("o'qituvchi")).toBe(2);
    expect(countDigraphs('shamol')).toBe(1);
  });
});

describe('buildSessionLog', () => {
  it('muvaffaqiyatli so‘z: oraliqlar va birikma ajratiladi', () => {
    // u hujumda b ning 0-so‘zi "bahor" ni yozadi (birikmasiz), so‘ng 4-so‘z "shamol" (sh).
    const { events } = play([...keys('bahor', 1000, 200), { type: 'SELECT_TARGET', playerId: 'u', wordIndex: 4, nowMs: 2500 }, ...keys('shamol', 3000, 200)]);
    const log = buildSessionLog(events, 'u');
    expect(log.wordsDone).toBe(2);
    expect(log.keystrokes).toBe(11);
    expect(log.errorAttempts).toBe(0);
    expect(log.okIntervals).toHaveLength(4 + 4);
    expect(log.digraphIntervals).toEqual([200]);
    expect(log.firstKeyAtMs).toBe(1000);
    expect(log.lastKeyAtMs).toBe(4000);
  });

  it("oʻ = o + ' : ikkita tugma, birikma oralig‘i alohida", () => {
    const { events } = play(keys("o'qituvchi", 1000, 150), [B, A]);
    // u (B so‘zlari bilan) raqib A ning 0-so‘zi "kitob" ni yozadi — o' ni ko‘rish uchun 4-so‘zni tanlaymiz.
    const sel = play([{ type: 'SELECT_TARGET', playerId: 'u', wordIndex: 4, nowMs: 500 }, ...keys("o'qituvchi", 1000, 150)], [B, A]);
    expect(events.length).toBeGreaterThan(0);
    const log = buildSessionLog(sel.events, 'u');
    expect(log.keystrokes).toBe(10);
    expect(log.wordsDone).toBe(1);
    expect(log.digraphIntervals).toHaveLength(2); // o→' va c→h
    expect(log.okIntervals).toHaveLength(7);
  });

  it('xato urinish va undan keyingi muvaffaqiyat alohida hisoblanadi', () => {
    const inputs: BattleInput[] = [
      { type: 'KEY', playerId: 'u', key: 'b', nowMs: 1000 },
      { type: 'KEY', playerId: 'u', key: 'a', nowMs: 1200 },
      { type: 'KEY', playerId: 'u', key: 'x', nowMs: 1400 }, // xato
      ...keys('bahor', 2000, 200),
    ];
    const log = buildSessionLog(play(inputs).events, 'u');
    expect(log.errorAttempts).toBe(1);
    expect(log.errorIntervals).toEqual([200, 200]);
    expect(log.wordsDone).toBe(1);
    expect(log.okIntervals).toEqual([200, 200, 200, 200]);
  });

  it('tugallanmagan so‘z tashlanadi (jang tugashi / yarim so‘z muddati)', () => {
    const inputs: BattleInput[] = [...keys('bah', 1000, 200), { type: 'TICK', nowMs: 3 * 60_000 + 1 }];
    const log = buildSessionLog(play(inputs).events, 'u');
    expect(log.wordsDone).toBe(0);
    expect(log.discardedAttempts).toBe(1);
    expect(log.okIntervals).toHaveLength(0);
    expect(log.result?.reason).toBe('timeout');
  });

  it('rejim almashib davom etgan so‘zda tanaffus oralig‘i hisobga olinmaydi', () => {
    const inputs: BattleInput[] = [
      ...keys('bah', 1000, 200),
      { type: 'SWITCH_MODE', playerId: 'u', mode: 'restore', nowMs: 1500 },
      { type: 'SWITCH_MODE', playerId: 'u', mode: 'attack', nowMs: 2600 },
      { type: 'KEY', playerId: 'u', key: 'o', nowMs: 2800 },
      { type: 'KEY', playerId: 'u', key: 'r', nowMs: 3000 },
    ];
    const log = buildSessionLog(play(inputs).events, 'u');
    expect(log.wordsDone).toBe(1);
    expect(log.okIntervals).toEqual([200, 200, 200]); // 1400→2800 oralig‘i tashlandi
  });

  it('takroriy seq (qayta ulanish) bir marta hisoblanadi; boshqa o‘yinchi tugmalari kirmaydi', () => {
    const { events } = play([...keys('bahor', 1000, 200), ...keys('kitob', 1100, 210, 'b')]);
    const log = buildSessionLog([...events, ...events], 'u');
    expect(log.keystrokes).toBe(5);
    expect(log.wordsDone).toBe(1);
    expect(isSessionLog(JSON.parse(JSON.stringify(log)))).toBe(true);
    expect(isSessionLog({ ...log, okIntervals: ['x'] })).toBe(false);
  });

  it('zarar → tiklash imkoniyati, tiklashga o‘tish sanaladi', () => {
    const inputs: BattleInput[] = [
      ...keys('kitob', 1000, 150, 'b'), // b u ning 0-so‘ziga zarba
      { type: 'SWITCH_MODE', playerId: 'u', mode: 'restore', nowMs: 2000 },
      ...keys('kitob', 2200, 150),
      ...keys('kitob', 3200, 150),
    ];
    const log = buildSessionLog(play(inputs).events, 'u');
    expect(log.restore.opportunities).toBe(1);
    expect(log.restore.switches).toBe(1);
    expect(log.restore.layersRestored).toBe(1);
  });
});

describe('FX-09: onlayn jang logida arena va ageMode', () => {
  it('SESSION_START bo‘lmasa — opts dan olinadi; bo‘lsa — u ustun', () => {
    const { events } = play(keys('kitob', 100, 150));
    const online = events.filter((e) => e.type !== 'SESSION_START');
    const a = buildSessionLog(online, 'u', { arena: 'friends', ageMode: 'kids' });
    expect([a.arena, a.ageMode]).toEqual(['friends', 'kids']);
    expect(buildSessionLog(online, 'u').arena).toBeNull();
    const b = buildSessionLog(events, 'u', { arena: 'friends', ageMode: 'kids' });
    expect([b.arena, b.ageMode]).toEqual(['bot', 'standard']);
  });
});
