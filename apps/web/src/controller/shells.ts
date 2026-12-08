/**
 * Yosh qobiqlari (hujjat 7.1): 6–12 (bolalar), 13–17 (o‘smirlar), 18+ (kattalar).
 * Qobiq yadro yosh rejimini, lug‘at yosh guruhini, ruxsat etilgan bot darajalarini
 * va ko‘rinishni belgilaydi.
 */

import type { AgeMode } from '@teztype/core';
import type { AgeGroup } from '@teztype/dictionary';
import { allowedBotLevels, type BotLevel } from '@teztype/bot-ai';

export type Shell = AgeGroup; // 'kids' | 'teen' | 'pro'
export const SHELL_IDS: readonly Shell[] = ['kids', 'teen', 'pro'];

export interface ShellInfo {
  id: Shell;
  ages: string;
  title: string;
  /** Yadro yosh rejimi: bolalarda 2 qatlam, xato jazosi yo‘q, vaqt cheksiz. */
  ageMode: AgeMode;
  botLevels: BotLevel[];
  /** Ommaviy arena ota-ona ruxsatini talab qiladimi. */
  publicNeedsConsent: boolean;
  /** Taxallusni o‘zi tanlay oladimi (bolalarga — avtomatik). */
  freeNickname: boolean;
}

export const SHELLS: Readonly<Record<Shell, ShellInfo>> = {
  kids: { id: 'kids', ages: '6–12', title: 'Bolalar', ageMode: 'kids', botLevels: allowedBotLevels('kids'), publicNeedsConsent: true, freeNickname: false },
  teen: { id: 'teen', ages: '13–17', title: 'Oʻsmirlar', ageMode: 'standard', botLevels: allowedBotLevels('teen'), publicNeedsConsent: false, freeNickname: true },
  pro: { id: 'pro', ages: '18+', title: 'Kattalar', ageMode: 'standard', botLevels: allowedBotLevels('pro'), publicNeedsConsent: false, freeNickname: true },
};

export function isShell(v: unknown): v is Shell {
  return v === 'kids' || v === 'teen' || v === 'pro';
}
