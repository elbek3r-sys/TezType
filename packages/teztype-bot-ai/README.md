# @teztype/bot-ai

TezType jang arenasi uchun **6 darajali odamsimon Bot AI**. Sof TypeScript, `setTimeout`, `Date.now()` va `Math.random()` yo‘q:
bot tashqaridan berilgan vaqt va holat bilan ishlaydi (`tick(now, snapshot)`) va **odam o‘yinchi yuboradigan kirishlarning
o‘zini** — `KEY`, `SWITCH_MODE`, `SELECT_TARGET` — qaytaradi. Ular `@teztype/core` da odamnikidek tekshiriladi
(xato jazosi, 1 s sovish, so‘z boshidan qayta yozish), shuning uchun yashirin ustunlik yo‘q.

```
BotPlayer.tick(nowMs, state) → BattleInput[]   // shu vaqtgacha bajarilishi kerak bo‘lgan harakatlar
BotPlayer.nextActionAtMs()   → number           // keyingi harakat vaqti (aniq simulyatsiya uchun)
```

## O‘rnatish

Paket `@teztype/core` va `@teztype/dictionary` ga tayanadi (peer). Hozircha repozitoriy yo‘q, shuning uchun
to‘rt paketni yonma-yon qo‘ying:

```
teztype/
  teztype-core/         (npm install && npm run build)
  teztype-dictionary/   (npm install && npm run build)
  teztype-bot-ai/
```

```bash
cd teztype-bot-ai
npm install          # file:../teztype-core va file:../teztype-dictionary ni ulaydi
npm test             # vitest (94 ta test)
npm run typecheck
npm run build        # dist/ (ESM + .d.ts)
```

## Tez misol (mijozdagi Bot Arena)

```ts
import { createBattle, step } from '@teztype/core';
import { getDefaultLexicon } from '@teztype/dictionary';
import { createBotPlayer } from '@teztype/bot-ai';

const bot = createBotPlayer({ id: 'bot_3', level: 3, seed: 'm_102', age: 'standard' });
// bot.words — generateBalancedDeck('m_102:deck') dan olingan 5 ta jon so‘zi

let { state } = createBattle({
  matchId: 'm_102', arena: 'bot', ageMode: 'standard',
  players: [{ id: 'u_7', words: userWords }, { id: 'bot_3', words: bot.words }],
  nowMs: 0, dictionary: getDefaultLexicon(),
});

// o‘yin sikli (requestAnimationFrame / server tick) — har kadrda:
function frame(now: number) {
  for (const input of bot.tick(now, state)) state = step(state, input).state;
}
```

Server tomonda bot kirishlari ham xuddi odam paketlaridek `step` ga uzatiladi va `typing_events` ga yoziladi.
Aniq (kadrga bog‘liq bo‘lmagan) simulyatsiya uchun `tick` ni `nextActionAtMs()` vaqtida chaqiring — `runBattle` shunday qiladi.

## Sessiya logi va kalibratsiya (v1.1)

```ts
import { buildSessionLog, summarizeSessionLogs, calibrateBotProfile, botOptionsFromCalibration, createBotPlayer } from '@teztype/bot-ai';

const log = buildSessionLog(battleEvents, 'u_7');      // core TypingEvent[] → bitta o‘yinchi logi
const metrics = summarizeSessionLogs(last20Logs);       // WPM, xato ulushi (± SE), birikma koeffitsienti, tiklash ulushi
const out = calibrateBotProfile(metrics, prevProfile, { nowMs: Date.now(), age: 'standard' });
if (out.ok) {
  const bot = createBotPlayer({ id: 'shadow', seed: 'm_1', ...botOptionsFromCalibration(out.profile) });
}
```

- `sessionlog.ts`: oʻ/gʻ/sh/ch/ng = 2 tugma (birikma ikkinchi tugmasi oralig‘i alohida), muvaffaqiyatli va xato urinish
  oraliqlari ajratiladi, rejim almashib davom etgan so‘zdagi tanaffus va tugallanmagan so‘zlar tashlanadi, takroriy `seq` bir marta.
- `calibration.ts` (`CALIBRATION_RULES`): ≥ 60 so‘z va ≥ 5 jang; WPM ±7%; xato ±2 f.b. (yoki ≤ 2 standart xato);
  birikma ±0.05; har yangilanishda maqsad ±30% dan ko‘p siljimaydi; tiklash faqat imkoniyat bo‘lganda tekshiriladi.
  Bot parametrlari yopiq sikl bilan (simulyatsiya → o‘lchash → tuzatish, 3 iteratsiya) moslanadi, seed bilan deterministik.
- `BotPlayer` yangi ixtiyoriy `profile` opsiyasi (`wpm`, `wordErrorRate`, `restore`, `restoreChance`, `digraphFactor`);
  berilmasa xulq avvalgidek (eski testlar o‘zgarmadi), `serialize()` uni saqlaydi.

## Darajalar (hujjat 3.10)

| Daraja | Nomi | Maqsad WPM | So‘zga xato | Tiklash |
|---|---|---|---|---|
| 1 | Yangi | 15 | 25% | yo‘q |
| 2 | Boshlang‘ich | 25 | 18% | kamdan-kam (yangi zararda 10%) |
| 3 | O‘rta | 40 | 12% | ha, sodda (35%) |
| 4 | Kuchli | 60 | 7% | ha, sodda (55%) |
| 5 | Usta | 85 | 4% | oqilona |
| 6 | Afsona | 110 | 2% | oqilona |

**Yosh cheklovi:** `age: 'kids'` bo‘lsa faqat 1–3 daraja; 4–6 so‘ralsa `BotLevelNotAllowedError` (`allowedBotLevels('kids')` → `[1,2,3]`).
Bolalar boti so‘zlarini `generateBalancedDeck(seed, { ageGroup: 'kids' })` dan oladi.

## Bot qanday yozadi

- **Tezlik:** nominal tugma vaqti `60000 / (WPM × 5)`. Har so‘z uchun tezlik koeffitsienti `0.85–1.15` (±15%),
  har tugmada qo‘shimcha ±20% ritm tebranishi (anti-cheat «bir tekis ritm» belgisiga tushmaydi), so‘zlar orasida
  1–2 tugmalik «qarash» pauzasi. Temp regulyatori pauzalar vaqtini so‘z ichida qaytarib oladi, shuning uchun
  **o‘lchangan yalpi WPM maqsaddan ±10% ichida** (testlarda har daraja, passiv va faol raqib, aniq va 16 ms kadr rejimida).
- **Xato:** har so‘z urinishida jadvaldagi ehtimol bilan; xato **so‘z o‘rtasida** (birinchi va oxirgi harfda emas),
  QWERTY da qo‘shni tugma bosiladi. Keyin **180–400 ms pauza** (standartda 250 ms xato jazosidan qisqa emas — jazo
  vaqtida bosilgan va rad etiladigan tugma yo‘q), so‘ng yadro qoidasiga ko‘ra so‘z **boshidan** yoziladi. Qayta urinishda yana xato bo‘lishi mumkin.
- **Ko‘rinadigan ma’lumotgina:** `observe()` faqat ekrandagi narsalarni oladi — o‘z/raqib so‘zlari va qatlamlari,
  o‘z so‘zlari ostidagi soya, taymer, o‘z rejimi va sovish vaqti. Raqibning urinishi, statistikasi, saqlangan yarim
  so‘zlari ishlatilmaydi. Raqib tezligi ham faqat menga tushgan qatlamlar va soyadan baholanadi.

## Taktika

- **1-daraja** faqat hujum qiladi. **2–4** — yangi zarar ko‘rganda ehtimol bilan rejimni almashtirib bitta qatlam
  tiklaydi (yadro tanlagan eng zaif so‘z) va hujumga qaytadi.
- **5–6 (oqilona)** — poyga hisobi: `TTK_men` (raqibni yo‘q qilish vaqti) va `TTK_raqib` (raqib meni yo‘q qilish vaqti).
  1. **Yarim qolgan tiklashni buzmaydi** (`keep_restoring`), faqat tugatish poygani yutqazdirsa (`finish_threat`) yoki
     tiklanayotgan so‘z soya ostida va raqib undan oldin tugatadigan bo‘lsa (`restore_doomed`) hujumga qaytadi.
  2. Poygani yutayotgan bo‘lsa — faqat hujum (`race_won`).
  3. Vaqt tugashidan oldin ball bo‘yicha solishtiradi: hujum ball bermasa-yu tiklash ulgursa — tiklaydi (`endgame_restore`).
  4. Aks holda tiklash raqibga qo‘shadigan vaqt menga ketadigan vaqtdan (2 marta yozish + 2 ta almashtirish) ko‘p bo‘lsagina tiklaydi (`restore_gain`).
  5. **Himoya tahdidi:** soya faol turgan oxirgi qatlamli so‘z «halok» — tiklash uchun tanlanmaydi.
  6. Hujumda `SELECT_TARGET` bilan ball/tugma qiymati eng katta so‘zni oladi: `(qatlam+1)/(qatlam×uzunlik)` — kam qatlamli, qisqa so‘zlar birinchi.
- **Barcha darajalar 1 s sovish qoidasiga amal qiladi:** muddat tugashini kutadi, hech qachon erta `SWITCH_MODE` yubormaydi.

Har bir qaror `trace: true` bilan sababi bilan yoziladi (`bot.trace`).

## Determinizm

- Barcha tasodif `Rng` (sfc32) dan, seed: `<seed>:bot:<id>:<daraja>`; so‘zlar: `generateBalancedDeck('<seed>:deck', …)`.
- Bir xil seed va bir xil `tick` jadvali → aynan bir xil kirishlar; natija `@teztype/core` `replay` bilan qayta o‘ynaladi.
- `serialize()` / `BotPlayer.restore()` — bot holati to‘liq JSON (masalan, server qayta ishga tushganda).
- `tick` kirish holatini o‘zgartirmaydi; o‘z harakatlarining natijasini ko‘rish uchun yadroning `step` ini mahalliy nusxada ishlatadi.
- Chiqarilgan har bir kirish vaqti `≥ snapshot.nowMs` — kam chaqirilganda ham `time_regression` bo‘lmaydi.

## Simulyator

```ts
import { runBattle, ScriptedTypist, IdleAgent, createBotPlayer } from '@teztype/bot-ai';
const a = createBotPlayer({ id: 'A', level: 6, seed: 's1' });
const b = createBotPlayer({ id: 'B', level: 5, seed: 's2' });
const { state, events, inputs } = runBattle({ params: { matchId: 'x', arena: 'public', players: [{ id: 'A', words: a.words }, { id: 'B', words: b.words }], nowMs: 0 }, agents: [a, b] });
```

`frameMs: 16` — o‘yin sikli kabi har kadrda `tick`. Bot balansini sozlash va bot-vs-bot uchun qulay.

## Fayllar

| Fayl | Vazifasi |
|---|---|
| `src/levels.ts` | Darajalar jadvali, yosh cheklovi |
| `src/bot.ts` | `BotPlayer`: `tick`, yozish rejasi, xato, temp, serialize |
| `src/tactics.ts` | Hujum/tiklash qarori (sodda va oqilona), nishon tanlash |
| `src/observe.ts` | Faqat ko‘rinadigan ma’lumot, raqib tezligi bahosi |
| `src/deck.ts` | `generateBalancedDeck` orqali jon so‘zlari |
| `src/keyboard.ts` | QWERTY qo‘shni tugmalar (odamsimon xato) |
| `src/rng.ts` | Seed li, saqlanadigan PRNG |
| `src/simulate.ts` | `runBattle`, `ScriptedTypist`, `IdleAgent` |

## Testlar (75 ta)

`levels` (jadval, bolalar cheklovi, lug‘at to‘plami 100 seed × 3 yosh validatsiyasi), `speed` (har daraja ±10%, so‘z
tezligi tebranishi, ritm, monotonlik), `errors` (xato ulushi binomial chegarada, o‘rtada, qo‘shni tugma, WORD_RESET va
pos 0, 180–400 ms pauza, rad etilgan kirish yo‘q), `tactics` (oqilona qarorning har bir tarmog‘i, 1 s sovish, tiklash
chastotasi, nishon tanlash), `determinism` (seed, replay, serialize, mutatsiyasiz, bot-vs-bot: yuqori daraja ≥ 70% yutadi).

## Qabul qilingan qarorlar (o‘zgartirish mumkin)

1. **O‘lchanadigan WPM — yalpi** (yadro `grossWpm`: barcha tugmalar ÷ 5 ÷ daqiqa, birinchi tugmadan). Sof WPM
   xatolar sababli pastroq chiqadi (1-darajada ≈ 12.5, 6-darajada ≈ 110). Agar maqsad sof WPM bo‘lishi kerak bo‘lsa, jadvaldagi WPM ni shunga moslab oshirish kifoya.
2. **Xato ehtimoli har bir urinishga** — xatodan keyingi qayta yozishda ham xuddi shu ehtimol.
3. **«So‘z o‘rtasi»** — so‘z uzunligining 25–75% oralig‘i, lekin 1-harfdan oldin va oxirgi harfda emas.
4. **2-daraja «kamdan-kam»** — har yangi zararda 10%, 3-daraja 35%, 4-daraja 55% ehtimol bilan bitta qatlam tiklaydi.
5. Rejim almashtirish va nishon tanlashdan keyingi reaksiya vaqti darajaga qarab 150–900 ms.
