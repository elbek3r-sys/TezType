import { randomInt } from 'node:crypto';
import { getDefaultLexicon } from '@teztype/dictionary';

const ADJ = ['Tez', 'Chaqqon', 'Dovyurak', 'Quvnoq', 'Aqlli', 'Zukko', 'Yorqin', 'Mard', 'Epchil', 'Shijoatli'];
const NOUN = ['Burgut', 'Sher', 'Lochin', 'Bars', 'Tulki', 'Delfin', 'Ohu', 'Qoplon', 'Yulduz', 'Shamol'];

/** Bolalar uchun taxallus generatori (hujjat 7.2): «Tez Burgut 42». Shaxsiy ism so‘ralmaydi. */
export function generateKidNickname(): string {
  return `${ADJ[randomInt(ADJ.length)]}${NOUN[randomInt(NOUN.length)]}${randomInt(10, 100)}`;
}

const NICK_RE = /^[A-Za-z0-9_\-ʻʼ'‘’]{3,20}$/u;

/** Taxallus formati + qora ro‘yxat (obfuskatsiyaga chidamli moderator). `null` — yaroqli. */
export function nicknameProblem(nick: string, ageGroup: 'kids' | 'teen' | 'pro'): string | null {
  if (!NICK_RE.test(nick)) return 'Taxallus 3–20 belgi: lotin harflari, raqam, _ yoki - boʻlishi kerak.';
  if (/\d{5,}/.test(nick)) return 'Taxallusda telefon raqamiga oʻxshash raqamlar boʻlmasin.';
  const moderator = getDefaultLexicon().moderator;
  // checkIdentifier: camelCase/_/- bo‘laklari va ichiga yashirilgan o‘zak («SuperAhmoq») ham tekshiriladi.
  if (moderator.checkIdentifier(nick, ageGroup).blocked) return 'Bu taxallus ruxsat etilmagan.';
  return null;
}

/**
 * Boshqalarga ko‘rinadigan erkin matn (xona nomi, vazifa sarlavhasi). Bolalar ham ko‘rishi mumkin,
 * shuning uchun eng qat’iy (kids) daraja; har bir so‘z alohida tekshiriladi. Telefon raqami/havola taqiqlanadi
 * (erkin chat va tashqi aloqa kanali bo‘lib qolmasin).
 */
export function publicTextProblem(text: string): string | null {
  if (/\d{5,}/.test(text.replace(/[\s\-()+.]/g, ''))) return 'Matnda telefon raqamiga oʻxshash raqamlar boʻlmasin.';
  if (/(https?:\/\/|www\.|\.(uz|com|ru|org|net)\b|t\.me|@[a-z0-9_]{3,})/i.test(text)) return 'Matnda havola yoki aloqa maʼlumoti boʻlmasin.';
  if (getDefaultLexicon().moderator.checkText(text, 'kids').blocked) return 'Bu matn ruxsat etilmagan.';
  return null;
}
