import { getCurrentTarget } from '@teztype/core';
import type { ArenaMatch } from '../src/controller/arena';

export const WORDS = ['kitob', 'maktab', 'daftar', 'quyosh', "o'qituvchi"];
export const KIDS_WORDS = ['bahor', 'yulduz', 'osmon', 'kapalak', 'olmaxon'];

/** Deterministik «odam»: har `keyMs` da keyingi belgini bosadi, har `errorEvery`-tugmada xato qiladi. */
export function playHuman(m: ArenaMatch, opts: { keyMs: number; errorEvery?: number; startMs?: number; maxMs?: number; restoreWhenDamaged?: boolean }): void {
  let t = opts.startMs ?? 800;
  let n = 0;
  const limit = (m.state.endsAtMs ?? m.state.startedAtMs + 240_000) + 1;
  const maxT = Math.min(limit, m.state.startedAtMs + (opts.maxMs ?? 600_000));
  while (!m.ended && t < maxT) {
    const me = m.playerState();
    if (opts.restoreWhenDamaged && t >= me.modeCooldownUntilMs && (!me.attempt || me.attempt.pos === 0)) {
      const damaged = me.words.some((w) => !w.lost && w.layers < w.maxLayers) && me.layersRestored < m.state.rules.restoreLimit;
      if (damaged && me.mode === 'attack') m.switchMode(t, 'restore');
      else if (!damaged && me.mode === 'restore') m.switchMode(t, 'attack');
    }
    const cur = getCurrentTarget(m.state, m.playerId);
    if (cur) {
      n++;
      const expected = [...cur.word][cur.pos]!;
      const wrong = opts.errorEvery && n % opts.errorEvery === 0 && cur.pos > 0 ? (expected === 'q' ? 'w' : 'q') : expected;
      // Tutuqni turli variantlarda bosamiz — yadro kanonik `'` ga keltiradi.
      m.key(wrong === "'" ? (n % 2 ? '‘' : 'ʻ') : wrong, t);
    } else m.tick(t);
    t += opts.keyMs + ((n * 37) % 60) - 30; // ±30 ms tebranish
  }
  if (!m.ended) m.finish(t);
}
