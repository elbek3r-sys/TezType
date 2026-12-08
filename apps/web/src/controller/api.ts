/**
 * `apps/api` REST mijozi (Tanishlar xonalari, hisob, ota-ona ruxsati holati)
 * va WebSocket manzili. Barcha xatolar o‘zbekcha `ApiError` bilan qaytadi.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface MeResponse {
  user: { id: string; nickname: string; ageGroup: 'kids' | 'teen' | 'pro'; role: string };
  lifeWords: string[];
  publicArenaAllowed: boolean;
  flagged: boolean;
  rating: { mb: number; league: string; games: number; ratedGames: number };
}

export interface RoomInfo {
  id: string;
  kind: 'friends' | 'class';
  name: string;
  code?: string;
  members?: { userId: string; nickname: string; online: boolean; role?: string }[];
}

/**
 * Server manzilini tekshiradi: faqat http(s), localhost dan tashqarida faqat https —
 * parol va token shifrlanmagan kanal yoki begona sxema orqali ketmasin.
 * Xato bo‘lsa o‘zbekcha matn, to‘g‘ri bo‘lsa `null`.
 */
export function apiUrlProblem(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return 'Server manzili notoʻgʻri (masalan, https://teztype.uz).';
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'Server manzili http(s) bilan boshlanishi kerak.';
  if (u.username || u.password) return 'Server manzilida login/parol boʻlmasligi kerak.';
  // RFC 6761 zahira nomlari (localhost, *.localhost, *.test) hech qachon ochiq internetda bo‘lmaydi.
  const h = u.hostname;
  const local = h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.test') || h === '127.0.0.1' || h === '[::1]';
  if (u.protocol === 'http:' && !local) return 'Xavfsizlik uchun faqat https:// manzil qabul qilinadi.';
  return null;
}

export function wsUrl(apiUrl: string): string {
  return `${apiUrl.replace(/\/+$/, '').replace(/^http/, 'ws')}/ws`;
}

export class ApiClient {
  constructor(
    readonly baseUrl: string,
    private token: string | null = null,
    private readonly fetchImpl: Fetch = (i, init) => fetch(i, init),
  ) {}

  setToken(token: string | null): void {
    this.token = token;
  }

  private async req<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl.replace(/\/+$/, '')}${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new ApiError(0, 'network', 'Server bilan aloqa yoʻq.');
    }
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      const d = (data ?? {}) as { error?: string; code?: string; message?: string };
      throw new ApiError(res.status, d.error ?? d.code ?? 'http_error', d.message ?? `Server xatosi (${res.status}).`);
    }
    return data as T;
  }

  login(login: string, password: string) {
    return this.req<{ token: string; user: MeResponse['user'] }>('POST', '/auth/login', { login, password });
  }
  register(body: { nickname?: string; email?: string; password: string; ageGroup: 'kids' | 'teen' | 'pro'; parentEmail?: string }) {
    return this.req<{ token?: string; status: string; message?: string; user: MeResponse['user'] }>('POST', '/auth/register', { role: 'student', ...body });
  }
  me() {
    return this.req<MeResponse>('GET', '/me');
  }
  putLifeWords(words: string[]) {
    return this.req<{ words: { word: string; display: string }[] }>('PUT', '/me/life-words', { words });
  }
  createRoom(name: string) {
    return this.req<RoomInfo & { invitePath: string }>('POST', '/rooms', { kind: 'friends', name });
  }
  joinRoom(code: string) {
    return this.req<RoomInfo>('POST', '/rooms/join', { code });
  }
  room(id: string) {
    return this.req<RoomInfo>('GET', `/rooms/${encodeURIComponent(id)}`);
  }
  startRoomBattle(roomId: string, opponentId: string) {
    return this.req<{ matchId: string }>('POST', `/rooms/${encodeURIComponent(roomId)}/battles`, { opponentId });
  }
  report(targetId: string, reason: string, matchId?: string) {
    return this.req<{ ok: boolean }>('POST', '/reports', { targetId, reason, ...(matchId ? { matchId } : {}) });
  }
}

/** Server xato kodlari uchun o‘zbekcha UI matni. */
export const ERROR_TEXT: Record<string, string> = {
  kids_public_locked: 'Ommaviy arena ota-ona ruxsati bilan ochiladi.',
  arena_closed: 'Ommaviy arena vaqtincha yopiq. Bot Arena yoki Tanishlar Arenasida oʻynang.',
  kids_room_locked: 'Bu xonaga kira olmaysiz: bolalar faqat bolalar yoki oʻz ota-onasi bor xonaga kiradi.',
  kids_room_adults_locked: 'Bu xonada bolalar bor — kattalar kira olmaydi.',
  text_not_allowed: 'Matn moderatsiyadan oʻtmadi.',
  bad_nickname: 'Taxallus filtrdan oʻtmadi.',
  daily_limit_reached: 'Bugungi oʻyin vaqti tugadi (ota-ona chegarasi).',
  account_restricted: 'Hisob vaqtincha cheklangan.',
  already_in_battle: 'Siz allaqachon jangdasiz.',
  already_queued: 'Siz allaqachon navbatdasiz.',
  bot_level_not_allowed: 'Bu bot darajasi siz uchun ochiq emas.',
  parent_approval_pending: 'Ota-onangiz hali tasdiqlamagan.',
  kids_registration_closed: 'Bolalar uchun onlayn roʻyxatdan oʻtish hozircha yopiq. Darslar va Bot Arena hisobsiz ishlaydi; hisobni ota-onangiz yoki oʻqituvchingiz ochishi mumkin.',
  network: 'Server bilan aloqa yoʻq.',
};
