/**
 * Arena lobbisi qoidalari (UI dan mustaqil):
 * - Bot Arena — doim oflayn ishlaydi; bolalarga faqat 1–3 daraja.
 * - Tanishlar Arenasi — server kerak; 6 belgili xona kodi (O, I, 0, 1 yo‘q).
 * - Ommaviy Arena — server kerak; 6–12 yoshda ota-ona ruxsatisiz yopiq.
 */

import type { BotLevel } from '@teztype/bot-ai';
import { SHELLS, type Shell } from './shells';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

/** Foydalanuvchi kiritgan kodni normallashtiradi (server bilan bir xil); yaroqsiz bo‘lsa `null`. */
export function normalizeRoomCode(input: string): string | null {
  const c = input.trim().toUpperCase().replace(/[\s-]/g, '');
  if (c.length !== ROOM_CODE_LENGTH) return null;
  for (const ch of c) if (!ROOM_CODE_ALPHABET.includes(ch)) return null;
  return c;
}

export type LockReason = 'offline' | 'not_signed_in' | 'parent_consent' | 'no_life_words';

export interface ArenaAccess {
  ok: boolean;
  reason?: LockReason;
}

export interface LobbyInput {
  shell: Shell;
  lifeWordsReady: boolean;
  /** Server bilan WebSocket ulanishi bor. */
  online: boolean;
  signedIn: boolean;
  /** Server `GET /me` → `publicArenaAllowed` (bolalarda ota-ona ruxsati). */
  publicArenaAllowed: boolean;
}

export interface LobbyAccess {
  bot: ArenaAccess & { levels: BotLevel[] };
  friends: ArenaAccess;
  public: ArenaAccess;
}

export function lobbyAccess(i: LobbyInput): LobbyAccess {
  const info = SHELLS[i.shell];
  const words: ArenaAccess = i.lifeWordsReady ? { ok: true } : { ok: false, reason: 'no_life_words' };
  const server = (): ArenaAccess => {
    if (!i.signedIn) return { ok: false, reason: 'not_signed_in' };
    if (!i.online) return { ok: false, reason: 'offline' };
    return words;
  };
  const pub = server();
  return {
    bot: { ...words, levels: info.botLevels },
    friends: server(),
    public: pub.ok && info.publicNeedsConsent && !i.publicArenaAllowed ? { ok: false, reason: 'parent_consent' } : pub,
  };
}

export const LOCK_TEXT: Record<LockReason, string> = {
  offline: 'Server bilan aloqa yoʻq. Profil boʻlimida serverga ulaning.',
  not_signed_in: 'Bu arena uchun hisobga kiring (Profil → Server).',
  parent_consent: 'Ommaviy arena ota-ona ruxsati bilan ochiladi. Hozircha Bot va Tanishlar arenasida oʻynang.',
  no_life_words: 'Avval 5 ta jon soʻzingizni tanlang.',
};
