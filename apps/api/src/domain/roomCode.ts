import { randomBytes, randomInt } from 'node:crypto';

/** Xona kodi alifbosi: O, I, 0, 1 chiqarilgan (adashtirmaslik uchun) — 32 belgi. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(len = 6): string {
  let s = '';
  for (let i = 0; i < len; i++) s += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  return s;
}

/** Foydalanuvchi kiritgan kodni normallashtirish: katta harf, bo‘shliqsiz; O→0 kabi chalkashliklar kodda yo‘q. */
export function normalizeRoomCode(input: string): string | null {
  const c = input.trim().toUpperCase().replace(/[\s-]/g, '');
  if (c.length !== 6) return null;
  for (const ch of c) if (!ROOM_CODE_ALPHABET.includes(ch)) return null;
  return c;
}

export function generateInviteToken(): string {
  return randomBytes(18).toString('base64url');
}
