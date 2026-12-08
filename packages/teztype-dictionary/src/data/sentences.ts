/**
 * 8- va 9-bosqich (gaplar, tinish belgilari, tezkor musobaqa matnlari) uchun
 * boshlang‘ich to‘plam. Matnlar kanonik apostrof (') bilan yoziladi; ekranda
 * `toDisplay` oʻ/gʻ/ʼ ga aylantiradi. Bosh harflar saqlanadi.
 */

import type { AgeGroup } from '../config.js';

export interface SeedText {
  text: string;
  /** Mos keladigan eng kichik yosh guruhi. */
  ageGroup: AgeGroup;
  tags?: string[];
}

export const SEED_SENTENCES: readonly SeedText[] = Object.freeze([
  { text: 'Bugun havo juda iliq va quyoshli.', ageGroup: 'kids', tags: ['tabiat'] },
  { text: "Men har kuni kitob o'qiyman.", ageGroup: 'kids', tags: ['maktab'] },
  { text: "Bog'da chiroyli gullar ochildi.", ageGroup: 'kids', tags: ['tabiat'] },
  { text: "Do'stim bilan futbol o'ynadik.", ageGroup: 'kids', tags: ['sport'] },
  { text: 'Onam mazali palov pishirdi.', ageGroup: 'kids', tags: ['oila', 'ovqat'] },
  { text: "Osmonda kamalak paydo bo'ldi!", ageGroup: 'kids', tags: ['tabiat'] },
  { text: "Kapalak gulga qo'ndi.", ageGroup: 'kids', tags: ['hayvonlar'] },
  { text: 'Biz maktabga birga boramiz.', ageGroup: 'kids', tags: ['maktab'] },
  { text: 'Qushlar daraxtda sayrayapti.', ageGroup: 'kids', tags: ['hayvonlar'] },
  { text: "Bahorda o'rik gullaydi.", ageGroup: 'kids', tags: ['tabiat'] },
  { text: 'Ustozimiz bizga yangi ertak aytib berdi.', ageGroup: 'kids', tags: ['maktab'] },
  { text: 'Kichkina quyon sabzi yeyapti.', ageGroup: 'kids', tags: ['hayvonlar'] },
  { text: 'Sen qaysi rangni yaxshi ko\'rasan?', ageGroup: 'kids', tags: ['ranglar'] },
  { text: "Tez yozish uchun barmoqlar to'g'ri joyda turishi kerak.", ageGroup: 'teen', tags: ['mashq'] },
  { text: "Har bir xato so'zni boshidan yozishga majbur qiladi.", ageGroup: 'teen', tags: ['mashq'] },
  { text: 'Mashq qilgan sari tezlik va aniqlik oshib boradi.', ageGroup: 'teen', tags: ['mashq'] },
  { text: "Klaviaturaga qaramasdan yozishni o'rganing!", ageGroup: 'teen', tags: ['mashq'] },
  { text: "Siz bugun nechta so'zni xatosiz yozdingiz?", ageGroup: 'teen', tags: ['mashq'] },
  { text: "Toshkent O'zbekistonning poytaxti hisoblanadi.", ageGroup: 'teen', tags: ['vatan'] },
  { text: 'Samarqand, Buxoro va Xiva qadimiy shaharlardir.', ageGroup: 'teen', tags: ['vatan', 'tarix'] },
  { text: "Kitob insonning eng yaqin do'sti.", ageGroup: 'teen', tags: ['maktab'] },
  { text: 'Ilm olish, mehnat qilish va sabr qilish muvaffaqiyat kalitidir.', ageGroup: 'pro', tags: ['hikmat'] },
  { text: "Vaqt: g'alabaning eng muhim sharti; uni behuda o'tkazmang.", ageGroup: 'pro', tags: ['hikmat'] },
  { text: "Ma'lumotlarni tahlil qilish - zamonaviy kasblarning asosi.", ageGroup: 'pro', tags: ['texnologiya'] },
]);

export const SEED_TEXTS: readonly SeedText[] = Object.freeze([
  {
    text: "Bahor keldi. Daraxtlar gulladi, qushlar sayray boshladi. Bolalar hovlida quvnoq o'ynashmoqda. Hamma yangi kunni xursandchilik bilan kutib oldi.",
    ageGroup: 'kids',
    tags: ['tabiat'],
  },
  {
    text: "Kichkina olmaxon o'rmonda yashaydi. U kuzda yong'oq yig'adi va qishga tayyorlanadi. Olmaxonning do'stlari ko'p: quyon, kirpi va bulbul.",
    ageGroup: 'kids',
    tags: ['hayvonlar'],
  },
  {
    text: "O'zbekiston qadimiy va boy tarixga ega mamlakat. Samarqand, Buxoro va Xiva shaharlaridagi me'moriy obidalar butun dunyoga mashhur. Har yili bu yerga minglab sayyohlar keladi.",
    ageGroup: 'teen',
    tags: ['vatan', 'tarix'],
  },
  {
    text: "Klaviaturada tez yozish ko'nikmasi bugungi kunda juda muhim. Barmoqlar asosiy qatorda turadi, ko'zlar esa ekranga qaraydi. Har kuni o'n besh daqiqa mashq qilsangiz, bir oyda natijangiz sezilarli darajada oshadi.",
    ageGroup: 'teen',
    tags: ['mashq'],
  },
  {
    text: "Muvaffaqiyat bir kunda kelmaydi. U har kungi kichik qadamlar, sabr va intizom natijasidir. Maqsadingizni aniq belgilang, rejangizga amal qiling va xatolardan qo'rqmang: har bir xato yangi tajriba.",
    ageGroup: 'pro',
    tags: ['hikmat'],
  },
]);
