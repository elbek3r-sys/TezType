/**
 * Hovuzlar (hujjat 7.1, 13.3, 13.7): yosh guruhlari, maktab/sinf hovuzlari,
 * ota-ona roziligi va anti-cheat belgisi.
 */

import { DEFAULT_MATCHMAKING_CONFIG, type MatchmakingConfig } from './config.js';
import type { PlayerProfile, PoolScope } from './types.js';

export type PoolIneligibleReason = 'flagged' | 'kids_no_parental_consent';

export type PoolResolution = { ok: true; poolKey: string } | { ok: false; reason: PoolIneligibleReason };

/**
 * O‘yinchi qaysi odamlar hovuzida juftlashadi. Faqat bir xil `poolKey` dagi
 * o‘yinchilar juftlashadi. Mos hovuz bo‘lmasa — faqat bot.
 *
 * - `public|kids`, `public|teen`, `public|pro` — yosh guruhlari aralashmaydi.
 * - `school:<id>[:class:<id>]|<yosh>` — maktab/sinf ichida.
 */
export function resolvePool(
  profile: PlayerProfile,
  scope: PoolScope = { kind: 'public' },
  cfg: MatchmakingConfig = DEFAULT_MATCHMAKING_CONFIG,
): PoolResolution {
  if (profile.flagged) {
    if (scope.kind === 'public' || cfg.pools.flaggedExcludedFromSchoolPools) return { ok: false, reason: 'flagged' };
  }
  if (scope.kind === 'public') {
    if (profile.ageGroup === 'kids' && cfg.pools.kidsRequireParentalConsent && !profile.parentalConsent) {
      return { ok: false, reason: 'kids_no_parental_consent' };
    }
    return { ok: true, poolKey: `public|${profile.ageGroup}` };
  }
  const cls = scope.classId ? `:class:${scope.classId}` : '';
  return { ok: true, poolKey: `school:${scope.schoolId}${cls}|${profile.ageGroup}` };
}
