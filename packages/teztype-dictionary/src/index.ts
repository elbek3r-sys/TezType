/**
 * @teztype/dictionary — o‘zbek lotin lug‘ati, normalizatsiya va filtratsiya.
 * Platformadan mustaqil (brauzer + Node). Fayl tizimi yordamchilari:
 * `@teztype/dictionary/node`.
 */
export * from './config.js';
export * from './normalize.js';
export * from './keyboard.js';
export * from './difficulty.js';
export * from './similarity.js';
export * from './blocklist.js';
export * from './orthography.js';
export * from './lexicon.js';
export * from './validation.js';
export * from './rng.js';
export * from './deck.js';
export * from './exercises.js';
export * from './importer.js';
export { PLACEHOLDER_BLOCKLIST } from './data/blocklist.js';
export { SEED_GROUPS, type SeedGroup } from './data/seed-lexicon.js';
export { SEED_SENTENCES, SEED_TEXTS, type SeedText } from './data/sentences.js';
