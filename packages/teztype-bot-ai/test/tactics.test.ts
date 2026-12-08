import { describe, expect, it } from 'vitest';
import {
  BOT_LEVELS, decideSmart, estimateOpponentRate, isDoomed, keysToKill, nominalKeyMs, pickAttackTarget, pickRestoreTarget,
  type BotLevel, type Observation, type WordView,
} from '../src/index.js';
import { duel, ignoredFor, seeds } from './helpers.js';

const RATE = 1 / nominalKeyMs(110); // tugma/ms
const SWITCH = 1280;

const w = (index: number, len: number, layers: number, lost = false): WordView => ({ index, len, layers, maxLayers: 3, lost });

function obs(o: {
  me: WordView[];
  opp: WordView[];
  mode?: 'attack' | 'restore';
  elapsed?: number;
  timeLeft?: number | null;
  restored?: number;
  streak?: { wordIndex: number; count: number } | null;
  attempt?: { mode: 'attack' | 'restore'; wordIndex: number; pos: number } | null;
  threat?: { wordIndex: number; progress: number; fading: boolean } | null;
}): Observation {
  const t = 1_000_000;
  return {
    t,
    startedAtMs: t - (o.elapsed ?? 60_000),
    timeLeftMs: o.timeLeft === undefined ? 120_000 : o.timeLeft,
    me: {
      id: 'bot', mode: o.mode ?? 'attack', words: o.me, layersRestored: o.restored ?? 0, restoreLimit: 4,
      restoreStreak: o.streak ?? null, attempt: o.attempt ?? null, cooldownUntilMs: 0, defaultTarget: 0, defaultRestoreTarget: null,
    },
    opp: { id: 'h', words: o.opp },
    threat: o.threat ?? null,
    rules: { restoreTypingsPerLayer: 2, modeSwitchCooldownMs: 1000, partialHoldMs: 3000 },
  };
}

/** Raqib tezligi `rate` bo‘lib ko‘rinishi uchun kerakli o‘tgan vaqt. */
const elapsedFor = (me: WordView[], rate: number) => me.reduce((s, x) => s + (x.maxLayers - x.layers) * x.len, 0) / rate;

describe('Kuzatuv yordamchilari', () => {
  it('keysToKill: tirik so‘z × qatlam × uzunlik − joriy progress', () => {
    expect(keysToKill([w(0, 5, 3), w(1, 6, 1), w(2, 7, 0, true)])).toBe(21);
    expect(keysToKill([w(0, 5, 3)], { wordIndex: 0, pos: 2 })).toBe(13);
  });

  it('raqib tezligi faqat ko‘rinadigan zarar va soyadan baholanadi', () => {
    const me = [w(0, 5, 1), w(1, 6, 3)];
    expect(estimateOpponentRate(obs({ me, opp: [], elapsed: 10_000 }))).toBeCloseTo(10 / 10_000, 9);
    expect(estimateOpponentRate(obs({ me, opp: [], elapsed: 10_000, threat: { wordIndex: 1, progress: 4, fading: false } }))).toBeCloseTo(14 / 10_000, 9);
    // Ma’lumot kam — baho yo‘q.
    expect(estimateOpponentRate(obs({ me, opp: [], elapsed: 2_000 }))).toBeNull();
  });

  it('hujum nishoni: oxirgi qatlamdagi va qisqa so‘z birinchi; yarim yozilgan so‘z tashlanmaydi', () => {
    const opp = [w(0, 9, 3), w(1, 6, 1), w(2, 5, 2)];
    expect(pickAttackTarget(obs({ me: [], opp }))).toBe(1);
    expect(pickAttackTarget(obs({ me: [], opp: [w(0, 7, 3), w(1, 5, 3)] }))).toBe(1);
    expect(pickAttackTarget(obs({ me: [], opp: [w(0, 5, 3), w(1, 5, 3)] }))).toBe(0);
    expect(pickAttackTarget(obs({ me: [], opp, attempt: { mode: 'attack', wordIndex: 0, pos: 3 } }))).toBe(0);
  });

  it('soya ostidagi oxirgi qatlamli so‘z «halok» — tiklash uchun tanlanmaydi', () => {
    const me = [w(0, 5, 1), w(1, 8, 2), w(2, 6, 3)];
    const o = obs({ me, opp: [], threat: { wordIndex: 0, progress: 3, fading: false } });
    expect(isDoomed(o, me[0]!)).toBe(true);
    expect(pickRestoreTarget(o)!.index).toBe(1);
    // Soya yo‘qolayotgan bo‘lsa — xavf yo‘q.
    expect(pickRestoreTarget(obs({ me, opp: [], threat: { wordIndex: 0, progress: 0, fading: true } }))!.index).toBe(0);
  });
});

describe('Oqilona taktika (5–6 daraja)', () => {
  it('tiklanadigan so‘z bo‘lmasa — hujum', () => {
    expect(decideSmart(obs({ me: [w(0, 5, 3)], opp: [w(0, 5, 3)] }), RATE, SWITCH).reason).toBe('no_restore_target');
    expect(decideSmart(obs({ me: [w(0, 5, 1)], opp: [w(0, 5, 3)], restored: 4 }), RATE, SWITCH).reason).toBe('no_restore_target');
  });

  it('poygani yutayotgan bo‘lsa zararga qaramay hujum qiladi', () => {
    const d = decideSmart(obs({ me: [w(0, 6, 1), w(1, 6, 2)], opp: [w(0, 5, 1)] }), RATE, SWITCH);
    expect(d).toMatchObject({ mode: 'attack', reason: 'race_won' });
  });

  it('poygada yutqazayotgan, raqib sekin — tiklash foydali (restore_gain)', () => {
    const me = [w(0, 5, 2), w(1, 5, 0, true), w(2, 5, 0, true), w(3, 5, 0, true), w(4, 5, 0, true)];
    const opp = [0, 1, 2, 3, 4].map((i) => w(i, 6, 3));
    const d = decideSmart(obs({ me, opp, elapsed: elapsedFor(me, 0.0012) }), RATE, SWITCH);
    expect(d).toMatchObject({ mode: 'restore', target: 0, reason: 'restore_gain' });
  });

  it('raqib tez bo‘lsa tiklash foydasiz — hujum (attack_better)', () => {
    const me = [w(0, 5, 2), w(1, 5, 0, true), w(2, 5, 0, true), w(3, 5, 0, true), w(4, 5, 0, true)];
    const opp = [0, 1, 2, 3, 4].map((i) => w(i, 6, 3));
    const d = decideSmart(obs({ me, opp, elapsed: elapsedFor(me, 0.004) }), RATE, SWITCH);
    expect(d).toMatchObject({ mode: 'attack', reason: 'attack_better' });
  });

  it('yarim qolgan tiklashni bekorga buzmaydi', () => {
    const me = [w(0, 5, 3), w(1, 6, 2), w(2, 7, 3)];
    const opp = [0, 1, 2, 3, 4].map((i) => w(i, 8, 3));
    const d = decideSmart(obs({ me, opp, mode: 'restore', streak: { wordIndex: 1, count: 1 }, elapsed: elapsedFor(me, 0.006) }), RATE, SWITCH);
    expect(d).toMatchObject({ mode: 'restore', target: 1, reason: 'keep_restoring' });
    const d2 = decideSmart(obs({ me, opp, mode: 'restore', attempt: { mode: 'restore', wordIndex: 1, pos: 3 }, elapsed: elapsedFor(me, 0.006) }), RATE, SWITCH);
    expect(d2.reason).toBe('keep_restoring');
  });

  it('tiklashni tugatish poygani yutqazdirsa — tugatish xavfi: hujumga qaytadi', () => {
    // Raqibda bitta so‘z 1 qatlam; menda ham kam qolgan, raqib tez.
    const me = [w(0, 9, 1), w(1, 9, 2), w(2, 9, 0, true), w(3, 9, 0, true), w(4, 9, 0, true)];
    const opp = [w(0, 5, 1), w(1, 5, 0, true), w(2, 5, 0, true), w(3, 5, 0, true), w(4, 5, 0, true)];
    const elapsed = elapsedFor(me, 0.012);
    const d = decideSmart(obs({ me, opp, mode: 'restore', streak: { wordIndex: 1, count: 1 }, elapsed }), RATE, SWITCH);
    expect(d).toMatchObject({ mode: 'attack', reason: 'finish_threat' });
  });

  it('tiklanayotgan so‘z halok bo‘lsa (raqib ulguradi) — tashlab hujumga', () => {
    const me = [w(0, 9, 1), w(1, 6, 3), w(2, 6, 3)];
    const opp = [0, 1, 2, 3, 4].map((i) => w(i, 8, 3));
    const o = obs({ me, opp, mode: 'restore', attempt: { mode: 'restore', wordIndex: 0, pos: 1 }, threat: { wordIndex: 0, progress: 7, fading: false }, elapsed: elapsedFor(me, 0.004) });
    expect(decideSmart(o, RATE, SWITCH)).toMatchObject({ mode: 'attack', reason: 'restore_doomed' });
  });

  it('vaqt tugashidan oldin: hujum ball bermasa, tiklash bilan +1 ball', () => {
    const me = [w(0, 5, 2), w(1, 9, 2), w(2, 9, 3), w(3, 9, 3), w(4, 9, 3)];
    const opp = [0, 1, 2, 3, 4].map((i) => w(i, 10, 3));
    const base = { me, opp, mode: 'restore' as const, elapsed: elapsedFor(me, 0.004) };
    expect(decideSmart(obs({ ...base, timeLeft: 2000 }), RATE, SWITCH)).toMatchObject({ mode: 'restore', target: 0, reason: 'endgame_restore' });
    // Vaqt ko‘proq — hujum baribir ko‘proq ball beradi.
    expect(decideSmart(obs({ ...base, timeLeft: 5000 }), RATE, SWITCH)).toMatchObject({ mode: 'attack', reason: 'endgame_attack' });
  });
});

describe('Rejim almashtirish va tiklash xulqi (integratsiya)', () => {
  const LEVELS: BotLevel[] = [1, 2, 3, 4, 5, 6];
  const runs = new Map(LEVELS.map((level) => [level, seeds(24, `tac${level}_`).map((seed, i) =>
    duel({ level, seed, arena: 'public', opponent: { keyMs: nominalKeyMs(BOT_LEVELS[level].wpm * [0.8, 1.0, 1.25][i % 3]!) } }))]));

  it('1-daraja hech qachon tiklamaydi (rejim almashtirmaydi)', () => {
    for (const d of runs.get(1)!) expect(d.botInputs.filter((i) => i.type === 'SWITCH_MODE')).toEqual([]);
  });

  it('barcha darajalar 1 s sovish qoidasiga amal qiladi (rad etilgan kirish yo‘q)', () => {
    for (const level of LEVELS) {
      for (const d of runs.get(level)!) {
        expect(ignoredFor(d)).toEqual([]);
        const sw = d.botInputs.filter((i) => i.type === 'SWITCH_MODE').map((i) => i.nowMs);
        for (let i = 1; i < sw.length; i++) expect(sw[i]! - sw[i - 1]!).toBeGreaterThanOrEqual(1000);
      }
    }
  });

  it('2-daraja kamdan-kam, 3–4 darajalar tez-tez tiklaydi', () => {
    const restoredIn = (level: BotLevel) => runs.get(level)!.filter((d) => d.result.state.players.find((p) => p.id === 'bot')!.layersRestored > 0).length;
    const r2 = restoredIn(2);
    const r3 = restoredIn(3);
    const r4 = restoredIn(4);
    expect(r3).toBeGreaterThan(r2);
    expect(r4).toBeGreaterThan(r2);
    expect(r3 + r4).toBeGreaterThanOrEqual(8);
  });

  it('5–6 darajalar poygani yutayotganda tiklashga vaqt sarflamaydi', () => {
    for (const level of [5, 6] as const) {
      for (const seed of seeds(10, `slow${level}_`)) {
        const d = duel({ level, seed, arena: 'public', opponent: { keyMs: 500 } });
        expect(d.botInputs.filter((i) => i.type === 'SWITCH_MODE')).toEqual([]);
        expect(d.result.state.result!.winnerId).toBe('bot');
      }
    }
  });

  it('5–6 darajalar oxirgi qatlamli raqib so‘zlarini birinchi nishonga oladi', () => {
    const d = duel({ level: 6, seed: 'focus', arena: 'public', opponent: { keyMs: 400 }, humanWords: ['quyosh', 'maktab', 'daftar', 'kitob', "o'qituvchi"] });
    const sel = d.bot.trace!.filter((e) => e.kind === 'select');
    expect(sel[0]).toMatchObject({ mode: 'attack', wordIndex: 3 });
    // «kitob» (eng qisqa) birinchi bo‘lib yo‘qoladi.
    const lost = d.result.events.filter((e) => e.type === 'WORD_LOST' && e.ownerId === 'h');
    expect(lost[0]).toMatchObject({ wordIndex: 3 });
    expect(ignoredFor(d)).toEqual([]);
  });

  it('har bir tiklash qarori trace da sabab bilan', () => {
    const reasons = new Set<string>();
    for (const level of [5, 6] as const) for (const d of runs.get(level)!) for (const e of d.bot.trace!) if (e.kind === 'tactic') reasons.add(e.decision.reason);
    expect(reasons.has('race_won') || reasons.has('attack_better')).toBe(true);
  });
});
