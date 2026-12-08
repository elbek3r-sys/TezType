# @teztype/dictionary

TezType uchun o‘zbek lotin lug‘ati, normalizatsiya va filtratsiya moduli. **Sof TypeScript**, UI va serverga bog‘liq emas: bir xil kod brauzerda (Bot Arena, darslar) va Node.js/NestJS serverida ishlaydi. `Math.random`, `Date.now`, tarmoq yo‘q. Fayl tizimi faqat `@teztype/dictionary/node` va import CLI da ishlatiladi.

`@teztype/core` ga **bog‘liq emas**, lekin u bilan 100% mos: normalizator yadro bilan bir xil algoritm. Bu `test/compat.test.ts` da yadroning o‘zi bilan 5000 ta tasodifiy satrda solishtiriladi. `Lexicon` esa yadroning `Dictionary` interfeysini to‘g‘ridan-to‘g‘ri amalga oshiradi.

## O‘rnatish va ishga tushirish

```bash
npm install
npm test           # vitest: 154 ta test (yadro bilan moslik testlari ham)
npm run typecheck
npm run build      # dist/ (ESM + .d.ts)
npm run import -- kirish.txt chiqish.json --curated
```

Node 18+ kerak. Moslik testlari yadroni `../teztype-core/src` dan oladi (monorepoda `packages/core` va `packages/dictionary` yonma-yon turadi). Yadro boshqa joyda bo‘lsa: `TEZTYPE_CORE_SRC=/yo‘l/teztype-core/src npm test`. Yadro topilmasa, bu testlar ogohlantirish bilan o‘tkazib yuboriladi.

## Tez misol

```ts
import {
  getDefaultLexicon, validateLifeWords, generateBalancedDeck, generateExercise,
  measureText, countKeystrokes, countLetters,
} from '@teztype/dictionary';
import { createBattle } from '@teztype/core';

// 1) Tugmalar va harflar
countKeystrokes('oʻqituvchi');   // 10  (oʻ = 2, ch = 2)  → WPM/aniqlik uchun
countLetters('oʻqituvchi');      // 8   (oʻ, ch = 1)      → vizual uzunlik
measureText('shamol').digraphs;  // { "o'": 0, "g'": 0, sh: 1, ch: 0, ng: 0 }

// 2) Jon so‘zlari tekshiruvi
const r = validateLifeWords(['kitob', 'maktab', 'daftar', 'quyosh', 'oʻqituvchi'], { ageGroup: 'kids' });
r.ok; // true; xato bo‘lsa r.issues: [{ code, wordIndex, message (o‘zbekcha) }]

// 3) Seed bilan takrorlanadigan balansli to‘plam
const deck = generateBalancedDeck('match_102:u_7', { ageGroup: 'pro' });
deck.words;   // kanonik: ["chinor", "o'rdak", …]
deck.display; // ekran:   ["chinor", "oʻrdak", …]

// 4) Yadroga ulash: lug‘at = Dictionary
const lexicon = getDefaultLexicon();
createBattle({ matchId: 'm1', arena: 'bot', ageMode: 'standard', nowMs: 0, dictionary: lexicon,
  players: [{ id: 'u_7', words: deck.words }, { id: 'bot', words: generateBalancedDeck('bot').words }] });

// 5) Dars mashqi (1–9 bosqich)
generateExercise(1, { seed: 7 }).text;              // "fj dkd jf …"  (faqat F, J, D, K)
generateExercise(5, { seed: 7, ageGroup: 'kids' }); // tutuq, oʻ, gʻ — faqat bolalar to‘plamidan
```

## Papka tuzilmasi

```
teztype-dictionary/
├── src/
│   ├── index.ts            umumiy eksport (brauzer + Node)
│   ├── node.ts             fayl tizimi yordamchilari (@teztype/dictionary/node)
│   ├── config.ts           sozlamalar: DEFAULT_DICTIONARY_CONFIG, createDictionaryConfig, fromCoreConfig
│   ├── normalize.ts        normalizatsiya (yadro bilan bir xil), tugma/harf sanash, measureText, wpm
│   ├── keyboard.ts         QWERTY modeli: qator, barmoq, qo‘l
│   ├── difficulty.ts       qiyinlik balli → easy / medium / hard
│   ├── similarity.ts       Damerau–Levenshtein, o‘xshashlik qoidasi
│   ├── blocklist.ts        qora ro‘yxat fayli formati, tekshiruvi, obfuskatsiyaga chidamli moderator
│   ├── lexicon.ts          Lexicon: yozuvlar, indekslar, so‘rovlar, bolalar to‘plami
│   ├── validation.ts       validateLifeWords (yadro qoidalarining ustki to‘plami)
│   ├── rng.ts              seedli PRNG (cyrb53 + mulberry32)
│   ├── deck.ts             generateBalancedDeck
│   ├── exercises.ts        1–9 bosqich mashq generatori
│   ├── importer.ts         import mantig‘i (sof, oqimli)
│   ├── cli/import.ts       import CLI
│   └── data/
│       ├── seed-lexicon.ts boshlang‘ich lug‘at (~600 so‘z, mavzu va yosh bo‘yicha)
│       ├── sentences.ts    8–9 bosqich gaplari va matnlari
│       └── blocklist.ts    MINIMAL namunaviy qora ro‘yxat (2 ta yozuv)
├── data/
│   ├── blocklist.schema.json   moderatsiya manbasi uchun JSON sxema
│   ├── blocklist.example.json  namuna fayl
│   └── lexicon.example.json    lug‘at fayli namunasi
└── test/                   vitest (9 fayl)
```

## 1. Normalizatsiya va tugma sanash

| Funksiya | Natija |
|---|---|
| `normalizeText(s)` | NFC + `'` `‘` `’` `ʻ` `ʼ` `` ` `` → `'` + kichik harf (**yadro bilan bir xil**) |
| `normalizeKey(k)` | bitta tugma, aks holda `null` (yadro bilan bir xil) |
| `toDisplay(c)` | `o'`/`g'` → `oʻ`/`gʻ` (U+02BB), boshqa tutuq → `ʼ` (U+02BC) (yadro bilan bir xil) |
| `splitUzbekLetters`, `wordLength` | yadro bilan bir xil |
| `countKeystrokes(s)` | tugmalar: oʻ, gʻ, sh, ch, ng = **2** (hujjat 4.2) |
| `countLetters(s)` | vizual harflar: oʻ, gʻ, sh, ch, ng = **1** |
| `measureText(s)` | `{ canonical, display, keystrokes, letters, units, digraphs, digraphCount, tutuq, words }` |
| `wpm`, `accuracy`, `expectedTypingMs` | hujjat 8.6 formulalari |
| `canonicalizeApostrophes(s)` | faqat apostroflar va NFC (gaplarda bosh harf saqlanadi) |

Matn har doim NFC shaklida saqlanadi. Jon so‘zi uzunligi standart bo‘yicha **tugmalarda** o‘lchanadi (yadrodagi `lengthUnit: 'keystrokes'` kabi). `lengthUnit: 'letters'` sozlamasi ham ishlaydi.

## 2. Lug‘at bazasi

Har bir `WordEntry`:

```ts
{ word: "o'qituvchi", displayWord: 'oʻqituvchi', letters: 8, keystrokes: 10,
  difficulty: 'hard', difficultyScore: 15.5, ageGroup: 'kids', curated: true,
  tags: ['kasblar', 'maktab'], digraphs: ["o'", 'ch'], hasTutuq: false, lifeWordEligible: true }
```

- **`ageGroup`** — so‘z mos keladigan eng kichik guruh (`kids` < `teen` < `pro`). `teen` foydalanuvchi `pro` so‘zini tanlay olmaydi.
- **Bolalar to‘plami** = `curated && ageGroup === 'kids'` va bolalar filtridan o‘tgan. Bolalar rejimida jon so‘zlari faqat shundan olinadi: `lexicon.lifeWordChoices('kids')`.
- **Qiyinlik**: tugmalar + birikmalar + tutuq + bir barmoq ketma-ketligi + yuqori↔pastki qator sakrashi + jimjiloq + asosiy qatordan tashqari tugmalar. Og‘irliklar va chegaralar `config.difficulty` da. Qo‘lda `difficulty` berilsa, u ustun turadi.
- **So‘rovlar**: `query({ ageGroup, difficulty, tags, minLength, maxLength, unit, onlyChars, someChars, digraphs, hasTutuq, lifeWordEligible, limit })`, `byPrefix('ko', 20, 'kids')` (ikkilik qidiruv), `get`, `has`, `isAllowedFor`, `kidsWords`, `tags`, `extend`, `toJSON`.
- Natijalar doim so‘z bo‘yicha tartiblangan, shuning uchun generatorlar so‘zlar qaysi tartibda qo‘shilganiga bog‘liq emas.

### Mashq generatori (1–9 bosqich)

`generateExercise(stage, { seed, count, ageGroup, lexicon, sentences, texts, wordShare })`

| Bosqich | Tugmalar | Mashq |
|---|---|---|
| 1 | F J D K | tugma mashqlari (`fj`, `dkd`) |
| 2 | + S L A G H | mashq + asosiy qator so‘zlari (asal, dala, shakl…) |
| 3 | + QWERTYUIOP | mashq + faqat shu tugmalardagi so‘zlar |
| 4 | + ZXCVBNM | mashq + so‘zlar |
| 5 | + ' | oʻ, gʻ, tutuqli so‘zlar |
| 6 | | sh, ch, ng li so‘zlar |
| 7 | | qisqa (≤5) va uzun (≥8) so‘zlar |
| 8 | | gaplar va tinish belgilari |
| 9 | | tezkor musobaqa matnlari |

Har bir band: `{ kind, text (kanonik), display, keystrokes, letters }`. O‘tish shartlari (`pass`) hujjatning 5-jadvalidan olingan.

## 3. Jon so‘zlari tekshiruvi va filtr

`validateLifeWords(words, { ageGroup, lexicon, config, moderator })` yadrodagi barcha qoidalarni bir xil kod va bir xil o‘zbekcha xabar bilan tekshiradi. Bundan tashqari quyidagilarni ham tekshiradi:

| Kod | Qoida |
|---|---|
| `WRONG_COUNT`, `EMPTY`, `TOO_SHORT`, `TOO_LONG`, `TOTAL_TOO_SMALL`, `TOTAL_TOO_LARGE` | 5 ta so‘z, har biri 5–10, jami 30–40 |
| `INVALID_CHAR`, `BAD_APOSTROPHE` | faqat a–z va tutuq; raqam, kirill, bo‘shliq yo‘q |
| `REPEATED_CHAR_RUN`, `TOO_FEW_DISTINCT`, `DUPLICATE_WORD` | ≤2 takror, ≥3 xil harf, takrorlanmas |
| `NOT_IN_DICTIONARY`, `NOT_KIDS_APPROVED` | lug‘atda bor / bolalar to‘plamida |
| `BANNED_WORD` | obfuskatsiyaga chidamli filtr |
| **`SIMILAR_WORDS`** (yangi) | tahrir masofasi ≤ 1 (`daftar`/`dafter`) yoki biri ikkinchisining boshi (`kitob`/`kitoblar`) |
| **`NOT_AGE_APPROPRIATE`** (yangi) | so‘z yosh guruhiga mos emas |

Bu ustki to‘plam, shuning uchun bu yerdan o‘tgan to‘plam yadrodan ham o‘tadi (testda 1500 ta to‘plam × 3 guruhda tekshirilgan).

### Qora ro‘yxat (blocklist)

Qora ro‘yxat koddan alohida fayl. U moderatsiya qilingan manbadan to‘ldiriladi:

```json
{
  "format": "teztype-blocklist", "version": 1,
  "source": { "name": "Moderatsiya jamoasi 2027-01", "moderatedBy": "…", "updatedAt": "2027-01-15" },
  "entries": [
    { "term": "ahmoq", "match": "stem", "category": "insult", "severity": 1 },
    { "term": "…", "match": "substring", "category": "obscene", "severity": 3 },
    { "term": "…", "category": "insult", "severity": 1, "appliesTo": ["kids"] }
  ],
  "allow": ["…to‘qnashadigan to‘g‘ri so‘zlar…"]
}
```

- `match`: `exact` (faqat so‘zning o‘zi), `stem` (standart; o‘zak + qo‘shimchalar: *ahmoqlar*, *ahmoqona*), `substring` (so‘z ichida, faqat og‘ir o‘zaklar uchun). stem/substring uchun skelet kamida 3 harf bo‘lishi kerak.
- `category`: insult, obscene, hate, political, religious, violence, drugs, other (hujjat 3.2: haqoratli, odobsiz, siyosiy-diniy nizoli).
- `appliesTo`: faqat ma’lum yosh guruhlari uchun (masalan, yengil so‘zlar faqat bolalar rejimida).
- Sxema: `data/blocklist.schema.json`. Kodda: `validateBlocklistFile(json)`, `createModerator([PLACEHOLDER_BLOCKLIST, moderatsiyaFayli])`, `loadBlocklistFile(path)` (`/node`), `mergeBlocklists`.

**Obfuskatsiyaga chidamlilik.** Tekshirishdan oldin ikkala tomon «skelet»ga keltiriladi: NFKC (to‘liq kenglikdagi harflar) → diakritikalar olib tashlanadi → kichik harf → kirill harflari (transliteratsiya + ko‘rinishdosh variant: `р` → r/p) → leet (`0→o, 1→i/l, 3→e, 4→a, 5→s, 7→t, @→a, $→s…`) → tutuq, apostrof, nuqta, tire va bo‘shliqlar olib tashlanadi → `x→h`, `q→k` → takror harflar qisqartiriladi. Natijada `AXM0Q`, `a.h.m.o.q`, `ahmoooq`, `ah'moq`, `ахмоқ` hammasi `ahmoq` bilan bir xil bloklanadi. Qidiruv tezligi qora ro‘yxat hajmiga bog‘liq emas: so‘z prefikslari va qism-satrlari hash-jadvaldan qidiriladi.

> Kodda faqat **2 ta namunaviy** yozuv bor (`ahmoq`, `tentak`; yadrodagi `axmoq` x→h orqali qamraladi). Haqiqiy ro‘yxatni moderatsiya jamoasi alohida faylda yuritadi.

### v1.0: matn va identifikator moderatsiyasi

- `moderator.checkText(text, ageGroup)` — erkin matn (xona nomi, sarlavha): har bir token + butun satr skeleti.
- `moderator.checkIdentifier(nick, ageGroup)` — taxallus: camelCase, `_`, `-`, `.` bo‘laklari va ichiga yashirilgan
  ildizlar (skelet ≥ 5 belgi bo‘lsa). Leet, takror harflar, kirill, nol kenglikdagi belgi, yumshoq defis, apostrof variantlari
  testda (`test/moderation-audit.test.ts`); butun lug‘at bo‘yicha noto‘g‘ri bloklash 0.

### v1.0: imlo tekshiruvi (`orthographyIssues`)

oʻ/gʻ belgisi (U+02BB) va tutuq (U+02BC) chalkashligi: `okina_as_tutuq` (toʼg → toʻg), `tutuq_as_okina` (taʻlim → taʼlim),
`edge_apostrophe`, `double_apostrophe`, `mixed_script` (lotin+kirill), `ascii_substitute` (faqat ma’lumot). Import CLI
`⚠ imlo` qatorida sonini va namunalarini chiqaradi. `´` (U+00B4) apostrof variantlariga qo‘shildi (yadroda ham).

## 4. Balansli to‘plam va import

### `generateBalancedDeck(seed, options?)`

```ts
generateBalancedDeck(seed: number | string, {
  ageGroup?: 'kids' | 'teen' | 'pro',   // standart 'pro'
  lexicon?, config?, tags?, difficultyProfile?
}): BalancedDeck  // { seed, ageGroup, words, display, entries, lengths, total, difficulties, profileMatched, attempts, validation }
```

- **100% takrorlanadi**: bir xil seed, bir xil lug‘at va bir xil sozlama → aynan bir xil to‘plam (brauzer va serverda).
- **Har doim validatsiyadan o‘tadi**: qaytarishdan oldin `validateLifeWords` bilan tekshiriladi. Imkoni bo‘lmasa `DeckGenerationError` tashlanadi, noto‘g‘ri to‘plam hech qachon qaytmaydi.
- **Balans**: jami uzunlik 30–40 oralig‘idan seed bo‘yicha tanlanadi. Qiyinlik profili: kids `easy×2, medium×3`, teen `easy, medium×3, hard`, pro `easy, medium×2, hard×2`. O‘xshash so‘zlar bir to‘plamga tushmaydi.
- `number` va `string` seedlar farqlanadi (`1` ≠ `'1'`).

### Import CLI

```bash
npm run import -- kirish.txt chiqish.json --curated
npm run import -- korpus.txt qoshimcha.json chiqish.json --age teen --tags maktab --life \
                 --blocklist moderatsiya.json --merge mavjud.json
```

| Parametr | Ma’nosi |
|---|---|
| `--curated` | qo‘lda tekshirilgan to‘plam (`--age` berilmasa → `kids`) |
| `--age kids\|teen\|pro` | yosh guruhi (standart `pro`) |
| `--tags a,b` | teg qo‘shish |
| `--life` | faqat jon so‘zi bo‘la oladigan so‘zlar |
| `--min N --max N` | tugmalar bo‘yicha uzunlik (standart 2–24) |
| `--blocklist f.json` | moderatsiya fayli (bir necha marta berish mumkin) |
| `--no-default-blocklist` | ichki namunani o‘chirish |
| `--merge f.json` | mavjud lug‘at bilan birlashtirish |

- `.txt` satrma-satr **oqim** bilan o‘qiladi, shuning uchun katta korpus ham bo‘ladi (160 000 token ~1 s). `#` bilan boshlangan satrlar izoh hisoblanadi, BOM olib tashlanadi. Erkin matn ham bo‘ladi: tinish, tire va qo‘shtirnoqlar ajratiladi, `togʻ` dagi oxirgi apostrof esa saqlanadi.
- `.json`: `["so‘z", …]`, `[{ word, tags?, ageGroup?, curated?, difficulty? }]`, `{ words: […] }` yoki lug‘at fayli.
- Chiqish so‘z bo‘yicha tartiblangan, vaqt belgisisiz (deterministik, git diff uchun har yozuv alohida satrda). Yakunda statistika chiqadi: yangi, takror, rad etilganlar sababi bilan.
- Qurilgan paketda: `teztype-dict-import` (bin).

## Qabul qilingan qarorlar (o‘zgartirish mumkin)

1. **Yadroga bog‘liqlik yo‘q.** Normalizator nusxalangan va moslik testlari bilan qo‘riqlanadi. Yadroda normalizatsiya o‘zgarsa, `compat.test.ts` darhol yiqiladi. Yadro sozlamasi o‘zgartirilsa, `fromCoreConfig(coreConfig)` ishlatiladi.
2. **`displayWord` belgisi**: yadrodagi kabi `ʻ` (U+02BB, rasmiy o‘zbek belgisi). `‘` (U+2018) kerak bo‘lsa, faqat `toDisplay` ni o‘zgartirish yetadi, lekin yadro bilan birga o‘zgartirish kerak.
3. **`ng'` holati**: yadrodagi `splitUzbekLetters("qo'ng'iroq")` → `…'ng', "'"…` (lingvistik jihatdan `n` + `gʻ` bo‘lishi kerak). Harflar **soni** baribir bir xil chiqadi. Moslik uchun funksiya o‘zgartirilmadi. Aniq bo‘linish `segmentUzbekLetters` da, `measureText` shuni ishlatadi.
4. **Takroriy yozuvlar** birlashtirilganda teglar qo‘shiladi, yosh guruhining eng kichigi olinadi, `curated` esa biri rost bo‘lsa rost bo‘ladi.
5. **Filtrdagi `x→h`, `q→k`** o‘zbekcha yozuv xilma-xilligini qamraydi. Noto‘g‘ri blok bo‘lsa, so‘z `allow` ga qo‘shiladi.
6. **O‘xshashlik**: masofa ≤ 1 va prefiks. Sozlamada o‘chirish yoki kuchaytirish mumkin (`lifeWords.similarity`).
7. Joy nomlari (Toshkent, Samarqand…) lug‘atda kichik harf bilan turadi. Bular hujjatdagi «ruxsat etilgan nom/atama ro‘yxati».
