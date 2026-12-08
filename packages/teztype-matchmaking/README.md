# @teztype/matchmaking

TezType ommaviy arenasi uchun **juftlashtirish va mahorat modeli** (hujjat 13-bo‘lim): Glicko-2, Mahorat Bahosi (MB),
kutish bilan kengayadigan qidiruv, yangi o‘yinchi himoyasi, takroriylik cheklovi, yosh/maktab hovuzlari, anti-cheat,
sifat nazorati va ligalar. Sof TypeScript, I/O siz, vaqt faqat `nowMs` orqali — server (NestJS + Redis navbati) ichida
ham, testda ham bir xil ishlaydi. Boshqa paketlarga bog‘liq emas (`@teztype/core` `BattleResult` bilan tuzilmaviy mos).

## O‘rnatish

```bash
npm install
npm test          # vitest (67 ta test, shu jumladan 240 o‘yinchili simulyatsiya)
npm run typecheck
npm run build
```

## Tez misol

```ts
import { Matchmaker, newSkillRecord, applyRatedMatch, applyBotMatch, leagueOf, mbOf } from '@teztype/matchmaking';

const mm = new Matchmaker();
const r = mm.enqueue({ record, profile: { ageGroup: 'teen' }, scope: { kind: 'public' }, nowMs });
if (r.status === 'bot_only') offerBot(r.offer.level);          // anti-cheat belgisi / rozilik yo‘q bola

// har ~1 s:
const { matches, botOffers } = mm.tick(nowMs);
// matches: [{ players: ['u1','u2'], mb: [..], expected, diff, window, waitedMs, poolKey }]
// botOffers: 35 s dan keyin [{ playerId, level, reason: 'timeout' }] (o‘yinchi rad etsa qidiruv davom etadi)

// jang tugagach (core BattleResult to‘g‘ridan-to‘g‘ri beriladi):
const { a, b, report } = applyRatedMatch(recA, recB, battle.result, { suspiciousPlayerIds });
leagueOf(mbOf(a), recA.league).name;   // 'Kumush'
// bot jangi — reytingsiz:
const rec2 = applyBotMatch(rec, 3, { netWpm: 34, accuracy: 93 }, 1);
```

## Model

- **Glicko-2** (Glickman 2013): μ boshlang‘ich **1000**, RD **350**, σ **0.06**, τ 0.5; har jang — bitta reyting davri.
  Glickman maqolasidagi misol (1464.06 / 151.52 / 0.05999) test bilan tekshirilgan. `decayRating` — faolsizlikda RD o‘sishi.
- **MB = μ − k·RD** (k = 1): yangi o‘yinchi 650 — noaniq o‘yinchi xavfsiz tomonda.
- **Xulq-atvor:** so‘nggi 10 jangdagi `sofWpm` va aniqlik saqlanadi; g‘alaba sifatini baholash va bot darajasini tanlashda ishlatiladi.

## Juftlashtirish qoidalari

| Qoida | Qiymat |
|---|---|
| Kutilgan natija | `E = 1/(1+10^((MB_raqib − MB_o‘yinchi)/400))` |
| Taqiq | `E ∉ [0.15, 0.85]` (≈ 301.3 MB farq) — qancha kutilsa ham |
| Qidiruv oynasi | ±50 MB, har 10 s da +25 MB, E chegarasigacha |
| Bot taklifi | 35 s da mos raqib bo‘lmasa, darajasiga mos bot (bir marta; qidiruv davom etadi) |
| Yangi o‘yinchi himoyasi | dastlabki 10 jang (bot janglari ham) — faqat yangi yoki MB < 1000 raqib, aks holda bot |
| Takroriylik | har qanday ketma-ket 5 jangda bir xil raqib ≤ 2 marta |
| Hovuzlar | `public|kids`, `public|teen`, `public|pro`, `school:<id>[:class:<id>]|<yosh>` — aralashmaydi |
| Bolalar | ommaviy arenaga faqat ota-ona roziligi bilan; maktab/sinf xonasida o‘qituvchi nazoratida |
| Anti-cheat | belgilangan hisob odamlar hovuzidan chiqariladi (`bot_only`) |
| Ligalar | faqat ko‘rinish uchun, juftlashtirishda ishlatilmaydi |

Navbat aylanishi deterministik: eng uzoq kutgan o‘yinchiga birinchi, eng kichik MB farqli mos raqib (teng bo‘lsa uzoqroq kutgani).
`explainPair()` — nega ikki o‘yinchi juftlanmayotganini qaytaradi (`window`, `expected_bounds`, `repeat_limit`, …).

## Sifat nazorati (hujjat 13.4)

- **Sifatsiz jang (v1.0):** tirik so‘zlar farqi ≥ 5 (5:0). Ikkala o‘yinchining RD i **×1.15**, keyingi **5 jang** «tez moslashish»
  (har yangilanishdan oldin RD ×1.15). Eski v0.1 xatti-harakati: `poorRdBoost: 40, poorRdBoostFactor: 1, fastAdaptMinRd: 120`.
- **Ketma-ket 3 sifatsiz jang → qayta baholash:** RD = **350**, σ ≥ 0.09, keyingi 5 reytingli jangda qidiruv oynasi **kengaymaydi**.
- **Past sifatli/shubhali g‘alabada MB o‘sishi** = min(**+8**, tabiiy o‘sishning **25%**) (`lowQualityWinMaxMbGain`, `lowQualityWinMaxMbGainRatio`):
  texnik g‘alaba, aniqlik < 80%, sof WPM o‘z o‘rtachasining 60% idan past, anti-cheat shubhasi yoki 250+ yalpi WPM, sifatsiz (5:0) jang.
  Simulyatsiyada faqat 25% qoidasi yangi hisobning texnik g‘alabasiga +55 MB bergani uchun mutlaq +8 ham saqlandi.
- **Shubhali raqib (v1.0, `protectOpponentsOfSuspicious`):** raqib anti-cheat shubhasida bo‘lsa, halol o‘yinchi MB yo‘qotmaydi (`report.protected`).
- **Bot jangi** reytingga ta’sir qilmaydi — faqat statistika, jang soni (himoya uchun) va takroriylik tarixi.

## Ligalar (MB bo‘yicha, config da o‘zgaradi)

| Liga | MB |
|---|---|
| Yog‘och | < 800 |
| Bronza | 800 – 999 |
| Kumush | 1000 – 1199 |
| Oltin | 1200 – 1399 |
| Platina | 1400 – 1599 |
| Afsona | ≥ 1600 |

v1.0 da v0.6 spetsifikatsiyasidagi chegaralar qaytarildi. Sintetik simulyatsiya: Yog‘ochda ~37–44% o‘yinchi, Afsonada ~1%
(`tools/sim`, `docs/release/v1.0-tayyorlik-hisoboti.md`). Real loglar bilan qayta ko‘rib chiqing.

Pastga tushish 20 MB bufer bilan (chegarada «lipillamaydi»), ko‘tarilish darhol. `seasonSoftReset` — mavsum oxirida μ
1000 ga yarim yaqinlashadi, RD ≥ 150.

## Bot darajasini tanlash

So‘nggi ≥ 3 jang bo‘lsa — o‘rtacha sof WPM ga eng yaqin bot (15/25/40/60/85/110), aks holda MB bandlari
(< 700 → 1, < 850 → 2, < 1000 → 3, < 1150 → 4, < 1300 → 5, aks holda 6). Bolalarga ≤ 3.

## Simulyatsiya natijasi (testda)

240 o‘yinchi (15% bolalar, 25% o‘smir, 60% kattalar, 3% belgilangan), 3 soatlik navbat: ~5 900 reytingli jang, ~2 100 bot jangi,
**birorta qoida buzilmagan** (E, yosh, rozilik, anti-cheat, himoya, takroriylik, bolalar boti), reyting va «haqiqiy kuch»
korrelyatsiyasi **0.97**, sifatsiz jang ulushi **~4%**.

## Qabul qilingan qarorlar (`config.ts` da o‘zgaradi)

1. **Oyna siyosati `either`:** juftlikda ikkala o‘yinchining oynasidan kattasi olinadi (uzoq kutgan raqibni qabul qiladi); E chegarasi ikkalasini himoya qiladi. `windowPolicy: 'both'` — kichigi.
2. **Takroriylik** yangi jangni ham hisobga oladi: so‘nggi 4 jangda shu raqib ≤ 1 bo‘lsagina juftlanadi.
3. **Yangi o‘yinchi himoyasi** bot janglarini ham sanaydi va ikki tomonlama tekshiriladi.
4. **Sifatsiz jang** mezoni — tirik so‘zlar farqi (`poorMarginWords: 5`).
5. **Liga chegaralari** va **bot MB bandlari** — boshlang‘ich taxmin, 1000+ jangdan keyin qayta ko‘riladi (hujjat 13.6).
6. Bolalar uchun maktab/sinf hovuzida rozilik so‘ralmaydi (o‘qituvchi boshqaradi); belgilangan hisob maktab hovuzidan ham chiqariladi.
