import { describe, expect, it } from 'vitest';
import {
  BOT_LEVELS,
  buildSessionLog,
  calibrateBotProfile,
  botOptionsFromCalibration,
  CALIBRATION_RULES,
  compareMetrics,
  createBotPlayer,
  isBotCalibrationProfile,
  limitUpdate,
  runBattle,
  ScriptedTypist,
  summarizeSessionLogs,
  type PlayerTypingMetrics,
  type SessionLog,
} from '../src/index.js';

const OPP = ['kitob', 'maktab', 'daftar', 'quyosh', "o'qituvchi"];

function botLogs(level: number, battles: number, seed = 'u'): SessionLog[] {
  const out: SessionLog[] = [];
  for (let b = 0; b < battles; b++) {
    const bot = createBotPlayer({ id: 'u', level, seed: `${seed}${b}` });
    const r = runBattle({
      params: { matchId: `m${b}`, arena: 'bot', players: [{ id: 'o', words: OPP }, { id: 'u', words: bot.words }], nowMs: 0, validate: false },
      agents: [new ScriptedTypist('o', { keyMs: 500, startAtMs: 1000 }), bot],
    });
    out.push(buildSessionLog(r.events, 'u'));
  }
  return out;
}

const metrics = (over: Partial<PlayerTypingMetrics> = {}): PlayerTypingMetrics => ({
  battles: 5,
  words: 60,
  keystrokes: 500,
  grossWpm: 40,
  attempts: 70,
  errorAttempts: 10,
  errorRate: 10 / 70,
  errorRateStdErr: Math.sqrt((10 / 70) * (60 / 70) / 70),
  digraphFactor: 1.1,
  digraphSamples: 30,
  restoreOpportunities: 0,
  restoreRate: null,
  ...over,
});

describe('calibration', () => {
  it('60 so‘z / 5 jang minimum', () => {
    expect(calibrateBotProfile(metrics({ words: 59 }), null, { nowMs: 0, iterations: 0 })).toMatchObject({ ok: false, reason: 'not_enough_data', need: { words: 60, battles: 5 } });
    expect(calibrateBotProfile(metrics({ battles: 4 }), null, { nowMs: 0, iterations: 0 }).ok).toBe(false);
    expect(calibrateBotProfile(metrics(), null, { nowMs: 0, iterations: 0 }).ok).toBe(true);
  });

  it('±30% yangilanish chegarasi', () => {
    const prev = { grossWpm: 40, errorRate: 0.1, digraphFactor: 1.1, restoreRate: null };
    const r = limitUpdate(prev, { grossWpm: 80, errorRate: 0.1, digraphFactor: 1.0, restoreRate: 0.5 });
    expect(r.target.grossWpm).toBeCloseTo(52);
    expect(r.target.digraphFactor).toBeCloseTo(1.0);
    expect(r.target.restoreRate).toBe(0.5); // oldin o‘lchanmagan — cheklovsiz
    expect(r.clamped).toEqual(['grossWpm']);
    const down = limitUpdate(prev, { ...prev, grossWpm: 10 });
    expect(down.target.grossWpm).toBeCloseTo(28);
  });

  it('mezonlar: WPM ±7%, xato ±2 pp yoki ≤2 standart xato, birikma ±0.05', () => {
    const t = { grossWpm: 40, errorRate: 0.1, digraphFactor: 1.1, restoreRate: null };
    expect(compareMetrics(t, metrics({ grossWpm: 42.7, errorRate: 0.1, digraphFactor: 1.14 })).ok).toBe(true);
    expect(compareMetrics(t, metrics({ grossWpm: 43, errorRate: 0.1, digraphFactor: 1.1 })).ok).toBe(false);
    expect(compareMetrics(t, metrics({ grossWpm: 40, errorRate: 0.1, digraphFactor: 1.16 })).ok).toBe(false);
    // 4 pp farq, lekin standart xato katta (kichik tanlama) — qabul.
    expect(compareMetrics(t, metrics({ errorRate: 0.14, errorRateStdErr: 0.03, digraphFactor: 1.1 })).ok).toBe(true);
    // 4 pp farq va standart xato kichik — rad.
    expect(compareMetrics(t, metrics({ errorRate: 0.14, errorRateStdErr: 0.01, digraphFactor: 1.1 })).ok).toBe(false);
  });

  it('tiklash imkoniyati bo‘lmasa tiklash tekshirilmaydi', () => {
    const c = compareMetrics({ grossWpm: 40, errorRate: 0.1, digraphFactor: null, restoreRate: null }, metrics({ restoreRate: 0.9, restoreOpportunities: 10 }));
    const r = c.items.find((i) => i.metric === 'restore')!;
    expect(r.skipped).toBe('no_restore_opportunity');
    expect(r.ok).toBe(true);
    expect(c.items.find((i) => i.metric === 'digraph')!.skipped).toBe('no_samples');
  });

  it.each([2, 3, 4])('haqiqiy jang loglaridan (daraja %i) kalibratsiya qilingan bot mezonlardan o‘tadi', (level) => {
    const m = summarizeSessionLogs(botLogs(level, 8, `L${level}`));
    expect(m.words).toBeGreaterThanOrEqual(CALIBRATION_RULES.minWords);
    const out = calibrateBotProfile(m, null, { nowMs: 123, seed: `s${level}` });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.profile.check?.ok).toBe(true);
    expect(Math.abs(out.profile.target.grossWpm - BOT_LEVELS[level as 2].wpm) / BOT_LEVELS[level as 2].wpm).toBeLessThan(0.15);
    expect(isBotCalibrationProfile(JSON.parse(JSON.stringify(out.profile)))).toBe(true);
  });

  it('deterministik va bolalar uchun tezlik 3-daraja bilan cheklanadi', () => {
    const m = summarizeSessionLogs(botLogs(5, 6, 'det'));
    const a = calibrateBotProfile(m, null, { nowMs: 1, seed: 'k' });
    const b = calibrateBotProfile(m, null, { nowMs: 1, seed: 'k' });
    expect(a).toEqual(b);
    if (!a.ok) throw new Error('kalibratsiya bo‘lmadi');
    const kids = botOptionsFromCalibration(a.profile, 'kids');
    expect(kids.level).toBeLessThanOrEqual(3);
    expect(kids.profile.wpm).toBeLessThanOrEqual(BOT_LEVELS[3].wpm);
    expect(() => createBotPlayer({ id: 'g', seed: 1, age: 'kids', ...kids })).not.toThrow();
  });

  it('yangilanish ketma-ketligi: updates oshadi, ±30% qo‘llanadi', () => {
    const first = calibrateBotProfile(metrics(), null, { nowMs: 1, iterations: 0 });
    if (!first.ok) throw new Error();
    const second = calibrateBotProfile(metrics({ grossWpm: 100 }), first.profile, { nowMs: 2, iterations: 0 });
    if (!second.ok) throw new Error();
    expect(second.profile.updates).toBe(2);
    expect(second.profile.target.grossWpm).toBeCloseTo(52);
    expect(second.profile.clamped).toContain('grossWpm');
  });

  it('isBotCalibrationProfile buzilgan obyektni rad etadi', () => {
    expect(isBotCalibrationProfile(null)).toBe(false);
    expect(isBotCalibrationProfile({ version: 1 })).toBe(false);
    const ok = calibrateBotProfile(metrics(), null, { nowMs: 1, iterations: 0 });
    if (!ok.ok) throw new Error();
    expect(isBotCalibrationProfile({ ...ok.profile, bot: { ...ok.profile.bot, wpm: -1 } })).toBe(false);
    expect(isBotCalibrationProfile({ ...ok.profile, level: 9 })).toBe(false);
  });
});

describe('BotPlayer profil almashtirish', () => {
  it('override serialize/restore orqali saqlanadi va profilni o‘zgartiradi', () => {
    const b = createBotPlayer({ id: 'x', level: 3, seed: 7, profile: { wpm: 33, digraphFactor: 1.3 } });
    expect(b.profile.wpm).toBe(33);
    expect(b.profile.wordErrorRate).toBe(BOT_LEVELS[3].wordErrorRate);
    const snap = JSON.parse(JSON.stringify(b.serialize()));
    expect(snap.profile).toEqual({ wpm: 33, digraphFactor: 1.3 });
    expect(createBotPlayer({ id: 'y', level: 3, seed: 7 }).serialize()).not.toHaveProperty('profile');
  });
});
