import { describe, expect, it } from 'vitest';
import { getCurrentTarget } from '../src/engine.js';
import { LifeWordsInvalidError } from '../src/validation.js';
import { sampleDictionary } from '../src/dictionary.js';
import { newBattle, ofType, Sim, B_WORDS } from './helpers.js';

describe('jang yaratish', () => {
  it('SESSION_START va boshlang‘ich holat', () => {
    const { state, events } = newBattle();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'SESSION_START', arena: 'bot', timeLimitMs: 180_000, endsAtMs: 180_000, seq: 1 });
    expect(state.players[0].words.map((w) => w.layers)).toEqual([3, 3, 3, 3, 3]);
    expect(state.players[0].words[4]!.display).toBe('oʻqituvchi');
    expect(state.players[0].mode).toBe('attack');
  });

  it('yaroqsiz jon so‘zlari bilan jang yaratilmaydi', () => {
    expect(() =>
      newBattle({ players: [{ id: 'A', words: ['olma', 'nok', 'uzum', 'anor', 'behi'] }, { id: 'B', words: B_WORDS }] }),
    ).toThrow(LifeWordsInvalidError);
    expect(() => newBattle({ dictionary: sampleDictionary })).not.toThrow();
  });

  it('ommaviy arena — 4 daqiqa, bolalar — cheksiz va 2 qatlam', () => {
    expect(newBattle({ arena: 'public' }).state.endsAtMs).toBe(240_000);
    const kids = newBattle({ ageMode: 'kids' }).state;
    expect(kids.endsAtMs).toBeNull();
    expect(kids.players[1].words.every((w) => w.layers === 2)).toBe(true);
    expect(kids.rules.errorPenaltyMs).toBe(0);
  });
});

describe('hujum rejimi', () => {
  it('FIRST_KEY → KEY_CHECK → SHADOW_UPDATE zanjiri', () => {
    const sim = Sim.create();
    const ev = sim.type('A', 'b');
    expect(ev.map((e) => e.type)).toEqual(['FIRST_KEY', 'KEY_CHECK', 'SHADOW_UPDATE']);
    expect(ev[1]).toMatchObject({ playerId: 'A', ownerId: 'B', wordIndex: 0, pos: 0, expected: 'b', typed: 'b', ok: true });
    expect(ev[2]).toMatchObject({ ownerId: 'B', attackerId: 'A', wordIndex: 0, progress: 1, visible: true });
    expect(sim.player('B').shadow).toMatchObject({ attackerId: 'A', progress: 1, fadeAtMs: null });
  });

  it('so‘z xatosiz tugasa raqib so‘zidan 1 qatlam tushadi', () => {
    const sim = Sim.create();
    const ev = sim.type('A', 'bahor');
    expect(ofType(ev, 'WORD_DONE')).toHaveLength(1);
    expect(ofType(ev, 'LAYER_CHANGE')[0]).toMatchObject({ ownerId: 'B', wordIndex: 0, delta: -1, layers: 2, cause: 'attack' });
    expect(sim.player('B').words[0]!.layers).toBe(2);
    expect(sim.player('B').shadow).toBeNull();
    expect(sim.player('A').stats).toMatchObject({ keystrokes: 5, correct: 5, wordsCompleted: 1, netChars: 5 });
  });

  it('barcha qatlamlar tushsa WORD_LOST, nishon chapdan o‘ngga keyingisiga o‘tadi', () => {
    const sim = Sim.create();
    sim.type('A', 'bahorbahor');
    const ev = sim.type('A', 'bahor');
    expect(ofType(ev, 'WORD_LOST')[0]).toMatchObject({ ownerId: 'B', wordIndex: 0, aliveWords: 4 });
    expect(sim.player('B').words[0]).toMatchObject({ layers: 0, lost: true });
    expect(getCurrentTarget(sim.state, 'A')).toMatchObject({ wordIndex: 1, word: 'yulduz' });
  });

  it('tanlangan nishon bo‘yicha hujum', () => {
    const sim = Sim.create();
    const ev = sim.send({ type: 'SELECT_TARGET', playerId: 'A', wordIndex: 3, nowMs: 10 });
    expect(ev[0]).toMatchObject({ type: 'TARGET_SELECT', mode: 'attack', wordIndex: 3 });
    sim.type('A', 'kapalak');
    expect(sim.player('B').words[3]!.layers).toBe(2);
    expect(sim.player('B').words[0]!.layers).toBe(3);
  });

  it('yaroqsiz nishon rad etiladi', () => {
    const sim = Sim.create();
    expect(sim.send({ type: 'SELECT_TARGET', playerId: 'A', wordIndex: 9, nowMs: 1 })[0]).toMatchObject({ type: 'INPUT_IGNORED', reason: 'invalid_target' });
  });

  it('nishonni o‘zgartirish yarim so‘zni bekor qiladi va soyani o‘chiradi', () => {
    const sim = Sim.create();
    sim.type('A', 'bah');
    const ev = sim.send({ type: 'SELECT_TARGET', playerId: 'A', wordIndex: 2, nowMs: sim.t + 10 });
    expect(ev.map((e) => e.type)).toEqual(['WORD_RESET', 'SHADOW_UPDATE', 'TARGET_SELECT']);
    expect(ofType(ev, 'WORD_RESET')[0]).toMatchObject({ reason: 'retarget', prevPos: 3 });
    expect(sim.player('B').shadow).toBeNull();
  });

  it('apostrofning istalgan varianti to‘g‘ri harf deb qabul qilinadi', () => {
    const sim = Sim.create();
    sim.send({ type: 'SELECT_TARGET', playerId: 'B', wordIndex: 4, nowMs: 1 });
    for (const variant of ["'", '‘', '’', 'ʻ', 'ʼ']) {
      const ev = sim.type('B', `o${variant}qituvchi`);
      expect(ofType(ev, 'KEY_CHECK').every((e) => e.ok)).toBe(true);
      if (sim.player('A').words[4]!.lost) break;
    }
    expect(sim.player('A').words[4]!.lost).toBe(true);
    expect(sim.player('B').stats.errors).toBe(0);
  });

  it('katta harf ham to‘g‘ri hisoblanadi', () => {
    const sim = Sim.create();
    const ev = sim.type('A', 'BAHOR');
    expect(ofType(ev, 'WORD_DONE')).toHaveLength(1);
  });
});

describe('xato qoidasi', () => {
  it('bitta xato — so‘z boshidan, soya nolga, xato tugma qayd etiladi', () => {
    const sim = Sim.create();
    sim.type('A', 'bah');
    const ev = sim.type('A', 'x');
    expect(ev.map((e) => e.type)).toEqual(['KEY_CHECK', 'SHADOW_UPDATE', 'WORD_RESET']);
    expect(ev[0]).toMatchObject({ ok: false, expected: 'o', typed: 'x', pos: 3 });
    expect(ev[1]).toMatchObject({ progress: 0, visible: true, fadeAtMs: sim.t + 3000 });
    expect(ev[2]).toMatchObject({ reason: 'error', prevPos: 3 });
    expect(sim.player('A').attempt).toMatchObject({ wordIndex: 0, pos: 0 });
    expect(sim.player('A').stats.errorKeys).toEqual({ o: 1 });
    expect(sim.player('A').stats.errors).toBe(1);
  });

  it('soya xatodan 3 soniya keyin yo‘qoladi (aniq muddatda)', () => {
    const sim = Sim.create();
    sim.type('A', 'bx');
    const errAt = sim.t;
    expect(sim.tick(errAt + 2999)).toEqual([]);
    const ev = sim.tick(errAt + 10_000);
    expect(ev[0]).toMatchObject({ type: 'SHADOW_UPDATE', visible: false, t: errAt + 3000 });
    expect(sim.player('B').shadow).toBeNull();
  });

  it('xatodan keyin yana to‘g‘ri yozsa soya qayta faollashadi', () => {
    const sim = Sim.create();
    sim.type('A', 'bx');
    sim.t += 300;
    sim.type('A', 'b');
    expect(sim.player('B').shadow).toMatchObject({ progress: 1, fadeAtMs: null });
  });

  it('standart rejimda xato uchun vaqt jazosi (250 ms)', () => {
    const sim = Sim.create();
    sim.type('A', 'x');
    expect(sim.type('A', 'b', 100)[0]).toMatchObject({ type: 'INPUT_IGNORED', reason: 'error_penalty' });
    expect(sim.type('A', 'b', 200)[0]).toMatchObject({ type: 'KEY_CHECK', ok: true });
    expect(sim.player('A').stats.keystrokes).toBe(2);
  });

  it('bolalar rejimida vaqt jazosi yo‘q', () => {
    const sim = Sim.create({ ageMode: 'kids' });
    sim.type('A', 'x');
    expect(sim.type('A', 'b', 1)[0]).toMatchObject({ type: 'KEY_CHECK', ok: true });
  });

  it('noto‘g‘ri tugma kirishi (bir nechta belgi) rad etiladi', () => {
    const sim = Sim.create();
    expect(sim.send({ type: 'KEY', playerId: 'A', key: 'bahor', nowMs: 5 })[0]).toMatchObject({ type: 'INPUT_IGNORED', reason: 'invalid_key' });
  });
});
