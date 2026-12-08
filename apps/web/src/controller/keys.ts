/**
 * Klaviatura hodisasini yozish kerakmi (AC-F1 / FX-05):
 *  - sintetik hodisalar (`isTrusted === false`) yozilmaydi;
 *  - tugmani bosib turish (`repeat === true`, OS auto-repeat) yozilmaydi — bola tugmani
 *    ushlab tursa «firibgar» bo‘lib qolmasin. Server ham AC-F2 bo‘yicha filtrlaydi.
 */
export function shouldRecordKey(e: Pick<KeyboardEvent, 'isTrusted' | 'repeat'>): boolean {
  return e.isTrusted && !e.repeat;
}

/**
 * Klaviatura kirill (rus/o‘zbek kirill) tartibida qolib ketganmi. O‘zbekistonda eng
 * ko‘p uchraydigan muammo: foydalanuvchi lotin matnini rus tartibida yozadi va har
 * bir bosish «xato» bo‘lib ketadi (raqobatchilarda «tugma qabul qilinmadi» shikoyati).
 * Bunday tugmalar xato hisoblanmaydi — e’tiborsiz qoldirilib, ogohlantirish ko‘rsatiladi.
 */
export function isWrongLayoutKey(key: string): boolean {
  return [...key].length === 1 && /[Ѐ-ӿ]/.test(key);
}
