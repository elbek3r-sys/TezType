/** Audit 2026-12-08: token eksportda yo‘q, begona import token/URL olmaydi, server manzili tekshiruvi, «Keyingi qadam». */
import { describe, expect, it } from 'vitest';
import { apiUrlProblem } from '../src/controller/api';
import { nextStep } from '../src/controller/nextStep';
import { createDefaultProfile, serialize } from '../src/controller/profiles';
import { memoryStore } from '../src/controller/storage';
import { createAppStore } from '../src/store';
import { WORDS } from './helpers';

const deps = () => ({ storage: memoryStore(), now: () => 1_700_000_000_000, perfNow: () => 0, defaultApiUrl: 'https://api.example.uz' });

describe('profil eksport/import xavfsizligi', () => {
  it('eksport faylida sessiya tokeni yo‘q', () => {
    const s = createAppStore(deps());
    s.getState().createProfile('pro', 'A');
    s.setState((st) => ({ profile: { ...st.profile!, account: { apiUrl: 'https://api.example.uz', token: 'SECRET.JWT.TOKEN', userId: 'u1', nickname: 'A' } } }));
    const out = s.getState().exportProfile()!;
    expect(out).not.toContain('SECRET.JWT.TOKEN');
    expect(JSON.parse(out).profile.account).toBeNull();
  });

  it('import qilingan fayldagi token va server manzili qabul qilinmaydi', () => {
    const s = createAppStore(deps());
    s.getState().createProfile('teen', 'Me');
    const evil = {
      ...createDefaultProfile({ shell: 'teen', nickname: 'B', apiUrl: 'https://evil.example' }),
      lifeWords: WORDS,
      account: { apiUrl: 'https://evil.example', token: 'stolen', userId: 'x', nickname: 'B' },
    };
    expect(s.getState().importProfile(serialize(evil)).ok).toBe(true);
    expect(s.getState().profile?.account).toBeNull();
    expect(s.getState().profile?.settings.apiUrl).toBe('https://api.example.uz');
  });
});

describe('apiUrlProblem', () => {
  it('https va localhost http ruxsat, qolganlari rad', () => {
    expect(apiUrlProblem('https://api.teztype.uz')).toBeNull();
    expect(apiUrlProblem('http://localhost:3000')).toBeNull();
    expect(apiUrlProblem('http://127.0.0.1:3000')).toBeNull();
    expect(apiUrlProblem('http://api.teztype.uz')).toMatch(/https/);
    expect(apiUrlProblem('javascript:alert(1)')).not.toBeNull();
    expect(apiUrlProblem('https://user:pw@api.teztype.uz')).not.toBeNull();
    expect(apiUrlProblem('teztype')).not.toBeNull();
  });

  it('noto‘g‘ri manzil bilan kirish so‘rov yubormaydi', async () => {
    let called = 0;
    const s = createAppStore({ ...deps(), fetch: async () => (called++, new Response('{}')) });
    s.getState().createProfile('pro', 'A');
    await s.getState().connect({ apiUrl: 'http://evil.example', login: 'a', password: 'parol12345' });
    expect(called).toBe(0);
    expect(s.getState().online.status).toBe('error');
    expect(s.getState().online.message).toMatch(/https/);
  });
});

describe('nextStep', () => {
  it('jon so‘zlari → 1-dars → birinchi jang → keyingi dars', () => {
    let p = createDefaultProfile({ shell: 'teen', nickname: 'A' });
    expect(nextStep(p).kind).toBe('words');
    p = { ...p, lifeWords: WORDS };
    expect(nextStep(p)).toMatchObject({ kind: 'lesson', stage: 1, step: 2 });
    p = { ...p, lessons: { 1: { bestWpm: 20, bestAccuracy: 97, stars: 1, passed: true, attempts: 1 } } };
    expect(nextStep(p)).toMatchObject({ kind: 'arena', step: 3 });
    p = { ...p, stats: { ...p.stats, totals: { ...p.stats.totals, battles: 1 } } };
    expect(nextStep(p)).toMatchObject({ kind: 'lesson', stage: 2, step: 4 });
  });
});
