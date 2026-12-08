/**
 * Klaviatura hodisasini yozish kerakmi (AC-F1 / FX-05):
 *  - sintetik hodisalar (`isTrusted === false`) yozilmaydi;
 *  - tugmani bosib turish (`repeat === true`, OS auto-repeat) yozilmaydi — bola tugmani
 *    ushlab tursa «firibgar» bo‘lib qolmasin. Server ham AC-F2 bo‘yicha filtrlaydi.
 */
export function shouldRecordKey(e: Pick<KeyboardEvent, 'isTrusted' | 'repeat'>): boolean {
  return e.isTrusted && !e.repeat;
}
