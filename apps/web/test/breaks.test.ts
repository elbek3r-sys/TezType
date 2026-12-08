import { describe, expect, it } from 'vitest';
import { BREAK_AFTER_MS, BREAK_LENGTH_MS, breakRemainingMs, endPlay, NO_PLAY, notePlay, PLAY_IDLE_RESET_MS } from '../src/controller/breaks';

const MIN = 60_000;

describe('tanaffus eslatmasi (FX-10)', () => {
  it('20 daqiqa uzluksiz o‘yindan keyin jang tugagach 60 s tanaffus, so‘ng hisob noldan', () => {
    let s = NO_PLAY;
    let t = 0;
    // 3 daqiqalik janglar, orasida 30 s
    for (let i = 0; i < 5; i++) {
      s = notePlay(s, t);
      t += 3 * MIN;
      s = endPlay(s, t);
      expect(breakRemainingMs(s, t)).toBe(0);
      t += 30_000;
    }
    s = notePlay(s, t);
    t += 3 * MIN; // jami ≥ 20 daqiqa
    expect(t).toBeGreaterThanOrEqual(BREAK_AFTER_MS);
    s = endPlay(s, t);
    expect(breakRemainingMs(s, t)).toBe(BREAK_LENGTH_MS);
    expect(breakRemainingMs(s, t + 59_000)).toBe(1_000);
    expect(breakRemainingMs(s, t + BREAK_LENGTH_MS)).toBe(0);
    expect(s.startedAt).toBeNull();
  });

  it('5 daqiqadan uzun faoliyatsizlik hisobni qaytadan boshlaydi', () => {
    let s = notePlay(NO_PLAY, 0);
    s = endPlay(s, 15 * MIN);
    s = notePlay(s, 15 * MIN + PLAY_IDLE_RESET_MS + 1);
    s = endPlay(s, 15 * MIN + PLAY_IDLE_RESET_MS + 1 + 10 * MIN);
    expect(s.breakUntil).toBeNull();
  });
});
