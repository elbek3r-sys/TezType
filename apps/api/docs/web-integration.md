# apps/web ni API ga ulash

> `apps/web` (v0.6) kodi bu ishda ko‘rilmagan. Quyidagi yo‘riqnoma faqat serverning shartnomasini (`@teztype/protocol`)
> tavsiflaydi; veb-ilovadagi aniq fayl va store nomlari ilovaning o‘ziga qarab moslanadi.

## 1. Bog‘liqlik

Monorepo ildizidagi `package.json` `workspaces` ro‘yxatiga `apps/web` qo‘shiladi, so‘ng:

```jsonc
// apps/web/package.json
"dependencies": { "@teztype/protocol": "*", "@teztype/core": "*" }
```

`.env`: `VITE_API_URL=http://localhost:3000` (WS manzili undan: `ws://localhost:3000/ws`). Lokal ishlab chiqishda API
`CORS_ORIGIN=http://localhost:5173` bilan ishga tushadi (docker-compose da standart).

## 2. Oqim

```
POST /auth/register | /auth/login  → token (localStorage)
new TezTypeClient({ url, token }).connect()  → WELCOME (activeMatchId bo‘lsa — server o‘zi BATTLE_SNAPSHOT yuboradi)
Bot Arena:      send BOT_BATTLE {level}
Ommaviy Arena:  send QUEUE_JOIN → QUEUE_STATUS … → MATCH_FOUND (yoki BOT_OFFER → foydalanuvchi rozi bo‘lsa BOT_BATTLE)
Tanishlar/Sinf: REST POST /rooms, /rooms/join, /rooms/:id/battles → ikkala tomonga WS MATCH_FOUND
MATCH_FOUND → sanoq (startsInMs) → PING_RESULT (warning bo‘lsa «Internet sekin» ogohlantirishi) → BATTLE_START
Jang: keydown → client.key(); Tab → client.switchMode(); sichqoncha → client.selectTarget()
      BATTLE_EVENTS → UI holatini yangilash;  BATTLE_RESULT → natija ekrani
```

## 3. Jang holati: server — yagona haqiqat

MVP da Bot Arena `@teztype/core` ni mijozda yurgizgan. Server rejimida mijoz `step()` ni o‘zi chaqirmaydi —
holat server hodisalaridan quriladi:

- `BATTLE_START.view` / `BATTLE_SNAPSHOT.view` — to‘liq `BattleState` (raqibning `attempt`/`parked` maydonlari `null`).
  Mavjud komponentlar (so‘zlar, qatlamlar, soya, taymer) shu obyektni o‘qishi mumkin.
- `BATTLE_EVENTS.events` — core `TypingEvent` lari, MVP dagi bilan aynan bir xil turlar. UI allaqachon shu hodisalarga
  (`KEY_CHECK` → harf yashil/qizil, `SHADOW_UPDATE` → soya, `LAYER_CHANGE`/`WORD_LOST` → animatsiya) reaksiya qilsa,
  manba almashadi xolos.
- Holatni hodisalar bilan yangilashning eng sodda yo‘li: `view` ni saqlang va har `BATTLE_EVENTS` dan keyin kerakli
  maydonlarni yangilang (masalan, `LAYER_CHANGE` → `players[i].words[wordIndex].layers = e.layers`). Har `seq` bir marta
  qo‘llansin (qayta ulanganda `BATTLE_SNAPSHOT` hammasini almashtiradi).
- **Kechikishni yashirish (ixtiyoriy):** o‘z tugmalaringizni darhol «kutilmoqda» rangida ko‘rsating va `KEY_CHECK`
  kelganda tasdiqlang. Raqib tomoni faqat serverdan.
- Vaqt: `battleNow` + `performance.now()` farqi bilan mahalliy jang soati; `endsAtMs`, soya `fadeAtMs`, `CONNECTION_CHANGE.deadlineMs` — shu soatda.

```ts
import { TezTypeClient, type ServerMessage } from '@teztype/protocol';

const client = new TezTypeClient({ url: `${import.meta.env.VITE_API_URL.replace(/^http/, 'ws')}/ws`, token });
client.on((m: ServerMessage) => {
  switch (m.type) {
    case 'BATTLE_START': case 'BATTLE_SNAPSHOT': battleStore.reset(m.view, m.you, m.battleNow); break;
    case 'BATTLE_EVENTS': battleStore.apply(m.events); break;
    case 'BATTLE_RESULT': battleStore.finish(m.result, m.rating, m.underReview); break;
    case 'ERROR': toast(m.message); break; // o‘zbekcha xabar serverdan
  }
});
await client.connect();
```

## 4. Klaviatura va anti-cheat talablari

- Har bir `keydown` uchun **bitta belgi** yuboring (`e.key.length === 1` yoki apostrof variantlari). Normalizatsiya serverda.
- `t` = **`e.timeStamp`** (`KeyboardEvent.timeStamp`, `performance.now()` bilan bir xil sanoq boshi). `performance.now()` ni handler ichida chaqirmang: u voqea navbatdagi kechikishni ham o‘lchaydi va ritm tahlilini (CV) buzadi. Mijoz soati faqat paket ichidagi oraliqlar uchun ishlatiladi.
- **v1.0:** bitta paketda ≥4 tugma ≤3 ms oraliqda kelsa (paste/makros izi), server **butun paketni** rad etadi: `KEYS_ACK accepted:0` + `INPUT_REJECTED reason:'paste'`. Odatiy yozishda bunday bo‘lmaydi; ekranni server holatidan qayta chizing.
- Jang paytida jonli shubha (multi_char, synthetic, ≥3 paste, ≥5 rate_limit, 10 s da ≥250 WPM) aniqlansa, jang davom etadi, lekin natija reytingga ta’sir qilmaydi va raqib MB yo‘qotmaydi (`protected`).
- `e.isTrusted === false` hodisalarni sanab, keyingi `KEYS` paketida `untrusted` sifatida yuboring (yozish maydoniga qo‘shmang).
- `paste` va `drop` hodisalarini `preventDefault()` qiling va `client.send({ type: 'PASTE', matchId, length })` yuboring.
- `TezTypeClient` tugmalarni standart 60 ms li paketlarga yig‘adi (50–100 ms oralig‘ida qoldiring).
- Tab — `e.preventDefault()` + `client.switchMode(matchId)`; server 1 s sovishni o‘zi qo‘llaydi (`INPUT_IGNORED cooldown`).

## 5. Uzilish

WebSocket yopilsa, darhol (masalan, 1 s, 2 s, 4 s oraliq bilan) `client.connect()` ni qayta chaqiring. Server 15 s kutadi;
raqib ekranida `CONNECTION_CHANGE {connected:false, deadlineMs}` keladi — «Raqib uzildi, 15 s» taymerini shundan ko‘rsating.

## 6. Ota-ona, sinf va xavfsizlik ekranlari

REST jadvali `apps/api/README.md` da. Bolalar uchun: `ERROR kids_public_locked` kelganda Ommaviy Arena tugmasini yopiq ko‘rsating
va Bot Arena / Tanishlar Arenasini taklif qiling. Emotsiyalar ro‘yxati `GET /emotes` (erkin matn maydoni bo‘lmasin).

**v1.0 yangi xato kodlari (UI matnini tayyorlang):**

| Kod | Qayerda | Ma’nosi / UI |
|---|---|---|
| `kids_public_locked` | `QUEUE_JOIN` (WS), navbatdan chiqarishda | Ota-ona ruxsati yo‘q yoki qaytarib olindi. Navbatda turgan bo‘lsa, `QUEUE_STATUS left` + `ERROR` keladi — Ommaviy Arena ekranidan chiqaring. |
| `kids_room_locked` | `POST /rooms/join` (403) | Bola begona kattaning «Tanishlar» xonasiga kira olmaydi (faqat bola egasi yoki o‘z ota-onasi bor xona). Sinf xonalari ochiq. |
| `kids_room_adults_locked` | `POST /rooms/join` (403) | Katta foydalanuvchi bolalar bor xonaga kira olmaydi (faqat shu bolaning ota-onasi). |
| `text_not_allowed` | xona nomi, vazifa/musobaqa sarlavhasi (422) | Matn moderatsiyadan o‘tmadi (so‘kinish, telefon raqami, havola/@handle). |
| `bad_nickname` | ro‘yxatdan o‘tish (422) | Taxallus filtrdan o‘tmadi (camelCase/`_`/`.` bo‘laklari ham tekshiriladi). |

**`MATCH_CANCELLED` sabablari:** `snapshot_lost` (server qayta ishga tushdi va jang holatini tiklab bo‘lmadi — reyting o‘zgarmaydi, «Jang bekor qilindi, reytingingiz saqlandi» deb ko‘rsating), `stale` (2 soatdan ortiq osilib qolgan jang tozalandi).

**Server qayta ishga tushganda:** faol janglar boshqa instans tomonidan snapshotdan (≤1 s eski) davom ettiriladi; mijoz qayta ulanib `BATTLE_SNAPSHOT` oladi. Shu payt ulanmagan o‘yinchiga 15 s taymer boshlanadi.
