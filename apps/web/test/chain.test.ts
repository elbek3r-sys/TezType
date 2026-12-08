/**
 * Asosiy zanjir: ArenaMatch (haqiqiy core + bot jangi) → sessionlog.ts →
 * profiles.ts (recordBattleLog → calibration.ts) → serialize → localStorage →
 * restore → kalibratsiyalangan soya bot Bot Arenada.
 */
import { CALIBRATION_RULES, isBotCalibrationProfile } from '@teztype/bot-ai';
import { describe, expect, it } from 'vitest';
import { ArenaMatch } from '../src/controller/arena';
import { createDefaultProfile, PROFILE_STORAGE_KEY, recordBattleLog, restore, serialize, type UserProfile } from '../src/controller/profiles';
import { memoryStore } from '../src/controller/storage';
import { playHuman, WORDS } from './helpers';

function battle(i: number, profile: UserProfile, level = 2) {
  const m = new ArenaMatch({ matchId: `local_${i}`, playerId: profile.id, playerWords: WORDS, ageMode: 'standard', nowMs: 0, bot: { level, seed: `s${i}` } });
  playHuman(m, { keyMs: 260, errorEvery: 23, restoreWhenDamaged: i % 2 === 0 });
  return m;
}

describe('ArenaMatch → sessionlog → profiles → localStorage', () => {
  it('ArenaMatch hodisalar zanjirini va natijani yozadi', () => {
    const p = createDefaultProfile({ shell: 'pro', nowMs: 1 });
    const m = battle(0, p);
    expect(m.ended).toBe(true);
    const types = new Set(m.events.map((e) => e.type));
    for (const t of ['SESSION_START', 'FIRST_KEY', 'KEY_CHECK', 'SHADOW_UPDATE', 'MODE_SWITCH', 'BATTLE_END']) expect(types.has(t as never)).toBe(true);
    expect(m.events[0]!.type).toBe('SESSION_START');
    expect(m.events[m.events.length - 1]!.type).toBe('BATTLE_END');
    // seq qat’iy o‘sadi
    expect(m.events.every((e, i) => i === 0 || e.seq > m.events[i - 1]!.seq)).toBe(true);
    const log = m.sessionLog();
    expect(log.keystrokes).toBe(m.result!.players.find((x) => x.playerId === p.id)!.keystrokes);
    expect(log.wordsDone).toBe(m.me()!.wordsCompleted);
    expect(log.errorAttempts).toBe(m.me()!.errors);
    expect(log.okIntervals.length).toBeGreaterThan(20);
    const botLog = m.botLog();
    expect(botLog.keystrokes).toBeGreaterThan(0);
  });

  it('5 jang / 60 so‘zdan keyin soya bot kalibratsiya qilinadi va localStorage dan tiklanadi', () => {
    const storage = memoryStore();
    let p = createDefaultProfile({ shell: 'pro', nowMs: 1, id: 'u1' });
    let calibratedAt = -1;
    for (let i = 0; i < 8; i++) {
      const m = battle(i, p);
      const r = recordBattleLog(p, m.sessionLog(), 1000 + i);
      p = r.profile;
      storage.setItem(PROFILE_STORAGE_KEY, serialize(p, 1000 + i));
      if (r.outcome?.ok && calibratedAt < 0) calibratedAt = i;
      if (i < CALIBRATION_RULES.minBattles - 1) expect(r.outcome?.ok).toBe(false);
    }
    expect(calibratedAt).toBeGreaterThanOrEqual(CALIBRATION_RULES.minBattles - 1);
    const cal = p.calibration.profile!;
    expect(isBotCalibrationProfile(cal)).toBe(true);
    expect(cal.samples.words).toBeGreaterThanOrEqual(60);
    // Odam ~260 ms/tugma (≈46 WPM yalpi, xatolar bilan pastroq).
    expect(cal.target.grossWpm).toBeGreaterThan(30);
    expect(cal.target.grossWpm).toBeLessThan(55);
    expect(cal.target.errorRate).toBeGreaterThan(0);
    expect(cal.check?.items.find((x) => x.metric === 'wpm')?.ok).toBe(true);

    // Sahifa qayta yuklandi:
    const restored = restore(storage.getItem(PROFILE_STORAGE_KEY));
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.profile.calibration.profile).toEqual(cal);
    expect(restored.profile.calibration.logs).toHaveLength(8);
    // Birikmalar (oʻ, gʻ, sh, ch, ng) oraliqlari haqiqiy janglardan yig‘ilgan.
    expect(restored.profile.calibration.logs.reduce((n, l) => n + l.digraphIntervals.length, 0)).toBeGreaterThan(0);

    // Tiklangan profil Bot Arenaga ulanadi: soya bot jangi.
    const shadow = new ArenaMatch({ matchId: 'shadow', playerId: 'u1', playerWords: WORDS, ageMode: 'standard', nowMs: 0, bot: { calibration: restored.profile.calibration.profile!, seed: 'sh' } });
    expect(shadow.isShadowBot).toBe(true);
    expect(shadow.bot.profile.wpm).toBeCloseTo(cal.bot.wpm);
    playHuman(shadow, { keyMs: 260, errorEvery: 23 });
    expect(shadow.ended).toBe(true);
    expect(shadow.botLog().keystrokes).toBeGreaterThan(0);
  });

  it('bir xil jang logi ikki marta qo‘shilmaydi; tugmasiz jang hisobga olinmaydi', () => {
    let p = createDefaultProfile({ shell: 'pro', nowMs: 1 });
    const m = battle(1, p);
    p = recordBattleLog(p, m.sessionLog(), 1).profile;
    p = recordBattleLog(p, m.sessionLog(), 2).profile;
    expect(p.calibration.logs).toHaveLength(1);
    const idle = new ArenaMatch({ matchId: 'idle', playerId: p.id, playerWords: WORDS, ageMode: 'standard', nowMs: 0, bot: { level: 1, seed: 1 } });
    idle.finish(0);
    const r = recordBattleLog(p, idle.sessionLog(), 3);
    expect(r.outcome).toBeNull();
    expect(r.profile).toBe(p);
  });

  it('bolalar rejimi: 2 qatlam, cheksiz vaqt, faqat 1–3 bot; finish() texnik yakunlaydi', () => {
    const m = new ArenaMatch({ matchId: 'k', playerId: 'kid', playerWords: ['bahor', 'yulduz', 'osmon', 'kapalak', 'olmaxon'], ageMode: 'kids', nowMs: 0, bot: { level: 3, seed: 1 } });
    expect(m.state.endsAtMs).toBeNull();
    expect(m.state.players[0].words[0]!.maxLayers).toBe(2);
    expect(() => new ArenaMatch({ matchId: 'k2', playerId: 'kid', playerWords: WORDS, ageMode: 'kids', nowMs: 0, bot: { level: 4, seed: 1 } })).toThrow();
    m.finish(1000);
    expect(m.ended).toBe(true);
  });
});
