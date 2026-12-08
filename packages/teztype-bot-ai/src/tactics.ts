/**
 * Bot taktikasi: qaysi rejimda (hujum/tiklash) va qaysi so‘z ustida ishlash.
 *
 * 5–6 darajalar («oqilona») uchun asosiy g‘oya — poyga:
 *   TTK_men   = raqibning barcha qatlamlarini tushirish uchun vaqt,
 *   TTK_raqib = raqib meni yo‘q qilishi uchun vaqt (faqat ko‘rinadigan
 *               natijalardan baholangan tezlik bilan).
 * Tiklash 1 qatlam uchun o‘z so‘zini 2 marta yozishni talab qiladi, raqibga esa
 * faqat 1 marta yozish qo‘shadi — shuning uchun u faqat aniq foyda bo‘lsa
 * (tezlik ustunligi, vaqt tugashi oldidan ball) qilinadi.
 */

import type { Mode } from '@teztype/core';
import { estimateOpponentRate, keysToKill, type Observation, type WordView } from './observe.js';

export type TacticReason =
  | 'default'
  | 'no_restore_target'
  | 'race_won'
  | 'finish_threat'
  | 'keep_restoring'
  | 'restore_doomed'
  | 'endgame_restore'
  | 'endgame_attack'
  | 'restore_gain'
  | 'attack_better'
  | 'naive_restore'
  | 'restore_done';

export interface TacticDecision {
  mode: Mode;
  /** Shu rejimdagi istalgan nishon (`null` — yadro tanlagani). */
  target: number | null;
  reason: TacticReason;
}

export function restorableWords(obs: Observation): WordView[] {
  if (obs.me.layersRestored >= obs.me.restoreLimit) return [];
  return obs.me.words.filter((w) => !w.lost && w.layers < w.maxLayers);
}

/** Raqib soyasi faol turgan, oxirgi qatlamdagi so‘z — tiklashga ulgurilmaydi. */
export function isDoomed(obs: Observation, w: WordView): boolean {
  return !!obs.threat && !obs.threat.fading && obs.threat.wordIndex === w.index && w.layers === 1;
}

/**
 * So‘zni oxirigacha yo‘q qilishning «ball/tugma» qiymati: har qatlam −1 ball,
 * oxirgisi qo‘shimcha −1 (so‘z yo‘qoladi) → (qatlam + 1) / (qatlam × uzunlik).
 */
export function attackValue(w: WordView): number {
  return (w.layers + 1) / (w.layers * w.len);
}

/** Hujum nishoni: ballni eng tez tushiradigan so‘z (kam qatlamli, qisqa). */
export function pickAttackTarget(obs: Observation): number | null {
  const a = obs.me.attempt;
  if (a && a.mode === 'attack' && a.pos > 0) return a.wordIndex;
  let best: WordView | null = null;
  let bestVal = -1;
  for (const w of obs.opp.words) {
    if (w.lost) continue;
    const val = attackValue(w);
    if (val > bestVal + 1e-12) {
      best = w;
      bestVal = val;
    }
  }
  return best ? best.index : null;
}

/** Tiklash nishoni: «halok» bo‘lmagan, eng qisqa (teng bo‘lsa eng zaif) so‘z. */
export function pickRestoreTarget(obs: Observation): WordView | null {
  const s = obs.me.restoreStreak;
  if (s) {
    const w = obs.me.words[s.wordIndex];
    if (w && !w.lost && w.layers < w.maxLayers && !isDoomed(obs, w)) return w;
  }
  const c = restorableWords(obs).filter((w) => !isDoomed(obs, w));
  c.sort((x, y) => x.len - y.len || x.layers - y.layers || x.index - y.index);
  return c[0] ?? null;
}

/** Joriy tiklash sikli tugashi uchun qolgan tugmalar. */
function restoreKeysLeft(obs: Observation, w: WordView): number {
  const req = obs.rules.restoreTypingsPerLayer;
  const done = obs.me.restoreStreak?.wordIndex === w.index ? obs.me.restoreStreak.count : 0;
  const a = obs.me.attempt;
  const pos = a && a.mode === 'restore' && a.wordIndex === w.index ? a.pos : 0;
  return (req - done) * w.len - pos;
}

/** Ma’lum vaqtda hujum bilan olinadigan ball (qatlam + yo‘qolgan so‘z). */
function attackScoreWithin(obs: Observation, keysAvailable: number): number {
  let keys = keysAvailable;
  const a = obs.me.attempt && obs.me.attempt.mode === 'attack' ? obs.me.attempt : null;
  const words = obs.opp.words.filter((w) => !w.lost).map((w) => ({ ...w }));
  words.sort((x, y) => {
    if (a && x.index === a.wordIndex) return -1;
    if (a && y.index === a.wordIndex) return 1;
    return attackValue(y) - attackValue(x) || x.index - y.index;
  });
  let score = 0;
  for (const w of words) {
    let first = a && w.index === a.wordIndex ? w.len - a.pos : w.len;
    while (w.layers > 0 && keys >= first) {
      keys -= first;
      first = w.len;
      w.layers -= 1;
      score += w.layers === 0 ? 2 : 1;
    }
    if (w.layers > 0) break;
  }
  return score;
}

/**
 * Oqilona (5–6 daraja) qaror.
 * @param myRate o‘z tezligi, tugma/ms (bot o‘z tezligini biladi — odam kabi).
 * @param switchCostMs rejim almashtirish narxi (sovish + reaksiya).
 */
export function decideSmart(obs: Observation, myRate: number, switchCostMs: number): TacticDecision {
  const attack = (reason: TacticReason): TacticDecision => ({ mode: 'attack', target: pickAttackTarget(obs), reason });
  const restore = (w: WordView, reason: TacticReason): TacticDecision => ({ mode: 'restore', target: w.index, reason });

  const cand = pickRestoreTarget(obs);
  if (restorableWords(obs).length === 0) return attack('no_restore_target');

  const oppRate = estimateOpponentRate(obs) ?? myRate;
  const inRestoreMode = obs.me.mode === 'restore';
  const attackProg = obs.me.attempt?.mode === 'attack' ? obs.me.attempt : null;
  const ttkMe = keysToKill(obs.opp.words, attackProg) / myRate + (inRestoreMode ? switchCostMs : 0);
  const threatProg = obs.threat && !obs.threat.fading ? { wordIndex: obs.threat.wordIndex, pos: obs.threat.progress } : null;
  const ttkOpp = keysToKill(obs.me.words, threatProg) / oppRate;

  // 1. Yarim qolgan tiklashni bekorga buzmaslik.
  const a = obs.me.attempt;
  const midRestore = inRestoreMode && ((a?.mode === 'restore' && a.pos > 0) || (obs.me.restoreStreak?.count ?? 0) >= 1);
  if (midRestore) {
    const idx = a?.mode === 'restore' ? a.wordIndex : obs.me.restoreStreak!.wordIndex;
    const w = obs.me.words[idx]!;
    if (isDoomed(obs, w)) {
      const oppLeftMs = (w.len - obs.threat!.progress) / oppRate;
      if (restoreKeysLeft(obs, w) / myRate > oppLeftMs) return attack('restore_doomed');
    }
    const leftMs = restoreKeysLeft(obs, w) / myRate;
    // Tiklashni tugatish poygani yutqazdirsa — darhol hujumga (tugatish xavfi).
    if (ttkMe <= ttkOpp && ttkMe + leftMs > ttkOpp) return attack('finish_threat');
    if (!w.lost && w.layers < w.maxLayers) return restore(w, 'keep_restoring');
  }

  // 2. Poygani yutayapman — faqat hujum.
  if (ttkMe <= ttkOpp * 0.95) return attack('race_won');
  if (!cand) return attack('no_restore_target');

  const enterCost = inRestoreMode ? 0 : switchCostMs;
  const restoreMs = enterCost + restoreKeysLeft(obs, cand) / myRate;

  // 3. Vaqt tugashi oldidan: ball bo‘yicha solishtirish.
  const tl = obs.timeLeftMs;
  if (tl !== null && tl < ttkMe && tl < ttkOpp) {
    const atkKeys = Math.max(0, (tl - (inRestoreMode ? switchCostMs : 0)) * myRate);
    const atkScore = attackScoreWithin(obs, atkKeys);
    if (restoreMs <= tl * 0.9 && atkScore < 1) return restore(cand, 'endgame_restore');
    return attack('endgame_attack');
  }

  // 4. Umumiy foyda: tiklash raqibga qo‘shadigan vaqt > menga ketadigan vaqt.
  const gain = cand.len / oppRate - (restoreMs + switchCostMs);
  if (gain > 0) return restore(cand, 'restore_gain');
  return attack('attack_better');
}
