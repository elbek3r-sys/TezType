import { describe, expect, it } from 'vitest';
import {
  CALIBRATION_LOG_LIMIT,
  createDefaultProfile,
  isLessonUnlocked,
  kidsNickname,
  PROFILE_SCHEMA,
  restore,
  serialize,
  updateLesson,
} from '../src/controller/profiles';

describe('serialize / restore', () => {
  const p = { ...createDefaultProfile({ shell: 'teen', nickname: 'Tezkor', nowMs: 1000 }), lifeWords: ['kitob', 'maktab', 'daftar', 'quyosh', "o'qituvchi"] };

  it('aylanma: serialize → restore bir xil profil', () => {
    const r = restore(serialize(p, 5));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.profile).toEqual(p);
      expect(r.warnings).toEqual([]);
    }
  });

  it.each([
    [null, 'missing'],
    ['', 'missing'],
    ['{buzilgan', 'invalid_json'],
    ['"matn"', 'wrong_schema'],
    ['[]', 'wrong_schema'],
    [JSON.stringify({ schema: PROFILE_SCHEMA, version: 99, profile: {} }), 'wrong_schema'],
    [JSON.stringify({ schema: PROFILE_SCHEMA, version: 1, profile: { id: 'x', shell: 'alien', nickname: 'a' } }), 'invalid_profile'],
    [JSON.stringify({ schema: PROFILE_SCHEMA, version: 1, profile: { id: 'x', shell: 'pro', nickname: '   ' } }), 'invalid_profile'],
    [JSON.stringify({ schema: PROFILE_SCHEMA, version: 1, profile: null }), 'invalid_profile'],
  ])('xavfsiz rad etadi: %s → %s', (raw, reason) => {
    const r = restore(raw as string | null);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(reason);
  });

  it('qisman buzilgan profil: yaroqsiz bo‘limlar tozalanadi, qolgani saqlanadi', () => {
    const env = JSON.parse(serialize(p));
    env.profile.lifeWords = ['bir', 2];
    env.profile.stats = { history: [{ kind: 'lesson', atMs: 1, wpm: 20, accuracy: 90, durationMs: 1000 }, { kind: 'x' }], keyErrors: { a: 2, toolong: 1 }, totals: { lessons: -5, battles: 3 } };
    env.profile.lessons = { 1: { bestWpm: 10, bestAccuracy: 96, stars: 1, passed: true, attempts: 1 }, 2: { stars: 9 } };
    env.profile.calibration = { logs: [{ version: 1 }, 'x'], profile: { version: 1, level: 99 } };
    env.profile.account = { token: 5 };
    const r = restore(JSON.stringify(env));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.profile.nickname).toBe('Tezkor');
    expect(r.profile.lifeWords).toEqual([]);
    expect(r.profile.stats.history).toHaveLength(1);
    expect(r.profile.stats.keyErrors).toEqual({ a: 2 });
    expect(r.profile.stats.totals.lessons).toBe(0);
    expect(r.profile.stats.totals.battles).toBe(3);
    expect(r.profile.lessons[1]?.passed).toBe(true);
    expect(r.profile.lessons[2]).toBeUndefined();
    expect(r.profile.calibration).toEqual({ logs: [], profile: null });
    expect(r.profile.account).toBeNull();
    expect(r.warnings.length).toBeGreaterThanOrEqual(5);
  });

  it('bolalarga avtomatik taxallus; darslar ketma-ket ochiladi', () => {
    const k = createDefaultProfile({ shell: 'kids', nickname: 'yomon', nowMs: 77 });
    expect(k.nickname).toBe(kidsNickname(77));
    expect(isLessonUnlocked(k, 1)).toBe(true);
    expect(isLessonUnlocked(k, 2)).toBe(false);
    const k2 = updateLesson(k, 1, { wpm: 12, accuracy: 97, stars: 2, passed: true });
    expect(isLessonUnlocked(k2, 2)).toBe(true);
    const k3 = updateLesson(k2, 1, { wpm: 8, accuracy: 80, stars: 0, passed: false });
    expect(k3.lessons[1]).toMatchObject({ stars: 2, passed: true, bestWpm: 12, attempts: 2 });
    expect(CALIBRATION_LOG_LIMIT).toBe(20);
  });
});
