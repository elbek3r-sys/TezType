import { describe, expect, it } from 'vitest';
import { lobbyAccess, normalizeRoomCode } from '../src/controller/lobby';

describe('lobby', () => {
  it('xona kodi: 6 belgi, O/I/0/1 yo‘q, katta harf va bo‘shliqlar', () => {
    expect(normalizeRoomCode(' abc-234 ')).toBe('ABC234');
    expect(normalizeRoomCode('ABCD2O')).toBeNull();
    expect(normalizeRoomCode('ABCDI2')).toBeNull();
    expect(normalizeRoomCode('ABC012')).toBeNull();
    expect(normalizeRoomCode('ABC23')).toBeNull();
  });

  const base = { lifeWordsReady: true, online: true, signedIn: true, publicArenaAllowed: false };
  it('6–12: ommaviy arena ota-ona ruxsatisiz yopiq, bot faqat 1–3', () => {
    const a = lobbyAccess({ ...base, shell: 'kids' });
    expect(a.public).toEqual({ ok: false, reason: 'parent_consent' });
    expect(a.friends.ok).toBe(true);
    expect(a.bot.levels).toEqual([1, 2, 3]);
    expect(lobbyAccess({ ...base, shell: 'kids', publicArenaAllowed: true }).public.ok).toBe(true);
  });

  it('kattalar: hammasi ochiq; serversiz faqat Bot Arena', () => {
    expect(lobbyAccess({ ...base, shell: 'pro' }).public.ok).toBe(true);
    expect(lobbyAccess({ ...base, shell: 'pro' }).bot.levels).toHaveLength(6);
    const off = lobbyAccess({ ...base, shell: 'teen', online: false });
    expect(off.bot.ok).toBe(true);
    expect(off.friends.reason).toBe('offline');
    expect(lobbyAccess({ ...base, shell: 'teen', signedIn: false }).public.reason).toBe('not_signed_in');
    expect(lobbyAccess({ ...base, shell: 'pro', lifeWordsReady: false }).bot.reason).toBe('no_life_words');
  });
});
