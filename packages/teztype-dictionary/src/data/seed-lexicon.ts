/**
 * Boshlang‘ich lug‘at (qo‘lda tanlangan). Kanonik apostrof (') bilan yoziladi;
 * `displayWord`, uzunlik, tugmalar soni va qiyinlik avtomatik hisoblanadi.
 *
 * - `ageGroup` — so‘z mos keladigan ENG KICHIK yosh guruhi (kids < teen < pro).
 * - `curated: true` — inson tomonidan tanlangan. Bolalar to‘plami =
 *   curated && ageGroup === 'kids'.
 * - Bir so‘z bir nechta guruhda bo‘lsa, teglar birlashadi, yosh guruhi —
 *   eng kichigi olinadi.
 *
 * Katta lug‘at import CLI orqali qo‘shiladi (README → «Import»).
 */

import type { AgeGroup } from '../config.js';

export interface SeedGroup {
  tags: string[];
  ageGroup: AgeGroup;
  curated: boolean;
  /** Bo‘shliq bilan ajratilgan kanonik so‘zlar. */
  words: string;
}

export const SEED_GROUPS: readonly SeedGroup[] = Object.freeze([
  // ---------------------------------------------------------------- kids
  {
    tags: ['hayvonlar'], ageGroup: 'kids', curated: true,
    words: `quyon kapalak chumoli olmaxon bulbul kabutar lochin burgut toychoq qo'zichoq kuchukcha mushuk
      sigir echki tovuq xo'roz o'rdak g'oz ayiq tulki fil zebra jirafa sher yo'lbars kiyik delfin baliq
      qaldirg'och laylak tustovuq qumursqa asalari ninachi chigirtka toshbaqa timsoh tuyaqush maymun qunduz
      kirpi to'tiqush tovus oqqush ot tuya arslon bo'taloq buzoq jo'ja chumchuq bedana qirg'ovul pingvin kenguru`,
  },
  {
    tags: ['mevalar'], ageGroup: 'kids', curated: true,
    words: `olma nok uzum anor gilos olcha o'rik shaftoli tarvuz qovun anjir behi xurmo limon apelsin banan
      mandarin qulupnay malina yong'oq bodom pista tut jiyda ananas kivi`,
  },
  {
    tags: ['sabzavotlar'], ageGroup: 'kids', curated: true,
    words: `sabzi piyoz kartoshka karam bodring pomidor qalampir sholg'om lavlagi oshqovoq rediska sarimsoq
      ismaloq no'xat loviya makkajo'xori baqlajon qovoq turp`,
  },
  {
    tags: ['maktab'], ageGroup: 'kids', curated: true,
    words: `kitob qalam daftar maktab sinf doska chizg'ich o'chirg'ich sumka ruchka parta alifbo harf raqam
      o'quvchi o'qituvchi ustoz dars kutubxona bilim savod mashq imtihon javob savol she'r ertak hikoya rasm
      bo'yoq qaychi globus xarita lug'at sahifa jumla qalamdon kundalik tanaffus sinfdosh`,
  },
  {
    tags: ['tabiat'], ageGroup: 'kids', curated: true,
    words: `quyosh oy yulduz osmon bulut yomg'ir qor shamol kamalak daryo dengiz ko'l tog' o'rmon daraxt gul
      chinor terak bahor yoz kuz qish tong shafaq buloq sharshara vodiy dala bog' gulzor maysa barg lola
      atirgul chuchmoma binafsha yaproq tabiat sayyora koinot oydin shabada irmoq ummon orol cho'l qoya jala`,
  },
  {
    tags: ['oila'], ageGroup: 'kids', curated: true,
    words: `ona ota buvi bobo opa aka uka singil oila farzand nevara amaki xola tog'a amma onajon buvijon bobojon`,
  },
  {
    tags: ['sport', "o'yin"], ageGroup: 'kids', curated: true,
    words: `futbol voleybol basketbol shaxmat shashka suzish yugurish sakrash o'yinchoq koptok varrak arg'imchoq
      velosiped kurash sport g'alaba medal chempion jamoa do'stlik do'st o'yin musobaqa tennis gimnastika sportchi`,
  },
  {
    tags: ['transport'], ageGroup: 'kids', curated: true,
    words: `mashina avtobus poyezd samolyot kema qayiq tramvay metro raketa vertolyot mototsikl taksi traktor kosmonavt`,
  },
  {
    tags: ['uy'], ageGroup: 'kids', curated: true,
    words: `uy eshik deraza xona oshxona stol stul karavot gilam chiroq soat oyna ko'zgu choynak piyola qoshiq
      likopcha yostiq ko'rpa javon devor tom hovli televizor muzlatkich kalit zinapoya ayvon`,
  },
  {
    tags: ['ovqat'], ageGroup: 'kids', curated: true,
    words: `non osh palov somsa manti lag'mon sho'rva choy sut qatiq pishloq sariyog' asal murabbo shirinlik tort
      pechenye qand shakar guruch un chuchvara qaymoq kulcha patir holva navvot sharbat muzqaymoq tuxum go'sht`,
  },
  {
    tags: ['ranglar'], ageGroup: 'kids', curated: true,
    words: `qizil sariq yashil ko'k oq qora pushti jigarrang havorang kulrang zangori moviy binafsharang rang rangli`,
  },
  {
    tags: ['sifatlar'], ageGroup: 'kids', curated: true,
    words: `quvnoq mehribon aqlli chaqqon kuchli jasur xushchaqchaq odobli tirishqoq chiroyli shirin yorug' iliq toza
      ozoda saxiy dono botir rostgo'y mard samimiy ziyrak epchil kamtar mehnatkash xushmuomala`,
  },
  {
    tags: ['qadriyatlar'], ageGroup: 'kids', curated: true,
    words: `mehr quvonch baxt tinchlik vatan ezgulik yaxshilik sabr odob hurmat muhabbat g'urur umid orzu shodlik
      bayram sovg'a tabassum kulgi mehribonlik salomatlik sog'lik navro'z yordam`,
  },
  {
    tags: ['harakat'], ageGroup: 'kids', curated: true,
    words: `o'qish yozish chizish kuylash o'ynash sanash o'rganish tinglash gapirish ishlash`,
  },
  {
    tags: ['texnologiya'], ageGroup: 'kids', curated: true,
    words: `kompyuter klaviatura telefon robot kamera ekran tugma`,
  },
  {
    tags: ['arena', 'ertak'], ageGroup: 'kids', curated: true,
    words: `qahramon xazina sehrgar oltin kumush tulpor malika shahzoda afsona sarguzasht g'olib bayroq toj qirol
      mo'jiza dovyurak g'ayrat tezlik`,
  },
  {
    tags: ['kasblar'], ageGroup: 'kids', curated: true,
    words: `shifokor muhandis haydovchi oshpaz dehqon bog'bon quruvchi rassom shoir yozuvchi sotuvchi uchuvchi
      tikuvchi temirchi duradgor hamshira sartarosh olim jurnalist tarjimon murabbiy dizayner arxitektor
      musiqachi bastakor`,
  },
  {
    tags: ['joylar'], ageGroup: 'kids', curated: true,
    words: `shahar qishloq ko'cha bozor do'kon bekat ko'prik minora saroy muzey teatr shifoxona mahalla stadion
      kinoteatr aeroport vokzal dorixona nonvoyxona`,
  },
  {
    tags: ['joy-nomlari'], ageGroup: 'kids', curated: true,
    words: `toshkent samarqand buxoro xiva andijon namangan farg'ona qo'qon termiz navoiy jizzax guliston nukus
      qarshi urganch o'zbekiston`,
  },
  {
    tags: ['tutuq'], ageGroup: 'kids', curated: true,
    words: `ta'til san'at mo'jiza ma'no ta'm a'lo qal'a sur'at iste'dod`,
  },
  {
    tags: ['asosiy-qator'], ageGroup: 'kids', curated: true,
    words: `asal dala aka sadaf shakl gala jala`,
  },
  // ---------------------------------------------------------------- teen
  {
    tags: ['texnologiya'], ageGroup: 'teen', curated: true,
    words: `sichqoncha monitor internet dastur dasturchi planshet printer server parol ilova algoritm ma'lumot
      tarmoq sayt noutbuk protsessor xotira fayl papka brauzer batareya simsiz raqamli elektron texnologiya
      dasturlash`,
  },
  {
    tags: ['arena'], ageGroup: 'teen', curated: true,
    words: `qilich qalqon jangchi himoya hujum tiklash zirh kamon nayza jasorat maydon qo'rg'on darvoza lashkar
      sarkarda pahlavon raqib zafar shijoat kuch chaqqonlik nishon jang arena sehr ajdar matonat chempionat
      turnir reyting himoyachi hujumchi temir`,
  },
  {
    tags: ['tutuq'], ageGroup: 'teen', curated: true,
    words: `she'riyat ma'rifat jur'at e'lon e'tibor an'ana mas'uliyat ta'lim`,
  },
  {
    tags: ['asosiy-qator'], ageGroup: 'teen', curated: true,
    words: `kasal salla kassa dalda fasl saf hal falak hassa`,
  },
  {
    tags: ['kasblar'], ageGroup: 'teen', curated: true,
    words: `hakam`,
  },
  // ---------------------------------------------------------------- pro
  {
    tags: ['tushunchalar'], ageGroup: 'pro', curated: true,
    words: `mamlakat mustaqillik tarix madaniyat adabiyot iqtisod tadbirkor mehnat muvaffaqiyat tajriba tafakkur
      ijod ixtiro kashfiyot taraqqiyot tashabbus intizom maqsad natija imkoniyat zakovat ishonch burch qadriyat
      jamiyat fan ilm ma'naviyat falsafa huquq qonun iqtisodiyot boshqaruv strategiya loyiha hamkorlik barqaror
      samaradorlik mulohaza tahlil muloqot taqdimot hisobot kelishuv nazariya tadqiqot mezon sifat omad`,
  },
  {
    tags: ['asosiy-qator'], ageGroup: 'pro', curated: true,
    words: `jadal ahd hafsala halak`,
  },
]);
