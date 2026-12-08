import { describe, expect, it } from 'vitest';
import { isWrongLayoutKey } from '../src/controller/keys';
import { memoryStore } from '../src/controller/storage';
import { PROFILE_STORAGE_KEY, restore } from '../src/controller/profiles';
import { consistencyOf, createTest, modeKey, testBackspace, testKey, testResult, testTick, wordView, type TestState } from '../src/controller/speedtest';
import { addTestResult, emptyStats, practiceStreak, sanitizeStats } from '../src/controller/stats';
import { createAppStore } from '../src/store';

const typeWord = (s: TestState, w: string, t0: number, step = 100): [TestState, number] => {
  let t = t0;
  for (const ch of w) s = testKey(s, ch, (t += step));
  return [s, t];
};

describe('tezlik testi (controller)', () => {
  it('so‘z rejimi: to‘g‘ri yozilsa 100% aniqlik, oxirgi so‘z bo‘shliqsiz yakunlanadi', () => {
    let s = createTest({ mode: { kind: 'words', count: 10 }, ageGroup: 'pro', seed: 1 });
    expect(s.words).toHaveLength(10);
    let t = 0;
    for (let i = 0; i < 10; i++) {
      [s, t] = typeWord(s, s.words[i]!, t);
      if (i < 9) s = testKey(s, ' ', (t += 100));
    }
    expect(s.finishedAtMs).not.toBeNull();
    const r = testResult(s);
    expect(r.accuracy).toBe(100);
    expect(r.correctWords).toBe(10);
    expect(r.wrongWords).toBe(0);
    // 100 ms/tugma = 120 WPM (yalpi); sof ham shunga yaqin
    expect(r.rawWpm).toBeGreaterThan(110);
    expect(r.wpm).toBeGreaterThan(100);
    expect(r.mode).toBe('words:10');
    expect(r.timeline.length).toBeGreaterThan(1);
  });

  it('xato + Backspace bilan tuzatish: so‘z to‘g‘ri, lekin aniqlik pasayadi; xato harf hisoblanadi', () => {
    let s = createTest({ mode: { kind: 'words', count: 10 }, ageGroup: 'pro', seed: 2 });
    const w = s.words[0]!;
    const wrong = w[0] === 'q' ? 'w' : 'q';
    s = testKey(s, wrong, 10);
    expect(wordView(s, 0)[0]!.state).toBe('err');
    s = testBackspace(s);
    expect(s.input).toBe('');
    let t = 10;
    [s, t] = typeWord(s, w, t);
    s = testKey(s, ' ', t + 100);
    expect(s.done[0]!.correct).toBe(true);
    expect(s.errorKeys[w[0]!]).toBe(1);
    expect(testResult(s, t + 200).accuracy).toBeLessThan(100);
  });

  it('chala so‘zdan keyin bo‘shliq — tushib qolgan belgilar hisoblanadi; bo‘sh so‘zda bo‘shliq e’tiborsiz', () => {
    let s = createTest({ mode: { kind: 'words', count: 10 }, ageGroup: 'pro', seed: 3 });
    expect(testKey(s, ' ', 1)).toBe(s);
    const w = s.words[0]!;
    s = testKey(s, w[0]!, 1);
    s = testKey(s, ' ', 2);
    expect(s.missedChars).toBe(w.length - 1);
    expect(s.done[0]!.correct).toBe(false);
    expect(s.wordIdx).toBe(1);
  });

  it('ortiqcha belgilar va Ctrl+Backspace', () => {
    let s = createTest({ mode: { kind: 'words', count: 10 }, ageGroup: 'pro', seed: 4 });
    let t = 0;
    [s, t] = typeWord(s, s.words[0]! + 'xx', t);
    expect(s.extraChars).toBe(2);
    expect(wordView(s, 0).filter((c) => c.state === 'extra')).toHaveLength(2);
    s = testBackspace(s, true);
    expect(s.input).toBe('');
  });

  it('vaqt rejimi: taymer birinchi tugmadan, vaqt tugaganda yakun va keyingi tugmalar e’tiborsiz', () => {
    let s = createTest({ mode: { kind: 'time', seconds: 15 }, ageGroup: 'pro', seed: 5 });
    expect(s.words.length).toBeGreaterThanOrEqual(60);
    expect(testTick(s, 99_999)).toBe(s); // boshlanmagan
    s = testKey(s, s.words[0]![0]!, 1000);
    expect(testTick(s, 15_999).finishedAtMs).toBeNull();
    s = testTick(s, 16_000);
    expect(s.finishedAtMs).toBe(16_000);
    expect(testKey(s, 'a', 16_100)).toBe(s);
    expect(testResult(s).durationMs).toBe(15_000);
  });

  it('apostrof variantlari bitta belgi; katta harf farqlanmaydi', () => {
    let s = createTest({ mode: { kind: 'words', count: 10 }, ageGroup: 'pro', seed: 6 });
    s = { ...s, words: ["o'qish", ...s.words.slice(1)], displayWords: ['oʻqish', ...s.displayWords.slice(1)] };
    for (const ch of ['O', 'ʻ', 'Q', 'i', 's', 'h']) s = testKey(s, ch, 10);
    expect(s.input).toBe("o'qish");
    expect(wordView(s, 0).every((c) => c.state === 'ok')).toBe(true);
  });

  it('zaif harflar rejimi: so‘zlarda shu harflar bor; ma’lumot kam bo‘lsa oddiy rejimga qaytadi', () => {
    const s = createTest({ mode: { kind: 'words', count: 25 }, source: 'weak', weakKeys: ['q', 'x'], ageGroup: 'pro', seed: 7 });
    expect(s.source).toBe('weak');
    expect(s.focusKeys).toEqual(['q', 'x']);
    expect(s.words.every((w) => /[qx]/.test(w))).toBe(true);
    expect(modeKey(s.mode, s.source)).toBe('words:25:weak');
    const none = createTest({ mode: { kind: 'words', count: 10 }, source: 'weak', weakKeys: [], ageGroup: 'pro', seed: 7 });
    expect(none.source).toBe('common');
  });

  it('bolalar: so‘zlar faqat bolalar to‘plamidan', () => {
    const kids = createTest({ mode: { kind: 'words', count: 50 }, ageGroup: 'kids', seed: 8 });
    expect(kids.words.length).toBe(50);
  });

  it('barqarorlik: bir tekis = 100, notekis — past', () => {
    expect(consistencyOf([60, 60, 60])).toBe(100);
    expect(consistencyOf([10, 110, 10, 110])).toBeLessThan(30);
    expect(consistencyOf([0, 0])).toBe(0);
  });

  it('≥250 WPM — shubhali', () => {
    let s = createTest({ mode: { kind: 'words', count: 10 }, ageGroup: 'pro', seed: 9 });
    let t = 0;
    [s, t] = typeWord(s, s.words[0]!, t, 10);
    s = testKey(s, ' ', t + 10);
    expect(testResult(s, t + 20).suspicious).toBe(true);
  });
});

describe('statistika: test, rekord, seriya', () => {
  const r = { mode: 'time:30', wpm: 50, rawWpm: 55, accuracy: 97, durationMs: 30_000, keystrokes: 140, errorKeys: { q: 2 } };

  it('rekord faqat oshganda', () => {
    const a = addTestResult(emptyStats(), r, 1);
    expect(a.pb).toBe(true);
    expect(a.stats.testBest['time:30']).toBe(50);
    expect(a.stats.totals.tests).toBe(1);
    const b = addTestResult(a.stats, { ...r, wpm: 45 }, 2);
    expect(b.pb).toBe(false);
    expect(b.stats.testBest['time:30']).toBe(50);
    const c = addTestResult(b.stats, { ...r, wpm: 61 }, 3);
    expect(c.pb).toBe(true);
    expect(c.previousBest).toBe(50);
    expect(addTestResult(emptyStats(), { ...r, rawWpm: 300 }, 1).stats.totals.tests).toBe(0);
  });

  it('sanitize: test yozuvlari va rekordlar saqlanadi, yaroqsiz kalitlar tashlanadi', () => {
    const st = addTestResult(emptyStats(), r, 1).stats;
    const back = sanitizeStats(JSON.parse(JSON.stringify({ ...st, testBest: { ...st.testBest, 'evil<script>': 5, 'time:60': 999 } })))!;
    expect(back.history[0]!.kind).toBe('test');
    expect(back.testBest).toEqual({ 'time:30': 50 });
    expect(back.totals.tests).toBe(1);
    // eski profil (testBest yo‘q) ham tiklanadi
    expect(sanitizeStats({ history: [] })!.testBest).toEqual({});
  });

  it('kunlik seriya', () => {
    const DAY = 86_400_000;
    const now = 100 * DAY + 3600_000;
    let st = emptyStats();
    expect(practiceStreak(st, now).days).toBe(0);
    for (const d of [97, 98, 99]) st = addTestResult(st, r, d * DAY + 1000).stats;
    // bugun hali yo‘q, kecha bor → seriya davom etmoqda
    expect(practiceStreak(st, now)).toEqual({ days: 3, today: false, todayCount: 0 });
    st = addTestResult(st, r, now).stats;
    expect(practiceStreak(st, now)).toEqual({ days: 4, today: true, todayCount: 1 });
    expect(practiceStreak(st, now + 3 * DAY).days).toBe(0);
  });
});

describe('klaviatura tartibi', () => {
  it('kirill harflari aniqlanadi', () => {
    expect(isWrongLayoutKey('л')).toBe(true);
    expect(isWrongLayoutKey('ў')).toBe(true);
    expect(isWrongLayoutKey('l')).toBe(false);
    expect(isWrongLayoutKey("'")).toBe(false);
    expect(isWrongLayoutKey('Shift')).toBe(false);
  });
});

describe('store: tezlik testi', () => {
  it('test store orqali o‘ynaladi, natija va rekord localStorage ga yoziladi', () => {
    let t = 0;
    const c = { now: () => 1_700_000_000_000 + t, perfNow: () => t };
    const storage = memoryStore();
    const s = createAppStore({ storage, ...c });
    s.getState().createProfile('pro', 'A');
    s.getState().navigate('test');
    expect(s.getState().screen).toBe('test');
    s.getState().startTest({ mode: { kind: 'words', count: 10 } });
    let guard = 0;
    while (!s.getState().testResult && guard++ < 500) {
      const d = s.getState().test!;
      const w = d.words[d.wordIdx]!;
      const ch = d.input.length < w.length ? w[d.input.length]! : ' ';
      t += 150;
      s.getState().testKey(ch, t);
    }
    const res = s.getState().testResult!;
    expect(res.accuracy).toBe(100);
    expect(res.pb).toBe(true);
    const saved = restore(storage.getItem(PROFILE_STORAGE_KEY));
    expect(saved.ok && saved.profile.stats.testBest['words:10']).toBe(res.wpm);
    expect(saved.ok && saved.profile.stats.totals.tests).toBe(1);
    s.getState().exitTest();
    expect(s.getState().screen).toBe('home');
    expect(s.getState().test).toBeNull();
  });
});
