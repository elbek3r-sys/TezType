/**
 * Botning 5 ta jon so‘zi `@teztype/dictionary` dagi `generateBalancedDeck`
 * orqali olinadi (seed bilan takrorlanadi).
 */

import { generateBalancedDeck } from '@teztype/dictionary';
import type { BotAgeGroup } from './levels.js';

export type DeckAgeGroup = 'kids' | 'teen' | 'pro';

/** `generateBalancedDeck` bilan mos imzo (sinovlarda almashtirish mumkin). */
export type DeckGenerator = (
  seed: string | number,
  options: { ageGroup: DeckAgeGroup },
) => { words: readonly string[] } | readonly string[];

export const defaultDeckGenerator: DeckGenerator = (seed, options) => generateBalancedDeck(seed, options);

export function deckAgeGroup(age: BotAgeGroup): DeckAgeGroup {
  if (age === 'kids') return 'kids';
  if (age === 'teen') return 'teen';
  return 'pro';
}

/** Bot so‘zlarini olish. Seed botning o‘z RNG seedidan ajratilgan (`<seed>:deck`). */
export function botDeck(seed: string | number, age: BotAgeGroup, generator: DeckGenerator = defaultDeckGenerator): string[] {
  const r = generator(`${seed}:deck`, { ageGroup: deckAgeGroup(age) });
  const words = Array.isArray(r) ? r : (r as { words: readonly string[] }).words;
  return [...words];
}
