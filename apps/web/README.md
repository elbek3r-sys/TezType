# @teztype/web

TezType veb-ilovasi (React 19 + TypeScript + Vite 8 + Zustand 5). Noldan yozilgan (v1.1.0), `npm workspaces` monoreposining bir qismi.

| Imkoniyat | Qayerda |
|---|---|
| 3 ta yosh qobig‘i: 6–12 / 13–17 / 18+ | `controller/shells.ts` — bolalarda 2 qatlam, xato jazosi yo‘q, vaqt cheksiz, faqat 1–3 bot, avtomatik taxallus |
| 1–9 o‘quv dasturi | `controller/drill.ts` (`@teztype/dictionary` `generateExercise`), `screens/Lessons.tsx`, `Lesson.tsx`; dars oldingisi o‘tilganda ochiladi, 1–3 yulduz |
| Virtual klaviatura (yashirish tugmasi bilan) | `components/Keyboard.tsx` — barmoq ranglari, keyingi tugma, tutuq (ʻ) o‘ng jimjiloqda |
| Jon so‘zlari muharriri | `screens/LifeWords.tsx` — `validateLifeWords` (jonli xatolar), `generateBalancedDeck` taklifi |
| Bot Arena (oflayn) | `controller/arena.ts` `ArenaMatch` = `@teztype/core` + `@teztype/bot-ai` BotPlayer; 1–6 daraja + **«Mening soyam»** (kalibratsiyalangan bot) |
| Tanishlar / Ommaviy arena | `controller/api.ts` (REST), `controller/online.ts` (server hodisalaridan ko‘rinish), `@teztype/protocol` `TezTypeClient` (60 ms paketlar) |
| Statistika | `controller/stats.ts`, `screens/Stats.tsx` — o‘rtacha WPM/aniqlik, qiyin tugmalar, tarix (≥250 WPM natija saqlanmaydi) |
| Profil + kalibratsiya `localStorage` da | `controller/profiles.ts` `serialize()` / `restore()`, `store.ts` avtomatik saqlash, `screens/Profile.tsx` (ko‘rish, tozalash, eksport/import, o‘chirish) |

## Ishga tushirish

```bash
# monorepo ildizida (yoki apps/web ichida — npm workspace ildizini o‘zi topadi)
cd apps/web
npm install
npm test          # vitest: 44 test (controller, store, zanjir, jsdom UI)
npm run build     # tsc (strict, noUnusedLocals, noUnusedParameters) + vite build → dist/ (sourcemap "hidden": *.map serverga yuklanmasin)
npm run dev       # http://localhost:5173
```

Paketlarning `dist/` papkasi **kerak emas**: `vite.config.ts` `resolve.alias` va `tsconfig.json` `paths` `@teztype/*` ni
`packages/teztype-*/src/index.ts` ga yo‘naltiradi (bitta manba, tiplar ham shundan). Server bilan o‘ynash uchun `.env`:
`VITE_API_URL=http://localhost:3000` (yoki Profil → Server bo‘limida manzilni kiriting).

## localStorage zanjiri

```
ArenaMatch (core step + BotPlayer.tick, barcha hodisalar yoziladi)
  └─ jang tugadi → buildSessionLog(events, playerId)            @teztype/bot-ai/sessionlog.ts
       └─ recordBattleLog(profile, log)                          controller/profiles.ts
            ├─ oxirgi 20 jang logi (siqilgan)
            └─ ≥ 60 so‘z va ≥ 5 jang → calibrateBotProfile()      @teztype/bot-ai/calibration.ts
                 (±7% WPM, ±2 f.b. / 2 SE xato, ±0.05 birikma, ±30% yangilanish, tiklash imkoniyati bo‘lsa)
  └─ store.subscribe → serialize() → localStorage["teztype.profile"]
Sahifa yuklanganda: restore() — bo‘sh/buzilgan/boshqa versiya → onboarding + ogohlantirish (ilova qulamaydi);
qisman buzilgan bo‘lim (statistika, kalibratsiya, hisob) → faqat o‘sha bo‘lim tozalanadi.
Online jang: BATTLE_EVENTS → OnlineBattle.events → xuddi shu zanjir.
```

## Anti-cheat va bolalar himoyasi (mijoz tomoni)

- `paste`/`drop` bloklanadi, onlayn jangda serverga `PASTE {length}` yuboriladi; `isTrusted === false` tugmalar yozilmaydi.
- Tugma vaqti `KeyboardEvent.timeStamp` (server ritm tahlili uchun), bir `keydown` = bir belgi.
- 6–12: Ommaviy arena `publicArenaAllowed` (ota-ona ruxsati) bo‘lmasa yopiq; botlar 1–3; erkin chat yo‘q (faqat server emotsiyalari).

## Build xatolari bo‘lsa

| Belgi | Sabab va tuzatish |
|---|---|
| `Cannot find module '@teztype/core'` (tsc) | `tsconfig.json` `paths` o‘chirilgan — qaytaring yoki avval `npm run build` (ildizda) |
| `TS6133 ... is declared but never read` | `noUnusedLocals/Parameters`: o‘zgaruvchini olib tashlang yoki `_` prefiksli parametr o‘rniga imzoni qisqartiring |
| `vite: failed to resolve import "./config.js"` | paket manbasidagi `.js` importlari — Vite 8 `.ts` ni o‘zi topadi; eski Vite (<5) bo‘lsa yangilang |
| `jsdom`/Node xatosi testda | Node ≥ 20.19 kerak (Vite 8, Vitest 5) |
| `npm install` registry xatosi | `npm config get registry`, proksi/sertifikat sozlamalari; `package-lock.json` saqlangan |
