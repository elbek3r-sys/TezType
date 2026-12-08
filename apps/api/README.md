# @teztype/api — server-authoritative backend

TezType uchun REST + WebSocket server: real vaqtli janglar (`Tanishlar Arenasi`, `Sinf rejimi`, `Ommaviy Arena`, `Bot Arena`),
PostgreSQL (hujjat 8.2), Redis (navbat, jang sessiyalari, ping/ulanish, rate-limit), anti-cheat (8.5), ota-ona nazorati.

Jang qoidalarining birortasi bu yerda qayta yozilmagan: hammasi mavjud paketlar orqali.

| Paket | Serverda nima uchun ishlatiladi |
|---|---|
| `@teztype/core` | Har bir tugma/rejim almashtirish `step()` dan o‘tadi; taymerlar (1 s sovish, 3 s soya va yarim so‘z, 15 s uzilish, jang vaqti) `TICK` bilan; `replay()` — saqlangan jangni qayta o‘ynash |
| `@teztype/matchmaking` | Redis navbati ustida `enqueue`/`tickQueue` (MB = μ − RD, E ∈ [0.15, 0.85], ±50 MB +25/10 s, 35 s bot taklifi, yosh/maktab hovuzlari, yangi o‘yinchi himoyasi); jangdan keyin `applyRatedMatch` / `applyBotMatch` |
| `@teztype/dictionary` | Jon so‘zlari tekshiruvi (`validateLifeWords`), taklif (`generateBalancedDeck`), taxallus moderatori, darslar va `dictionary` jadvali seed |
| `@teztype/bot-ai` | Bot Arena boti serverda yuradi (`BotPlayer.tick` → oddiy `KEY` kirishlari), snapshot bilan tiklanadi |
| `@teztype/protocol` (yangi) | WS xabarlari: zod sxemalar + TypeScript turlari + kichik mijoz. `apps/web` shuni import qiladi |

## Tez boshlash

```bash
# Monorepo ildizida
docker compose up --build          # PostgreSQL 16 + Redis 7 + API (migratsiya va seed avtomatik)
curl localhost:3000/health
npm install && npm run demo -w @teztype/api   # test mijozi: ro‘yxatdan o‘tish → Bot Arena jangi
```

Docker siz:

```bash
npm install
npm run build                       # paketlar → protocol → api
cp apps/api/.env.example apps/api/.env   # DATABASE_URL, REDIS_URL, JWT_SECRET
npm run migrate -w @teztype/api -- --seed
npm run dev -w @teztype/api         # tsx watch
```

Testlar (haqiqiy PostgreSQL va Redis kerak):

```bash
docker compose -f docker-compose.test.yml up -d
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:55432/postgres \
TEST_REDIS_URL=redis://localhost:56379 npm run test:api
```

Har ishga tushirishda yangi `teztype_test_*` bazasi yaratiladi va oxirida o‘chiriladi; Redis kalitlari `tt:test:<rand>:` prefiksi bilan.

## Papka tuzilmasi

```
apps/api/
├── migrations/001_init.sql     8.2-bo‘lim jadvallari + parent_links, consent_requests, assignments, anticheat_flags
├── src/
│   ├── main.ts / app.ts        Fastify, WS, xizmatlarni yig‘ish (buildApp testlarda ham)
│   ├── config.ts, clock.ts     env → config; Clock (testlarda ManualClock: 15 s / 35 s kutilmaydi)
│   ├── db/                     pg pool, SQL migratsiya runner, seed (botlar, darslar 1–9, yutuqlar, lug‘at)
│   ├── redis/                  keys.ts (kalitlar sxemasi), bus.ts (pub/sub), rateLimit.ts
│   ├── auth/                   scrypt parol, JWT (HS256)
│   ├── domain/                 repo (SQL), taxallus generatori/filtri, xona kodi
│   ├── battle/
│   │   ├── host.ts             BattleHost: bitta jang, core step, ping, bot, snapshot
│   │   ├── manager.ts          yaratish, owner instansga yo‘naltirish, server sikli, snapshotdan tiklash
│   │   ├── timing.ts           mijoz soati → server soati (≤300 ms orqaga)
│   │   └── results.ts          BATTLE_END → DB, reyting, key_stats, anti-cheat, kelishilgan janglar
│   ├── matchmaking/service.ts  Redis navbati, lider instans, bot jangi
│   ├── anticheat/analyzer.ts   tugmalar oralig‘i tahlili (sof funksiyalar)
│   ├── ws/gateway.ts           /ws: HELLO, heartbeat, yo‘naltirish
│   └── http/*.routes.ts        REST
├── scripts/demo-client.ts      test mijozi
└── test/                       integratsiya testlari (vitest)
```

## Arxitektura

```
 apps/web ──REST (JWT)──────────────▶ Fastify routes ──▶ PostgreSQL
    │                                       │
    └──WS /ws: HELLO, KEYS(50–100 ms)──▶ Gateway ──route(matchId)──▶ BattleHost (owner instans)
         ◀── BATTLE_EVENTS, KEYS_ACK ◀── Redis pub/sub u:{userId} ◀──  @teztype/core step()
                                                                       @teztype/bot-ai tick()
                                         MatchmakingService (lider) ── Redis mm:queue ── @teztype/matchmaking
```

- **Server-authoritative.** Mijoz faqat niyat yuboradi: `KEYS`, `MODE_SWITCH`, `SELECT_TARGET`. Holat faqat serverda; mijozga
  hodisalar (`KEY_CHECK`, `SHADOW_UPDATE`, `WORD_DONE/RESET`, `MODE_SWITCH`, `LAYER_CHANGE`, `WORD_LOST`, `CONNECTION_CHANGE`, `BATTLE_END`) ikkala o‘yinchiga yuboriladi.
- **Vaqt.** Jang soati = server devor soati − sanoq tugagan payt. Paketning oxirgi tugmasi server qabul qilgan vaqtga teng olinadi,
  qolganlari mijoz ko‘rsatgan oraliqlar bilan, lekin **300 ms dan ortiq orqaga emas** va avvalgi kirishdan oldin emas (`timing.ts`).
  Shuning uchun mijoz soatini aldab taymerlarni chetlab bo‘lmaydi, ritm tahlili esa paket ichidagi haqiqiy oraliqlarni ko‘radi.
- **Bir nechta instans.** Jangni yaratgan instans «owner» (`battle:{id}:owner`, 15 s TTL). Boshqa instansdagi socketdan kelgan kirish
  `m:{id}:in` kanali orqali owner ga boradi; server xabarlari `u:{userId}` kanali orqali socket turgan instansga. Har 1 s holat
  `battle:{id}` ga snapshot qilinadi; owner o‘chsa, keyingi kirish/qayta ulanishda boshqa instans snapshotdan jangni davom ettiradi (testda tekshirilgan).
- **Sanoq va ping.** `MATCH_FOUND` dan keyin 3 s sanoq (`COUNTDOWN_MS`), shu vaqtda 3 ta PING; median RTT `PING_RESULT` da, 250 ms dan yuqori bo‘lsa `warning: true`. `match_players.ping_ms` ga yoziladi.
- **Uzilish.** Socket yopilsa (yoki 15 s heartbeat javobsiz) → core `DISCONNECT`; 15 s ichida HELLO bilan qayta ulansa → `RECONNECT` + `BATTLE_SNAPSHOT`; aks holda core texnik mag‘lubiyat beradi (`tech_loss`).

## PostgreSQL (hujjat 8.2)

Barcha jadvallar: `users`, `characters`, `life_words`, `dictionary`, `lessons`, `lesson_progress`, `matches`, `match_players`,
`typing_events`, `ratings`, `rooms`, `room_members`, `friendships`, `reports`, `key_stats`, `bot_profiles`, `achievements`, `user_achievements`.
Qo‘shimcha: `parent_links`, `consent_requests` (ota-ona tasdig‘i), `assignments` (sinf vazifalari), `anticheat_flags`.
Ustunlar va o‘zbekcha mosligi `migrations/001_init.sql` izohlarida. `matches.params` + `matches.inputs` — jangni `replay()` bilan aynan qayta o‘ynash uchun.
`ratings.record` — `@teztype/matchmaking` `SkillRecord` (Glicko-2, MB, sifat holati); mavsum = kalendar oyi (`2026-12`).

## Redis sxemasi (`src/redis/keys.ts`)

| Kalit | Turi | Mazmuni |
|---|---|---|
| `tt:mm:queue` | HASH | playerId → `QueueEntry` (hovuz `poolKey` da: `public\|kids`, `public\|teen`, `public\|pro`, `school:…`) |
| `tt:mm:leader` | STRING, 3 s | navbatni aylantiruvchi yagona instans |
| `tt:battle:{id}` | STRING, 2 soat | jang snapshoti (core state, inputs, bot holati, ping, anti-cheat jurnali) |
| `tt:battle:{id}:owner` | STRING, 15 s | owner instans |
| `tt:user:{id}:battle` | STRING | faol jang (qayta ulanish) |
| `tt:presence:{id}` | STRING, 30 s | onlayn (heartbeat yangilaydi) |
| `tt:play:{id}:{kun}` | INT | kunlik o‘yin soniyalari (ota-ona limiti) |
| `tt:rl:{bucket}:{id}:{oyna}` | INT | rate-limit |
| kanal `tt:u:{userId}` | pub/sub | server → foydalanuvchi |
| kanal `tt:m:{matchId}:in` | pub/sub | kirish → owner |

## REST endpointlar

Barchasi JSON; himoyalanganlari `Authorization: Bearer <token>`. Xato formati: `{ "error": "kod", "message": "o‘zbekcha matn" }`.

| Metod va yo‘l | Kim | Vazifasi |
|---|---|---|
| `POST /auth/register` | hamma | `{nickname?, email?, password, ageGroup, role?, parentEmail?}`. Kids: taxallus avtomatik, `parentEmail` majburiy, hisob `pending_parent` |
| `POST /auth/login` | hamma | `{login (taxallus/email), password}` → `{token}`; tasdiqlanmagan bola → 403 `parent_approval_pending` |
| `GET /me`, `PATCH /me/character` | user | profil, personaj, reyting (MB, liga) |
| `GET/PUT /me/life-words`, `GET /me/life-words/suggest` | user | jon so‘zlari (422 + `issues` — dictionary xabarlari), taklif |
| `GET /me/stats` | user | 30 kunlik WPM/aniqlik, tugma issiqlik xaritasi, eng yaxshi natija, g‘alaba/mag‘lubiyat, darslar |
| `GET /lessons`, `POST /me/lessons/:id/result` | user | darslar 1–9, natija → yulduz (≥250 WPM rad) |
| `GET /me/assignments` | user | sinf vazifalari |
| `GET /leaderboard?ageGroup=` | user | mavsumiy jadval (belgilangan hisoblarsiz) |
| `POST /rooms` | user / teacher | `{kind: friends\|class, name}` → 6 belgili kod + taklif havolasi (`/join/<token>`) |
| `POST /rooms/join` | user | `{code}` yoki `{invite}` |
| `GET /rooms/:id` | a’zo | a’zolar va onlayn holati (kod faqat egasiga) |
| `POST /rooms/:id/battles` | a’zo / ega | `{opponentId}` yoki `{playerIds:[a,b]}` → jang (`MATCH_FOUND` WS orqali) |
| `POST /rooms/:id/students` | teacher | o‘quvchi hisoblarini yaratish (o‘qituvchi tasdig‘i) |
| `POST /rooms/:id/assignments` | teacher | dars yoki musobaqa vazifasi |
| `POST /rooms/:id/tournament` | teacher | onlayn o‘quvchilarni juftlab sinf ichida janglar |
| `GET /rooms/:id/results` | teacher / ega | har o‘quvchi: janglar, g‘alabalar, o‘rtacha sof WPM va aniqlik, yulduzlar; sinf o‘rtachasi; vazifa bajarilishi |
| `DELETE /rooms/:id/members/:userId` | ega / o‘zi | a’zoni chiqarish |
| `POST /parent/consent` | parent | `{token}` — bola hisobini tasdiqlash va bog‘lash |
| `POST /parent/children` | parent | bola hisobini yaratish |
| `GET /parent/children`, `GET /parent/children/:id` | parent | bugungi o‘yin vaqti, so‘nggi janglar, 7 kunlik daqiqalar, statistika |
| `PATCH /parent/children/:id` | parent | `{publicArenaAllowed, dailyLimitMinutes}` |
| `GET /friends`, `POST /friends/:nickname` | user | do‘stlik so‘rovi (bolalar faqat xonadoshlari bilan) |
| `GET /emotes` | hamma | oldindan belgilangan emotsiyalar |
| `POST /reports` | user | `{targetId, matchId?, reason}` — faqat birga o‘ynagan/xonadosh |
| `GET /admin/reports`, `POST /admin/reports/:id` | admin | shikoyat ko‘rigi (`upheld`/`dismissed`) |
| `GET /admin/flags`, `POST /admin/flags/:id` | admin | anti-cheat belgilari ko‘rigi |
| `GET /health` | hamma | DB + Redis |

Admin hisobi ro‘yxatdan o‘tish orqali yaratilmaydi: `UPDATE users SET role = 'admin' WHERE nickname = '…';`

## WebSocket protokoli

To‘liq turlar: `packages/teztype-protocol/src/messages.ts`. `apps/web` qanday ulanishi: [`docs/web-integration.md`](docs/web-integration.md).

| Mijoz → server | |
|---|---|
| `HELLO {token}` | ulanishdan keyin 5 s ichida |
| `PONG {nonce}` | har PING ga (heartbeat va jang oldidan ping o‘lchash) |
| `QUEUE_JOIN {arena:'public'}` / `QUEUE_LEAVE` | Ommaviy Arena navbati |
| `BOT_BATTLE {level?}` | Bot Arena yoki bot taklifini qabul qilish |
| `KEYS {matchId, seq, keys:[{k,t}], untrusted?}` | 50–100 ms li tugma paketi (≤32 tugma), `t` — `performance.now()` |
| `MODE_SWITCH {matchId, mode?, t}` / `SELECT_TARGET {matchId, wordIndex, t}` | Tab / sichqoncha |
| `PASTE {matchId, length}` | mijoz ushlagan paste/drop (matn yuborilmaydi) |
| `EMOTE {matchId, emote}` | faqat ro‘yxatdagi emotsiya (erkin chat yo‘q) |

| Server → mijoz | |
|---|---|
| `WELCOME {user, serverTime, activeMatchId}` | `activeMatchId` bo‘lsa — avtomatik qayta ulanish |
| `QUEUE_STATUS`, `BOT_OFFER {level, reason}` | navbat; 35 s da yoki hovuzga kira olmasa bot taklifi |
| `MATCH_FOUND {matchId, arena, you, opponent, startsInMs}` | sanoq boshlandi |
| `PING_RESULT {rttMs, warning}` | jang oldidan |
| `BATTLE_START {view, battleNow}` / `BATTLE_SNAPSHOT` | to‘liq holat (raqibning ichki urinishi yashirilgan) |
| `BATTLE_EVENTS {events}` | core hodisalari (seq bilan) |
| `KEYS_ACK {seq, accepted, rejected}` / `INPUT_REJECTED {reason}` | `paste`, `multi_char`, `rate_limit`, `battle_not_started`, `not_in_battle`… |
| `BATTLE_RESULT {result, rating?, underReview?}` | natija saqlangandan keyin |
| `ERROR {code}` | `kids_public_locked`, `account_restricted`, `daily_limit_reached`, `bot_level_not_allowed`, `already_queued`, … |

## Anti-cheat (hujjat 8.5, `src/anticheat/analyzer.ts`)

Jonli (jang davomida):
- **Paste bloklanadi:** mijoz `PASTE` yuboradi → rad; bir paketda bir nechta belgili «tugma» (mijozni chetlab o‘tish) → rad, core ga yetmaydi.
- **Qat’iy tezlik chegarasi:** 1 s ichida 30 tadan ortiq tugma rad etiladi (`rate_limit`).
- WS ulanishiga sekundiga 40 xabar.

Jangdan keyin (har bir odam o‘yinchi uchun):

| Belgi | Mezon |
|---|---|
| `wpm_250` | eng yaxshi 10 s oynada yalpi WPM ≥ 250 |
| `uniform_rhythm` | so‘z pauzalarisiz tugmalar oralig‘i variatsiya koeffitsienti < 0.12 (≥ 40 tugma) |
| `burst_injection` | oraliqlarning ≥ 25% i < 12 ms |
| `multi_char_input` | ko‘p belgili «tugma» urinishi |
| `synthetic_input` | `isTrusted === false` hodisalar |
| `paste_attempts` | ≥ 3 paste urinishi (bittasi tasodif bo‘lishi mumkin) |
| `rate_limit` | ≥ 5 marta qat’iy chegaraga urilish |

Shubhali bo‘lsa: `anticheat_flags` (sabab, ball, xususiyatlar) + `users.flagged = true` → `@teztype/matchmaking` uni odamlar
hovuzidan chiqaradi (darhol `BOT_OFFER reason: flagged`), reyting jadvalida ko‘rinmaydi, shu jangdagi MB o‘sishi ≤ +8, mijozga
`underReview: true`. Moderator `POST /admin/flags/:id`: `dismissed` — tiklanadi, `upheld` — 30 kun cheklov.

**Sifatsiz/kelishilgan janglar:** `applyRatedMatch` hisoboti `matches.quality` ga yoziladi (5:0 → RD +40, 5 jang tez moslashish,
past sifatli g‘alabada MB ≤ +8 — paket qoidalari). Bir xil juftlik 7 kunda 2+ marta sifatsiz jang o‘ynasa, ikkalasi `collusion_suspected` bilan tekshiruvga tushadi.

## Bolalar xavfsizligi

- 6–12 yosh: o‘zi ro‘yxatdan o‘tsa `pending_parent` (kirish yopiq) → ota-ona `POST /parent/consent`. Yoki ota-ona/o‘qituvchi hisob yaratadi.
- Taxallus avtomatik («TezBurgut42»), shaxsiy email so‘ralmaydi; kattalar taxallusi qora ro‘yxat moderatori bilan tekshiriladi.
- Ommaviy Arena ota-ona ruxsatisiz yopiq (`kids_public_locked`), ruxsat bilan faqat `public|kids` hovuzi; botlar 1–3 daraja.
- Erkin chat yo‘q — faqat `EMOTES` ro‘yxati (protokol sxemasi boshqasini rad etadi). Shikoyat faqat sabab bilan.
- Kunlik o‘yin limiti (ota-ona), jon so‘zlari faqat tayyor bolalar ro‘yxatidan.
- Takroriy buzuvchilar: 7 kunda 3+ turli shikoyatchi → 24 soat cheklov; 30 kunda 3+ tasdiqlangan → 7 kun. Cheklangan hisob: ommaviy arena, emotsiya yopiq.

## Testlar (31 ta integratsiya testi, haqiqiy PostgreSQL 16 + Redis)

| Fayl | Nimani tekshiradi |
|---|---|
| `battle.realtime.test.ts` | Xona kodi → WS jang: sanoqdagi tugma rad, ping, xato → KEY_CHECK ok=false, odamsimon yozish bilan 15 qatlam/5 so‘z, B tomonda SHADOW_UPDATE/LAYER_CHANGE/WORD_LOST, BATTLE_RESULT ikkalasiga, DB (matches, match_players, typing_events, key_stats), `replay()` bir xil natija, anti-cheat belgisi yo‘q |
| `disconnect.test.ts` | 14 s da qayta ulanish → BATTLE_SNAPSHOT va davom; 15 000 ms da hali faol, 15 001 da `tech_loss`; owner instans «o‘chganda» snapshotdan tiklash |
| `anticheat.test.ts` | analyzer birlik testlari; paste/multi-char rad; 300 WPM metronom skript → `flagged`, `underReview`, `BOT_OFFER flagged`; moderator tiklashi; 30 tugma/s chegarasi |
| `matchmaking.test.ts` | Redis navbati: pro+pro juftlanadi, teen o‘z hovuzida; texnik g‘alabada MB ≤ +8; 35 s bot taklifi → bot jangi; bola: tasdiq oqimi, `kids_public_locked`, bot ≤ 3, ota-ona ruxsati → `public\|kids`, kunlik limit, bolalar so‘zlari; server botiga qarshi to‘liq bolalar jangi (2 qatlam, vaqtsiz) |
| `v1-audit.test.ts` | v1.0 audit: X-Forwarded-For soxtalash, `TRUST_PROXY`/production himoyasi, `/metrics` token, bolalar xona siyosati, xona nomi moderatsiyasi, ruxsat qaytarilganda navbatdan chiqarish + juftlikdagi qayta tekshiruv, paste-burst + jonli belgi + jabrlanuvchi himoyasi, reaper orqali tiklash → `double_disconnect`, startda yetim jangni bekor qilish, `typing_events` saqlash muddati |
| `rest.test.ts` | xona kodi alifbosi; sinf: o‘quvchi hisoblari, vazifa, dars yulduzlari, musobaqa (aralash yosh → bolalar parametrlari), natijalar; jon so‘zlari 422; shikoyat → avtomatik cheklov; auth rate-limit 429 |

## Qabul qilingan qarorlar (o‘zgartirish mumkin)

1. **Fastify + `@fastify/websocket`** (NestJS emas): qatlamlar kam, modullar sof funksiyalar ustida; hujjat 8.1 ikkalasiga ruxsat beradi.
2. **Toza SQL migratsiyalar** (ORM yo‘q), `schema_migrations` jadvali va advisory lock bilan.
3. **300 ms** — mijoz tugmasi server vaqtidan qancha orqaga surilishi mumkin; **30 tugma/s** — qat’iy chegara; anti-cheat chegaralari `DEFAULT_ANTICHEAT` da.
4. **Aralash yoshdagi** do‘stlar/sinf jangida bolalar parametrlari (2 qatlam, vaqt cheklovi yo‘q, xato jazosi yo‘q). So‘zlar saqlashda o‘z yosh guruhi bo‘yicha tekshirilgan.
5. **Reyting faqat Ommaviy Arenada.** Do‘stlar/sinf janglari reytingsiz (hujjat: «yo‘q yoki sinf ichidagi reyting» — hozircha yo‘q). Bot jangi `applyBotMatch` (himoya hisoblagichi uchun).
6. **Mavsum** = kalendar oyi. **Sinf musobaqasi:** onlayn o‘quvchilar tasodifiy juftlanadi, toq qolgani «bye».
7. **Bitta foydalanuvchi — bitta faol socket** (yangi oyna eskisini yopadi, jang uzilmaydi).
8. **Ota-ona tasdig‘i tokeni** dev rejimda javobda qaytadi (`DEV_EXPOSE_CONSENT_TOKEN`), production da email yuborilishi kerak — pochta xizmati hali ulanmagan.
9. **Tanga:** g‘alaba +10, aks holda +3 (faqat kosmetika). «Birinchi g‘alaba» yutug‘i beriladi; qolgan yutuqlar sharti jadvalda, hisoblash keyingi bosqichda.
10. `@teztype/api` zod 4 va vitest 5 ishlatadi (production bog‘liqliklarida `npm audit` 0). Paketlar o‘zgartirilmagan (ularning vitest 2 dev-bog‘liqligidagi ogohlantirishlar faqat dev uchun).

## Hali qilinmagan

- Email yuborish (ota-ona tasdig‘i), parolni tiklash, refresh token.
- Grafana dashboard JSON (metrikalar tayyor, `docs/release/` dagi ro‘yxatga qarang).
- Mavsum oxiridagi `seasonSoftReset` cron, turnirlar (4-bosqich).
- `docker compose` bu muhitda ishga tushirib ko‘rilmadi (Docker daemon yo‘q). Tekshirilgani: toza `npm ci → build → prune --omit=dev` dan keyin API PostgreSQL 16 + Redis 7 da migratsiya bilan ko‘tariladi va demo mijoz to‘liq bot jangini o‘ynaydi.

## v1.0: kuzatuv, tiklash, muhit o‘zgaruvchilari

**Metrikalar** — `GET /metrics` (Prometheus; `Authorization: Bearer $METRICS_TOKEN`; token bo‘lmasa faqat dev rejimda ochiq).
Asosiylari: `teztype_battle_duration_seconds{arena}`, `teztype_ws_rtt_ms`, `teztype_battle_disconnects_total` / `teztype_battles_ended_total{reason}` (15 s uzilish ulushi),
`teztype_mm_wait_seconds{pool,outcome}`, `teztype_mm_bot_offers_total{reason}`, `teztype_rating_mb_delta`, `teztype_rating_events_total{kind}`,
`teztype_anticheat_flags_total{reason}`, `teztype_anticheat_live_total`, `teztype_kids_gate_total{code}`, `teztype_input_rejected_total{reason}`, HTTP so‘rovlar.

**Strukturali loglar** (pino JSON, `evt` maydoni): `battle.start|end|disconnect|reconnect|adopted|recovery`, `mm.match|bot_offer|bot_only|gate_rejected`,
`rating.update`, `anticheat.flag|live`, `kids.public_denied|room_join_denied|consent_revoked_dequeued`, `ws.hello_rejected`, `maintenance`, `startup|shutdown`. `authorization`, `password`, `token` maydonlari yashiriladi.

**Health:** `/health/live` (jarayon tirik), `/health` (DB+Redis; drain paytida 503 — load balancer yangi ulanish bermaydi).

**Tiklash:** har bir instans `inst:{id}` kalitini 5 s da yangilaydi; reaper egasiz janglarni (`battles:active`) snapshotdan oladi, snapshot yo‘q bo‘lsa
`cancelMatch('snapshot_lost')`. Startda DB da `active` bo‘lib qolgan va Redis da egasi yo‘q janglar ham tekshiriladi. SIGTERM → drain → `DRAIN_DELAY_MS` → snapshot → yopilish.
Soatlik texnik xizmat (`maint:lock`): `typing_events` N kundan eskilarini o‘chirish (ochiq shikoyat/belgi bor janglar saqlanadi), 2 soatdan eski osilgan janglarni bekor qilish.
Qo‘lda: `npm run maintenance:prod -w @teztype/api`.

| O‘zgaruvchi | Standart | Izoh |
|---|---|---|
| `TRUST_PROXY` | o‘chiq | hop soni (`1`) yoki CIDR. `true` **ishlatmang** — `X-Forwarded-For` soxtalanib IP limitlari aylanib o‘tiladi |
| `METRICS_TOKEN` | — | production da majburiy (bo‘lmasa `/metrics` 401) |
| `DEFAULT_METRICS` | prod da `1` | Node jarayon metrikalari |
| `SHUTDOWN_TIMEOUT_MS` / `DRAIN_DELAY_MS` | 10000 / 2000 | majburiy chiqish taymeri / LB ga ulgurish vaqti |
| `TYPING_EVENTS_RETENTION_DAYS` | 30 | tugma loglari saqlanish muddati |
| `DEV_EXPOSE_CONSENT_TOKEN` | dev da `1` | production da `1` bo‘lsa server ishga tushmaydi |

Migratsiya `002_v1_indexes.sql`: navbat/reyting/shikoyat/anti-cheat so‘rovlari uchun indekslar + `matches.live_flags`.
