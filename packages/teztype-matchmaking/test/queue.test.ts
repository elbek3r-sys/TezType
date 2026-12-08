import { describe, expect, it } from 'vitest';
import { recommendBotLevel } from '../src/botLevel.js';
import { createMatchmakingConfig } from '../src/config.js';
import { checkPair, searchWindow, violatesRepeatLimit } from '../src/constraints.js';
import { resolvePool } from '../src/pools.js';
import { createQueue, enqueue, explainPair, Matchmaker, tickQueue, type QueueState } from '../src/queue.js';
import { newSkillRecord } from '../src/skill.js';
import type { PlayerProfile, RecentBattle, SkillRecord } from '../src/types.js';
import { rec, recMb } from './helpers.js';

const pro: PlayerProfile = { ageGroup: 'pro' };

function queueOf(entries: { r: SkillRecord; at?: number; profile?: PlayerProfile }[]): QueueState {
  let s = createQueue();
  for (const e of entries) {
    const r = enqueue(s, { record: e.r, profile: e.profile ?? pro, nowMs: e.at ?? 0 });
    s = r.state;
  }
  return s;
}

const hist = (...ids: string[]): RecentBattle[] =>
  ids.map((opponentId) => ({ opponentId, vsBot: opponentId.startsWith('bot:'), netWpm: 40, accuracy: 95, score: 1, poor: false }));

describe('Qidiruv oynasi', () => {
  it('±50 dan boshlanib har 10 s da +25', () => {
    expect(searchWindow(0, null)).toBe(50);
    expect(searchWindow(9_999, null)).toBe(50);
    expect(searchWindow(10_000, null)).toBe(75);
    expect(searchWindow(34_999, null)).toBe(125);
  });

  it('E chegarasidan (≈301 MB) chiqmaydi, qancha kutsa ham', () => {
    expect(searchWindow(10 * 60_000, null)).toBeCloseTo(301.3, 1);
  });
});

describe('Juftlik qoidalari', () => {
  const side = (r: SkillRecord, waitedMs = 0, poolKey = 'public|pro') => ({ record: r, poolKey, waitedMs });

  it('boshlang‘ich farq ±50 MB', () => {
    expect(checkPair(side(recMb('a', 1000)), side(recMb('b', 1050))).ok).toBe(true);
    expect(checkPair(side(recMb('a', 1000)), side(recMb('b', 1051)))).toEqual({ ok: false, reason: 'window' });
  });

  it('20 s kutgan o‘yinchi uchun ±100', () => {
    expect(checkPair(side(recMb('a', 1000), 20_000), side(recMb('b', 1100))).ok).toBe(true);
    expect(checkPair(side(recMb('a', 1000), 20_000), side(recMb('b', 1101))).ok).toBe(false);
  });

  it('windowPolicy=both — ikkalasining oynasidan kichigi', () => {
    const cfg = createMatchmakingConfig({ matching: { windowPolicy: 'both' } });
    expect(checkPair(side(recMb('a', 1000), 20_000), side(recMb('b', 1100)), cfg).ok).toBe(false);
    expect(checkPair(side(recMb('a', 1000), 20_000), side(recMb('b', 1100), 20_000), cfg).ok).toBe(true);
  });

  it('E 0.15–0.85 dan tashqari juftlik har doim taqiqlanadi', () => {
    const r = checkPair(side(recMb('a', 1000), 3_600_000), side(recMb('b', 1302), 3_600_000));
    expect(r).toEqual({ ok: false, reason: 'expected_bounds' });
    expect(checkPair(side(recMb('a', 1000), 3_600_000), side(recMb('b', 1300), 3_600_000)).ok).toBe(true);
  });

  it('har xil hovuz juftlanmaydi', () => {
    expect(checkPair(side(recMb('a', 1000)), side(recMb('b', 1000), 0, 'public|teen'))).toEqual({ ok: false, reason: 'different_pool' });
  });

  it('yangi o‘yinchi (10 jangdan kam) tajribali va MB ≥ 1000 raqib bilan juftlanmaydi', () => {
    const newbie = recMb('n', 990, 3);
    expect(checkPair(side(newbie, 30_000), side(recMb('vet', 1010, 50), 30_000))).toEqual({ ok: false, reason: 'new_player_protection' });
    // Past MB li tajribali — mumkin.
    expect(checkPair(side(newbie), side(recMb('vet', 980, 50))).ok).toBe(true);
    // Ikkalasi yangi — mumkin.
    expect(checkPair(side(newbie), side(recMb('n2', 1020, 9))).ok).toBe(true);
    // 10-jangdan keyin himoya tugaydi.
    expect(checkPair(side(recMb('n', 990, 10), 30_000), side(recMb('vet', 1010, 50), 30_000)).ok).toBe(true);
  });

  it('takroriylik: har qanday 5 jangda bir xil raqib ≤ 2 marta', () => {
    const b = recMb('b', 1000);
    const a1 = { ...recMb('a', 1000), recent: hist('b', 'x', 'y') };
    expect(violatesRepeatLimit(a1, b)).toBe(false);
    const a2 = { ...recMb('a', 1000), recent: hist('b', 'b', 'x', 'y') };
    expect(violatesRepeatLimit(a2, b)).toBe(true);
    // 4 ta boshqa jangdan keyin eski uchrashuv oynadan chiqadi.
    const a3 = { ...recMb('a', 1000), recent: hist('b', 'b', 'x', 'y', 'z') };
    expect(violatesRepeatLimit(a3, b)).toBe(false);
    // B ning tarixi ham tekshiriladi.
    expect(violatesRepeatLimit(recMb('a', 1000), { ...b, recent: hist('a', 'q', 'a') })).toBe(true);
    expect(checkPair(side(a2), side(b))).toEqual({ ok: false, reason: 'repeat_limit' });
  });

  it('qayta baholanayotgan o‘yinchi uchun oyna kengaymaydi', () => {
    const r = { ...recMb('a', 1000), quality: { consecutivePoor: 0, fastAdaptRemaining: 0, recalibrationRemaining: 3, recalibrations: 1 } };
    expect(searchWindow(60_000, r)).toBe(50);
    expect(checkPair(side(r, 60_000), side(recMb('b', 1060), 60_000))).toEqual({ ok: false, reason: 'window' });
    expect(checkPair(side(r, 60_000), side(recMb('b', 1040), 60_000)).ok).toBe(true);
  });
});

describe('Hovuzlar', () => {
  it('yosh guruhlari alohida', () => {
    expect(resolvePool({ ageGroup: 'teen' })).toEqual({ ok: true, poolKey: 'public|teen' });
    expect(resolvePool({ ageGroup: 'pro' })).toEqual({ ok: true, poolKey: 'public|pro' });
  });

  it('bolalar ommaviy arenaga faqat ota-ona roziligi bilan', () => {
    expect(resolvePool({ ageGroup: 'kids' })).toEqual({ ok: false, reason: 'kids_no_parental_consent' });
    expect(resolvePool({ ageGroup: 'kids', parentalConsent: true })).toEqual({ ok: true, poolKey: 'public|kids' });
  });

  it('maktab/sinf hovuzi (bolalar o‘qituvchi xonasida rozilik so‘ralmaydi)', () => {
    expect(resolvePool({ ageGroup: 'kids' }, { kind: 'school', schoolId: 's12', classId: '5b' })).toEqual({ ok: true, poolKey: 'school:s12:class:5b|kids' });
    expect(resolvePool({ ageGroup: 'teen' }, { kind: 'school', schoolId: 's12' })).toEqual({ ok: true, poolKey: 'school:s12|teen' });
  });

  it('anti-cheat belgilagan hisob odamlar hovuzidan chiqariladi', () => {
    expect(resolvePool({ ageGroup: 'pro', flagged: true })).toEqual({ ok: false, reason: 'flagged' });
    expect(resolvePool({ ageGroup: 'pro', flagged: true }, { kind: 'school', schoolId: 's' })).toEqual({ ok: false, reason: 'flagged' });
    const cfg = createMatchmakingConfig({ pools: { flaggedExcludedFromSchoolPools: false } });
    expect(resolvePool({ ageGroup: 'pro', flagged: true }, { kind: 'school', schoolId: 's' }, cfg).ok).toBe(true);
  });
});

describe('Navbat', () => {
  it('belgilangan hisob navbatga qo‘yilmaydi — darhol bot', () => {
    const r = enqueue(createQueue(), { record: recMb('f', 1000), profile: { ageGroup: 'pro', flagged: true }, nowMs: 0 });
    expect(r.status).toBe('bot_only');
    if (r.status === 'bot_only') expect(r.offer.reason).toBe('flagged');
    expect(r.state.entries).toHaveLength(0);
  });

  it('rozilik yo‘q bola — bot (1–3 daraja)', () => {
    const r = enqueue(createQueue(), { record: recMb('k', 1400), profile: { ageGroup: 'kids' }, nowMs: 0 });
    expect(r.status).toBe('bot_only');
    if (r.status === 'bot_only') expect(r.offer.level).toBeLessThanOrEqual(3);
  });

  it('ikki marta navbatga qo‘yilmaydi', () => {
    const s = queueOf([{ r: recMb('a', 1000) }]);
    expect(enqueue(s, { record: recMb('a', 1000), profile: pro, nowMs: 1 }).status).toBe('already_queued');
  });

  it('eng yaqin MB li raqib tanlanadi, juftlanganlar navbatdan chiqadi', () => {
    const s = queueOf([{ r: recMb('a', 1000) }, { r: recMb('b', 1040) }, { r: recMb('c', 1010) }]);
    const t = tickQueue(s, 0);
    expect(t.matches).toHaveLength(1);
    expect(t.matches[0]!.players).toEqual(['a', 'c']);
    expect(t.state.entries.map((e) => e.playerId)).toEqual(['b']);
  });

  it('eng uzoq kutgan o‘yinchiga birinchi navbatda raqib qidiriladi', () => {
    const s = queueOf([{ r: recMb('late', 1020), at: 5_000 }, { r: recMb('early', 1000), at: 0 }, { r: recMb('mid', 1030), at: 2_000 }]);
    const t = tickQueue(s, 6_000);
    expect(t.matches[0]!.players).toEqual(['early', 'late']);
  });

  it('kutish bilan oyna kengayadi va juftlik topiladi', () => {
    const s = queueOf([{ r: recMb('a', 1000), at: 0 }, { r: recMb('b', 1090), at: 0 }]);
    expect(tickQueue(s, 9_000).matches).toHaveLength(0);
    expect(tickQueue(s, 19_999).matches).toHaveLength(0);
    expect(tickQueue(s, 20_000).matches).toHaveLength(1);
  });

  it('35 s dan keyin bot taklif qilinadi (bir marta), qidiruv davom etadi', () => {
    let s = queueOf([{ r: recMb('a', 1000), at: 0 }]);
    let t = tickQueue(s, 34_999);
    expect(t.botOffers).toHaveLength(0);
    t = tickQueue(t.state, 35_000);
    expect(t.botOffers).toEqual([{ playerId: 'a', level: 4, reason: 'timeout', waitedMs: 35_000 }]);
    t = tickQueue(t.state, 40_000);
    expect(t.botOffers).toHaveLength(0);
    s = enqueue(t.state, { record: recMb('b', 1100), profile: pro, nowMs: 40_000 }).state;
    expect(tickQueue(s, 40_000).matches).toHaveLength(1);
  });

  it('kuchli o‘yinchi uzoq kutsa ham kuchsizga tushmaydi — bot oladi', () => {
    const s = queueOf([{ r: recMb('pro', 1500), at: 0 }, { r: recMb('weak', 1150), at: 0 }]);
    const t = tickQueue(s, 600_000);
    expect(t.matches).toHaveLength(0);
    expect(t.botOffers.map((o) => o.playerId).sort()).toEqual(['pro', 'weak']);
    expect(explainPair(s, 'pro', 'weak', 600_000)).toBe('expected_bounds');
  });

  it('bolalar va kattalar navbatda ham aralashmaydi', () => {
    const s = queueOf([
      { r: recMb('kid', 900), profile: { ageGroup: 'kids', parentalConsent: true } },
      { r: recMb('adult', 900) },
      { r: recMb('teen', 900), profile: { ageGroup: 'teen' } },
    ]);
    expect(tickQueue(s, 120_000).matches).toHaveLength(0);
    expect(explainPair(s, 'kid', 'adult', 0)).toBe('different_pool');
  });

  it('yangi o‘yinchi mos raqib bo‘lmasa botga yo‘naltiriladi', () => {
    const s = queueOf([{ r: recMb('n', 1000, 0) }, { r: recMb('v', 1020, 100) }]);
    const t = tickQueue(s, 35_000);
    expect(t.matches).toHaveLength(0);
    expect(t.botOffers.map((o) => o.playerId)).toContain('n');
  });

  it('Matchmaker o‘rami', () => {
    const mm = new Matchmaker();
    mm.enqueue({ record: recMb('a', 1000), profile: pro, nowMs: 0 });
    mm.enqueue({ record: recMb('b', 1000), profile: pro, nowMs: 0 });
    mm.enqueue({ record: recMb('c', 1000), profile: pro, nowMs: 0 });
    mm.dequeue('c');
    expect(mm.size).toBe(2);
    expect(mm.tick(100).matches).toHaveLength(1);
    expect(mm.size).toBe(0);
  });

  it('deterministik: kirish tartibi bir xil bo‘lsa natija bir xil', () => {
    const mk = () => queueOf(Array.from({ length: 30 }, (_, i) => ({ r: recMb(`p${i}`, 900 + ((i * 37) % 200)), at: i * 100 })));
    expect(tickQueue(mk(), 10_000)).toEqual(tickQueue(mk(), 10_000));
  });
});

describe('Bot darajasini tavsiya qilish', () => {
  it('MB bandlari bo‘yicha (yangi o‘yinchi — 1-daraja)', () => {
    expect(recommendBotLevel(newSkillRecord('n'), 'pro')).toBe(1);
    expect(recommendBotLevel(recMb('a', 900), 'pro')).toBe(3);
    expect(recommendBotLevel(recMb('a', 1400), 'pro')).toBe(6);
  });

  it('yetarli tarix bo‘lsa sof WPM ga eng yaqin bot', () => {
    const r = { ...recMb('a', 700), recent: hist('x', 'y', 'z').map((b) => ({ ...b, netWpm: 58 })) };
    expect(recommendBotLevel(r, 'pro')).toBe(4);
  });

  it('bolalarga 3-darajadan yuqori bot taklif qilinmaydi', () => {
    const r = { ...recMb('a', 1400), recent: hist('x', 'y', 'z').map((b) => ({ ...b, netWpm: 100 })) };
    expect(recommendBotLevel(r, 'kids')).toBe(3);
    expect(recommendBotLevel(r, 'teen')).toBe(6);
  });
});
