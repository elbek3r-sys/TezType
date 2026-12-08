/**
 * Redis kalitlari sxemasi (bitta joyda). Barcha kalitlar `REDIS_PREFIX` bilan boshlanadi (standart `tt:`).
 *
 * | Kalit | Turi | TTL | Mazmuni |
 * |---|---|---|---|
 * | `mm:queue` | HASH playerId → QueueEntry JSON | — | `@teztype/matchmaking` navbati (barcha hovuzlar; hovuz `poolKey` da) |
 * | `mm:leader` | STRING instanceId | 3 s | navbatni aylantiruvchi yagona instans (lider) |
 * | `battle:{id}` | STRING JSON | 2 soat | jang snapshoti: params, core state, inputs, bot holati, ping |
 * | `battle:{id}:owner` | STRING instanceId | 15 s (yangilanadi) | jangni yurgizayotgan instans |
 * | `user:{id}:battle` | STRING matchId | 2 soat | foydalanuvchining faol jangi (qayta ulanish uchun) |
 * | `presence:{id}` | STRING instanceId | 30 s (yangilanadi) | onlayn va qaysi instansda |
 * | `play:{id}:{YYYY-MM-DD}` | INTEGER sekund | 2 kun | kunlik o‘yin vaqti (ota-ona limiti) |
 * | `rl:{bucket}:{id}:{window}` | INTEGER | oyna | rate-limit hisoblagichi |
 * | `ac:strikes:{userId}` | INTEGER | 24 soat | paste/sintetik kiritish urinishlari |
 * | `battles:active` | SET matchId | — | barcha instanslardagi faol janglar (reaper/tiklash uchun) |
 * | `instance:{id}` | STRING | 15 s (yangilanadi) | instans tirikligi (snapshotdan olishda kim onlayn ekanini aniqlash) |
 * | `maint:lock` | STRING | 10 daqiqa | fon tozalash qulfi |
 * | `cfg:{flag}` | STRING `1`/`0` | — | feature flag (FX-11, `flags.ts`), env standartini almashtiradi |
 *
 * Pub/Sub kanallari:
 * | `u:{userId}` | serverdan foydalanuvchiga xabar (ServerMessage JSON) — qaysi instansda socket bo‘lsa o‘sha yetkazadi |
 * | `m:{matchId}:in` | boshqa instansdagi socketdan jang egasiga kirish (KEYS, MODE_SWITCH, …) |
 */
export class RedisKeys {
  constructor(readonly prefix: string) {}
  mmQueue = () => `${this.prefix}mm:queue`;
  mmLeader = () => `${this.prefix}mm:leader`;
  /** Feature flag (FX-11): `'1'` / `'0'`, yo‘q bo‘lsa env standarti. */
  cfg = (name: string) => `${this.prefix}cfg:${name}`;
  battle = (id: string) => `${this.prefix}battle:${id}`;
  battleOwner = (id: string) => `${this.prefix}battle:${id}:owner`;
  userBattle = (userId: string) => `${this.prefix}user:${userId}:battle`;
  presence = (userId: string) => `${this.prefix}presence:${userId}`;
  play = (userId: string, day: string) => `${this.prefix}play:${userId}:${day}`;
  rateLimit = (bucket: string, id: string, window: number) => `${this.prefix}rl:${bucket}:${id}:${window}`;
  strikes = (userId: string) => `${this.prefix}ac:strikes:${userId}`;
  activeBattles = () => `${this.prefix}battles:active`;
  instance = (id: string) => `${this.prefix}instance:${id}`;
  chUser = (userId: string) => `${this.prefix}u:${userId}`;
  chMatchIn = (matchId: string) => `${this.prefix}m:${matchId}:in`;
}
