/**
 * So‘z qiyinligi (hujjat 4.4: harf soni, murakkab harflar).
 *
 * Ball = tugmalar + birikmalar + tutuq + bir barmoq ketma-ketligi +
 * qator sakrashi + jimjiloq + asosiy qatordan tashqari tugmalar (og‘irliklar
 * `config.difficulty.weights` da). Ball chegaralari bo‘yicha easy/medium/hard.
 * Deterministik: faqat so‘zning o‘ziga bog‘liq.
 */

import { DEFAULT_DICTIONARY_CONFIG, type Difficulty, type DictionaryConfig } from './config.js';
import { keyInfo } from './keyboard.js';
import { measureText } from './normalize.js';

export interface DifficultyFeatures {
  keystrokes: number;
  digraphs: number;
  tutuq: number;
  sameFinger: number;
  rowJumps: number;
  pinky: number;
  offHome: number;
}

export interface DifficultyResult {
  level: Difficulty;
  /** 2 xona aniqlikda yaxlitlangan ball. */
  score: number;
  features: DifficultyFeatures;
}

export function difficultyFeatures(word: string, config: DictionaryConfig = DEFAULT_DICTIONARY_CONFIG): DifficultyFeatures {
  const m = measureText(word, config.normalization);
  const chars = [...m.canonical];
  let sameFinger = 0;
  let rowJumps = 0;
  let pinky = 0;
  let offHome = 0;
  for (let i = 0; i < chars.length; i++) {
    const k = keyInfo(chars[i]!);
    if (!k) continue;
    if ((k.finger === 'L5' || k.finger === 'R5') && k.key !== 'a') pinky++;
    if (k.row !== 'home' && k.row !== 'space') offHome++;
    const p = i > 0 ? keyInfo(chars[i - 1]!) : undefined;
    if (p) {
      if (p.finger === k.finger && p.key !== k.key && k.finger !== 'T') sameFinger++;
      if ((p.row === 'top' && k.row === 'bottom') || (p.row === 'bottom' && k.row === 'top')) rowJumps++;
    }
  }
  return { keystrokes: m.keystrokes, digraphs: m.digraphCount, tutuq: m.tutuq, sameFinger, rowJumps, pinky, offHome };
}

export function computeDifficulty(word: string, config: DictionaryConfig = DEFAULT_DICTIONARY_CONFIG): DifficultyResult {
  const f = difficultyFeatures(word, config);
  const w = config.difficulty.weights;
  const raw =
    f.keystrokes * w.keystroke +
    f.digraphs * w.digraph +
    f.tutuq * w.tutuq +
    f.sameFinger * w.sameFinger +
    f.rowJumps * w.rowJump +
    f.pinky * w.pinky +
    f.offHome * w.offHome;
  const score = Math.round(raw * 100) / 100;
  const level: Difficulty = score <= config.difficulty.easyMax ? 'easy' : score <= config.difficulty.mediumMax ? 'medium' : 'hard';
  return { level, score, features: f };
}
