# @teztype/core

TezType jang arenasi qoidalarining yadrosi: **sof TypeScript, deterministik holat mashinasi**.
UI, server, tarmoq, taymer, `Date.now()` va `Math.random()` yo‘q — vaqt faqat kirish (`nowMs`) orqali keladi.
Shu sababli bir xil kod Bot Arena (mijozda), keyinroq esa server-authoritative real vaqt rejimida ishlaydi.

```
createBattle(params)  → { state, events: [SESSION_START] }
step(state, input)    → { state, events }
replay(params, inputs) → { state, events }   // to‘liq qayta o‘ynash
```

## O‘rnatish va ishga tushirish

```bash
npm install
npm test          # vitest (73 ta test)
npm run typecheck
npm run build     # dist/ (ESM + .d.ts)
```

Node 18+ kerak (`structuredClone`).

## Tez misol

```ts
import { createBattle, step, sampleDictionary, getCurrentTarget } from '@teztype/core';

let { state, events } = createBattle({
  matchId: 'm_102',
  arena: 'bot',                // 'bot' (3 daq.) | 'public' (4 daq.) | 'friends'
  ageMode: 'standard',         // 'standard' | 'kids'
  players: [
    { id: 'u_7',   words: ['kitob', 'maktab', 'daftar', 'quyosh', 'oʻqituvchi'] },
    { id: 'bot_3', words: ['bahor', 'yulduz', 'osmon', 'kapalak', 'olmaxon'] },
  ],
  nowMs: 0,
  dictionary: sampleDictionary, // ixtiyoriy: berilmasa lug‘at tekshiruvi o‘tkazilmaydi
});

const r = step(state, { type: 'KEY', playerId: 'u_7', key: 'b', nowMs: 120 });
state = r.state;
// r.events: FIRST_KEY, KEY_CHECK, SHADOW_UPDATE

getCurrentTarget(state, 'u_7'); // { mode: 'attack', ownerId: 'bot_3', wordIndex: 0, display: 'bahor', pos: 1 }
```

### Kirishlar (`BattleInput`)

| Kirish | Ma’nosi |
|---|---|
| `KEY { playerId, key, nowMs }` | Bitta tugma (aynan 1 belgi; joylashtirilgan matn rad etiladi) |
| `SWITCH_MODE { playerId, mode?, nowMs }` | Tab yoki buyruq. `mode` berilmasa — boshqa rejimga |
| `SELECT_TARGET { playerId, wordIndex, nowMs }` | Joriy rejimda nishonni qo‘lda tanlash |
| `TICK { nowMs }` | Faqat vaqtni surish (taymerlar uchun) |
| `DISCONNECT / RECONNECT { playerId, nowMs }` | Ulanish holati |

### Typing Event zanjiri

`SESSION_START → FIRST_KEY → KEY_CHECK → SHADOW_UPDATE → WORD_DONE / WORD_RESET → MODE_SWITCH → LAYER_CHANGE / WORD_LOST → BATTLE_END`

Qo‘shimcha xizmat hodisalari: `TARGET_SELECT`, `CONNECTION_CHANGE`, `INPUT_IGNORED` (sabab bilan: `cooldown`, `error_penalty`, `no_target`, `invalid_key`, …).
Har bir hodisada `matchId`, `t` (ms) va `seq` (uzluksiz tartib raqami) bor — `typing_events` jadvaliga to‘g‘ridan-to‘g‘ri yoziladi.

## Fayllar

| Fayl | Vazifasi |
|---|---|
| `src/config.ts` | Barcha parametrlar (`DEFAULT_CONFIG`, `createConfig`, `resolveRules`) |
| `src/normalize.ts` | Apostrof normalizatsiyasi, NFC, ekran ko‘rinishi (oʻ, gʻ, ʼ), uzunlik |
| `src/dictionary.ts` | `Dictionary` interfeysi, `createDictionary`, namunaviy lug‘at |
| `src/validation.ts` | Jon so‘zlari tekshiruvi (o‘zbekcha xabarlar bilan) |
| `src/engine.ts` | `createBattle`, `step`, `replay`, selektorlar |
| `src/events.ts` | Hodisa turlari |
| `src/types.ts` | Holat va kirish turlari |
| `src/stats.ts` | WPM, aniqlik, ball (hujjat 8.6) |

## Qoidalar qanday amalga oshirilgan

- **Jon so‘zlari:** 5 ta, har biri 5–10, jami 30–40; bir xil harf ketma-ket ≤ 2; kamida 3 xil harf; takrorlanmas; faqat lotin harflari + tutuq; tutuq so‘z boshida yoki ketma-ket bo‘lmaydi; qora ro‘yxat (aniq so‘z va so‘z bo‘lagi); lug‘at; bolalar rejimida faqat tayyor ro‘yxatdan.
- **Zirh:** standart 3, bolalar 2. Hujumda so‘z xatosiz tugasa −1 qatlam, 0 bo‘lsa `WORD_LOST`.
- **Hujum:** nishon chapdan o‘ngga birinchi tirik so‘z yoki `SELECT_TARGET`.
- **Tiklash:** avval eng zaiflashgan so‘z (teng bo‘lsa chapdagisi). 2 ta ketma-ket xatosiz yozish = +1 qatlam, jangda ≤ 4. Yo‘qolgan va to‘liq qatlamli so‘z tiklanmaydi. Tiklashda raqibga zarar yo‘q.
- **Rejim almashtirish:** 1 s sovish. Yarim so‘z har rejim uchun alohida 3 s saqlanadi; shu vaqtda qaytilsa davom etadi, aks holda `WORD_RESET (parked_expired)`.
- **Soya:** raqib har to‘g‘ri harf yozganda o‘sadi. Xato bo‘lsa progress 0 ga tushadi va 3 s da yo‘qoladi; rejim almashsa progress saqlanib 3 s da yo‘qoladi (qaytsa yana faollashadi). So‘z tugasa darhol o‘chadi.
- **Xato:** urinish boshidan, soya 0, `errorKeys[kutilgan_harf]++`, standartda 250 ms vaqt jazosi.
- **Yakun:** barcha 5 so‘z yo‘qolsa g‘alaba; vaqt tugasa ball (tirik so‘z + qolgan qatlam) → aniqlik → durang; 15 s dan ortiq uzilish — texnik mag‘lubiyat.
- **Determinizm:** taymerlar o‘z muddatida keyingi kirishdan oldin ishlaydi, hodisa vaqti — muddatning o‘zi. Natija `TICK` chastotasiga bog‘liq emas (test bilan tekshirilgan). Holat to‘liq JSON, kirish holati o‘zgartirilmaydi.

## Yadroda qabul qilingan qarorlar (config orqali o‘zgartiriladi)

Hujjatda ochiq qolgan joylar uchun quyidagi talqinlar tanlandi:

1. **Xato uchun vaqt jazosi** — hujjatda qiymat yo‘q. Standartda 250 ms (shu vaqt ichidagi tugmalar hisoblanmaydi), bolalarda 0. `errors.penaltyMs`.
2. **So‘z uzunligi** tugma bosishlar bo‘yicha (oʻ = 2), hujjat 4.2 ga mos. `lifeWords.lengthUnit: 'letters'` bilan oʻ, gʻ, sh, ch, ng bitta harf hisoblanadi.
3. **Jang vaqti** `SESSION_START` dan hisoblanadi (FIRST_KEY har o‘yinchining WPM taymerini boshlaydi).
4. **Tanishlar arenasi** vaqti 4 daqiqa (hujjatda ko‘rsatilmagan).
5. **Aniqlik:** birorta tugma bosmagan o‘yinchining aniqligi 0% (kutib turish foyda bermasin). Taqqoslash kasrlarni ko‘paytirib, yaxlitlashsiz.
6. **Uzilish:** aynan 15 000 ms da qayta ulanish hali qabul qilinadi; undan keyin texnik mag‘lubiyat. Ikkalasi bir vaqtda muddatdan o‘tsa — durang.
7. **Apostrof variantlari:** `'`, `‘`, `’`, `ʻ`, `ʼ` va hujjat 4.1 dagi `` ` `` ham. Kanonik belgi ASCII `'`.
8. **Tiklash ketma-ketligi** faqat joriy so‘z uchun, xato yoki rejim almashuvida nolga tushadi (`restore.resetStreakOnModeSwitch`).
9. Lug‘at `createBattle` ga berilmasa, faqat lug‘at/qora ro‘yxat tekshiruvi o‘tkaziladi; qolgan qoidalar baribir tekshiriladi.

## Keyingi bosqichlar uchun

- Lug‘at: `Dictionary` interfeysini PostgreSQL `dictionary` jadvali ustida amalga oshirish.
- Bot AI: bot ham oddiy `KEY` kirishlarini yuboradi; `getCurrentTarget` orqali nimani yozishni biladi.
- Server: har bir WebSocket paketini `step` ga uzatish, `events` ni raqibga va `typing_events` ga yuborish.
