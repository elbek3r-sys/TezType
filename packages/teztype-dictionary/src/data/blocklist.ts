/**
 * MINIMAL NAMUNAVIY qora ro‘yxat.
 *
 * Bu faqat tuzilma namunasi: haqiqiy ro‘yxat moderatsiya qilingan manbadan
 * (`BlocklistFile` JSON, sxema: data/blocklist.schema.json) yuklanadi va
 * `createModerator([PLACEHOLDER_BLOCKLIST, moderatedFile])` yoki import CLI
 * `--blocklist fayl.json` orqali ulanadi. Bu yerga yangi so‘z qo‘shmang —
 * moderatsiya jarayonidan o‘tgan alohida faylga qo‘shing.
 */

import type { BlocklistFile } from '../blocklist.js';

export const PLACEHOLDER_BLOCKLIST: BlocklistFile = Object.freeze({
  format: 'teztype-blocklist',
  version: 1,
  source: {
    name: 'placeholder (namuna, @teztype/core SAMPLE_BANNED_WORDS bilan bir xil)',
    updatedAt: '2026-12-07',
  },
  entries: [
    // «axmoq» alohida yozilmaydi: skeletda x→h, shuning uchun «ahmoq» uni ham qamraydi.
    { term: 'ahmoq', match: 'stem', category: 'insult', severity: 1, note: 'namuna' },
    { term: 'tentak', match: 'stem', category: 'insult', severity: 1, note: 'namuna' },
  ],
  allow: [],
}) as BlocklistFile;
