# Raqobatchilar tahlili va TezType uchun xulosalar (2026-12-08)

Koʻrib chiqilgan saytlar: Monkeytype, Keybr, TypeRacer, Nitro Type, 10FastFingers, Typing.com, Typelo, TypeUZ.
Manbalar oxirida. Sharhlar (Trustpilot, Common Sense Media, dev.to) — foydalanuvchi fikrlari, mustaqil tekshirilmagan.

## 1. Har birining kuchli tomoni va kamchiligi

| Sayt | Nimasi zoʻr | Kamchiligi / shikoyatlar |
|---|---|---|
| **Monkeytype** | Minimal, tez UI; vaqt (15/30/60/120 s) va soʻz (10/25/50/100) rejimlari; natijada sof/yalpi WPM, aniqlik, barqarorlik (consistency), soniyama-soniya grafik, xato harflar; Tab/Enter bilan tez qayta boshlash; ochiq kod | Faqat "test" — oʻrgatmaydi (barmoq holati, darslar yoʻq); raqobat/reyting yoʻq; 400+ tema va 40+ "funbox" yangi boshlovchini choʻchitadi |
| **Keybr** | Moslashuvchan algoritm: harflar birma-bir ochiladi, eng zaif harflarga urgʻu, har tugma statistikasi, maqsad tezlikka prognoz | Generatsiya qilingan "soxta soʻzlar" zerikarli, real matnga oʻtish sekin; oʻyin/motivatsiya kam |
| **TypeRacer** | Real vaqtli poyga, iqtiboslar bilan haqiqiy matn | Raqiblar balansi yomon, reyting mahoratga bogʻliq emas, anti-cheat bir xil emas, "eski" mahsulot; bolalar uchun: haqoratli/kattalar iqtiboslari (13+), toʻliq ekranli reklama, Facebook orqali kirish, qoʻl holatini oʻrgatmaydi |
| **Nitro Type** | Bolalar uchun qiziqarli: mashinalar, ligalar, oʻxshash darajadagilar bilan poyga, statistika | Tugmalar "qabul qilinmaydi", lag, poyga yuklanmaydi; botlar/skriptlar koʻp, shikoyatga shablon javob; pullik obunaga itarish; **vaqtsiz mashq rejimi yoʻq** |
| **10FastFingers** | Oddiy 1 daqiqalik test, koʻp tillar | Moslashuvchanlik kam, eskirgan UI, reklama; foydalanuvchilar Monkeytype'ga oʻtib ketgan |
| **Typing.com** | Maktab uchun qator-qator kurs | Reklama, oʻqituvchi funksiyalari pullik |
| **Typelo** (yangi) | Glicko reyting, 1v1, keystroke-ritm anti-cheat, kundalik vazifalar | Promo maqola; hali kichik |
| **TypeUZ** | Oʻzbek tilida yozish vositasi | Mashq/oʻyin emas, oʻzbek alifbosi boʻyicha oʻrgatish yoʻq |

## 2. Umumiy xulosa: bozordagi boʻshliqlar

1. **Oʻzbek lotin alifbosi uchun jiddiy trener yoʻq** — oʻ, gʻ, tutuq, sh/ch/ng hech kimda alohida oʻrgatilmaydi. TezType'ning asosiy ustunligi shu.
2. Hech kim **oʻrgatish + test + raqobat**ni bitta joyda yaxshi qilmaydi: Keybr oʻrgatadi, Monkeytype oʻlchaydi, Nitro/TypeRacer oʻynatadi.
3. Eng koʻp shikoyat: **tugma qabul qilinmadi / lag**, **cheaterlar**, **reklama va pullik bosim**, **bolalar uchun nomaqbul matn**.
4. Oʻzbekistonga xos muammo: foydalanuvchi koʻpincha **rus (kirill) tartibida** qolib ketadi va har bosish "xato" boʻladi.

## 3. TezType'da allaqachon bor (raqobatchilardan yaxshiroq)

- 9 bosqichli dars (Keybr/Typing.com kabi asosiy qatordan), oʻ/gʻ/sh/ch/ng alohida bosqich.
- Server-authoritative jang, reyting, anti-cheat (≥250 WPM, auto-repeat, paste), bolalar rejimi, qora roʻyxat bilan tozalangan lugʻat — TypeRacer/Nitro shikoyatlariga javob.
- Reklama yoʻq, roʻyxatsiz boshlash.
- Bot arena va "soya bot" — internetsiz ham raqib.

## 4. Shu PR da qoʻshilgan / tuzatilgan

| Nima | Qayerdan olindi | Qaysi kamchilikni yopadi |
|---|---|---|
| **Tezlik testi** ekrani: 15/30/60 s va 10/25/50 soʻz, Backspace bilan tuzatish, taymer birinchi tugmadan | Monkeytype, 10FastFingers | Nitro'dagi "vaqtsiz/oddiy mashq yoʻq" shikoyati; TezType'da tez oʻlchash yoʻq edi |
| Natija: sof va yalpi WPM, aniqlik, **barqarorlik**, toʻgʻri soʻzlar, ortiqcha/tushib qolgan belgilar, **soniyama-soniya grafik**, xato harflar | Monkeytype | Faqat WPM/aniqlik koʻrsatilardi |
| **Zaif harflar rejimi** — eng koʻp xato qilingan 3 harf bor soʻzlar (haqiqiy lugʻatdan, soxta soʻz emas) | Keybr | Keybr'ning zerikarli soxta soʻzlari muammosini ham chetlab oʻtadi |
| **Shaxsiy rekord** (rejim boʻyicha) va "Yangi rekord!" | Monkeytype, Nitro | Motivatsiya |
| **Kunlik seriya (streak)** bosh sahifada | Duolingo, Nitro, Typing.com | Qaytib kelish odati |
| **Statistikada WPM dinamikasi grafigi** + test rekordlari | Keybr, Monkeytype profil | Faqat jadval bor edi |
| **Kirill tartibi ogohlantirishi** — bunday bosishlar xato hisoblanmaydi (dars, test, jang) | Oʻzimizniki | "Tugma qabul qilinmadi" turidagi shikoyat, Oʻzbekistonga xos |
| **Tab — qayta boshlash, Enter — natijadan keyin yana** (dars va test), tugmalar yordami ekranda | Monkeytype | Sichqonchaga qoʻl choʻzish kerak edi |
| Dars yiqilganda **nima yetmagani** (aniqlik yoki tezlik) va maslahat | Typing.com | "Yana urinib koʻring" dan boshqa izoh yoʻq edi |
| **A11y**: dars matnidan har belgida oʻqiladigan `aria-live` olib tashlandi, natija `role=status`; Tab faqat fokus boʻsh boʻlganda ushlanadi | WCAG | Ekran oʻquvchi har bosishda butun matnni oʻqirdi |

## 5. Keyingi bosqich uchun tavsiyalar (bu PR da emas)

1. **Iqtibos/matn rejimi** (TypeRacer) — oʻzbek adabiyoti va maqollardan, moderatsiyadan oʻtgan.
2. **Keybr uslubidagi har-tugma tezligi** (ms) va issiqlik xaritasi virtual klaviaturada.
3. **Kundalik vazifa / haftalik liga** (Nitro, Typelo) — serverdagi reyting bilan.
4. **Ovoz (klik) va tema** — faqat 2–3 ta, tanlov bosimsiz.
5. **Keystroke-ritm anti-cheat** (Typelo) — hozirgi 250 WPM va auto-repeat tekshiruviga qoʻshimcha.
6. Mobil: Nitro/TypeRacer'dagi "Bluetooth klaviatura ishlamaydi" muammosiga yoʻl qoʻymaslik — haqiqiy klaviatura hodisalariga tayanamiz.

## Manbalar

- https://www.mintlify.com/monkeytypegame/monkeytype/features
- https://kbd.news/Interview-3-years-of-Monkeytype-2019.html
- https://cdn.jsdelivr.net/gh/aradzie/keybr.com@master/README.md
- https://github.com/egno/keystrike/wiki/Typing-Pedagogy
- https://ca.trustpilot.com/review/nitrotype.com
- https://www.commonsensemedia.org/app-reviews/type-racer-a-game-about-typing-fast
- https://dev.to/christopher_joshy_575b0e1/typelo-vs-monkeytype-vs-typeracer-why-competitive-typing-needed-a-new-kind-of-platform-224l
- https://dev.to/nomanoff_tech/bye-bye-10fastfingers-hello-monkeytype-2bhc
- https://www.producthunt.com/p/telpay/typeuz
- https://alternativeto.net/software/nitrotype/
