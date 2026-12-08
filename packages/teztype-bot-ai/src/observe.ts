/**
 * Bot faqat odam o‘yinchi ekranda ko‘radigan ma’lumotdan foydalanadi:
 * o‘z va raqib so‘zlari/qatlamlari, o‘z so‘zlari ostidagi soya, taymer,
 * o‘z rejimi/sovish vaqti. Raqibning ichki holati (urinishi, statistikasi,
 * saqlangan yarim so‘zlari) ko‘rilmaydi — yashirin ustunlik yo‘q.
 */

import { getOpponent, getPlayer, resolveTarget, type BattleState, type Mode, type PlayerId } from '@teztype/core';

export interface WordView {
  index: number;
  /** Tugmalar soni (yadro qoidasi bo‘yicha). */
  len: number;
  layers: number;
  maxLayers: number;
  lost: boolean;
}

export interface Observation {
  t: number;
  startedAtMs: number;
  timeLeftMs: number | null;
  me: {
    id: PlayerId;
    mode: Mode;
    words: WordView[];
    layersRestored: number;
    restoreLimit: number;
    restoreStreak: { wordIndex: number; count: number } | null;
    attempt: { mode: Mode; wordIndex: number; pos: number } | null;
    cooldownUntilMs: number;
    /** Hozirgi rejimdagi standart nishon (yadro tanlaydigan). */
    defaultTarget: number | null;
    /** Tiklash rejimidagi standart nishon (`null` — tiklab bo‘lmaydi). */
    defaultRestoreTarget: number | null;
  };
  opp: { id: PlayerId; words: WordView[] };
  /** Mening so‘zim ostidagi raqib soyasi (ko‘rinadi). */
  threat: { wordIndex: number; progress: number; fading: boolean } | null;
  rules: { restoreTypingsPerLayer: number; modeSwitchCooldownMs: number; partialHoldMs: number };
}

const view = (ws: BattleState['players'][number]['words']): WordView[] =>
  ws.map((w, index) => ({ index, len: [...w.text].length, layers: w.layers, maxLayers: w.maxLayers, lost: w.lost }));

export function observe(s: BattleState, botId: PlayerId, t: number): Observation {
  const me = getPlayer(s, botId);
  const opp = getOpponent(s, botId);
  if (!me || !opp) throw new Error(`Bot ${botId} bu jangda yo‘q.`);
  return {
    t,
    startedAtMs: s.startedAtMs,
    timeLeftMs: s.endsAtMs === null ? null : Math.max(0, s.endsAtMs - t),
    me: {
      id: me.id,
      mode: me.mode,
      words: view(me.words),
      layersRestored: me.layersRestored,
      restoreLimit: s.rules.restoreLimit,
      restoreStreak: me.restoreStreak ? { ...me.restoreStreak } : null,
      attempt: me.attempt ? { mode: me.attempt.mode, wordIndex: me.attempt.wordIndex, pos: me.attempt.pos } : null,
      cooldownUntilMs: me.modeCooldownUntilMs,
      defaultTarget: resolveTarget(s, me),
      defaultRestoreTarget: resolveTarget(s, me, 'restore'),
    },
    opp: { id: opp.id, words: view(opp.words) },
    threat: me.shadow ? { wordIndex: me.shadow.wordIndex, progress: me.shadow.progress, fading: me.shadow.fadeAtMs !== null } : null,
    rules: {
      restoreTypingsPerLayer: s.rules.restoreTypingsPerLayer,
      modeSwitchCooldownMs: s.rules.modeSwitchCooldownMs,
      partialHoldMs: s.rules.partialHoldMs,
    },
  };
}

/** So‘zlarni yo‘q qilish uchun kerakli tugmalar (tirik so‘z × qatlam × uzunlik). */
export function keysToKill(words: readonly WordView[], progress?: { wordIndex: number; pos: number } | null): number {
  let k = 0;
  for (const w of words) if (!w.lost) k += w.layers * w.len;
  if (progress) k -= progress.pos;
  return Math.max(0, k);
}

/**
 * Raqib tezligini (tugma/ms) faqat ko‘rinadigan natijalardan baholash:
 * menga tushgan qatlamlar (+ men tiklaganlarim) va joriy soya.
 * Ma’lumot kam bo‘lsa `null`.
 */
export function estimateOpponentRate(obs: Observation): number | null {
  const elapsed = obs.t - obs.startedAtMs;
  const ws = obs.me.words;
  const avgLen = ws.reduce((s, w) => s + w.len, 0) / Math.max(1, ws.length);
  let keys = 0;
  for (const w of ws) keys += (w.maxLayers - w.layers) * w.len;
  keys += obs.me.layersRestored * avgLen;
  if (obs.threat && !obs.threat.fading) keys += obs.threat.progress;
  if (elapsed < 4000 || keys < 8) return null;
  return keys / elapsed;
}
