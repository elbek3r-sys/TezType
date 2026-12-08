import { describe, expect, it } from 'vitest';
import { addBattleResult, addLessonResult, emptyStats, sanitizeStats, summarizeStats } from '../src/controller/stats';

const summary = { playerId: 'u', aliveWords: 3, layersLeft: 6, score: 9, accuracy: 95, grossWpm: 42, netWpm: 38, keystrokes: 300, correct: 285, errors: 15, wordsCompleted: 30, layersRestored: 1, errorKeys: { o: 4, "'": 2 } };

describe('stats', () => {
  it('jang va dars natijalari jamlanadi', () => {
    let s = addBattleResult(emptyStats(), summary, true, 'bot', 120_000, 1000);
    s = addBattleResult(s, summary, false, 'public', 120_000, 2000);
    s = addLessonResult(s, { stage: 1, wpm: 20, accuracy: 97, durationMs: 30_000, keystrokes: 80, errorKeys: { f: 1, o: 1 } }, 3000);
    expect(s.totals).toMatchObject({ battles: 2, wins: 1, losses: 1, lessons: 1, keystrokes: 680 });
    expect(s.keyErrors).toEqual({ o: 9, "'": 4, f: 1 });
    const sum = summarizeStats(s, 3000);
    expect(sum.winRate).toBe(50);
    expect(sum.weakKeys[0]).toEqual({ key: 'o', errors: 9 });
    expect(sum.sessions7d).toBe(3);
  });

  it('≥250 WPM natija hisobga olinmaydi', () => {
    const s = addBattleResult(emptyStats(), { ...summary, grossWpm: 300 }, true, 'bot', 1000, 1);
    expect(s.totals.battles).toBe(0);
    expect(addLessonResult(emptyStats(), { stage: 1, wpm: 260, accuracy: 100, durationMs: 1000, keystrokes: 10, errorKeys: {} }, 1).history).toHaveLength(0);
  });

  it('sanitizeStats: obyekt bo‘lmasa null, tarix chegarasi 200', () => {
    expect(sanitizeStats('x')).toBeNull();
    const h = Array.from({ length: 250 }, (_, i) => ({ kind: 'lesson', atMs: i, wpm: 1, accuracy: 1, durationMs: 1 }));
    expect(sanitizeStats({ history: h })!.history).toHaveLength(200);
  });
});
