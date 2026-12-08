/**
 * QWERTY klaviatura modeli (hujjat 4.3): har bir tugmaning qatori va barmog‘i.
 * Tutuq/apostrof tugmasi o‘ng jimjiloq bilan bosiladi.
 */

export type Hand = 'left' | 'right';
/** L5 = chap jimjiloq … L2 = chap ko‘rsatkich, R2 = o‘ng ko‘rsatkich … R5 = o‘ng jimjiloq, T = bosh barmoq. */
export type Finger = 'L5' | 'L4' | 'L3' | 'L2' | 'R2' | 'R3' | 'R4' | 'R5' | 'T';
export type Row = 'number' | 'top' | 'home' | 'bottom' | 'space';

export interface KeyInfo {
  key: string;
  row: Row;
  finger: Finger;
  hand: Hand | 'both';
  /** Shift bilan bosiladimi (masalan, `!`, `?`, `:`). */
  shift: boolean;
}

const LAYOUT: ReadonlyArray<[Row, string, readonly Finger[]]> = [
  ['number', '1234567890-', ['L5', 'L4', 'L3', 'L2', 'L2', 'R2', 'R2', 'R3', 'R4', 'R5', 'R5']],
  ['top', 'qwertyuiop', ['L5', 'L4', 'L3', 'L2', 'L2', 'R2', 'R2', 'R3', 'R4', 'R5']],
  ['home', "asdfghjkl;'", ['L5', 'L4', 'L3', 'L2', 'L2', 'R2', 'R2', 'R3', 'R4', 'R5', 'R5']],
  ['bottom', 'zxcvbnm,./', ['L5', 'L4', 'L3', 'L2', 'L2', 'R2', 'R2', 'R3', 'R4', 'R5']],
];

/** Shift bilan bosiladigan belgilar → asosiy tugma. */
const SHIFTED: Readonly<Record<string, string>> = { '!': '1', '?': '/', ':': ';', '"': "'", '(': '9', ')': '0', _: '-' };

const KEYMAP: ReadonlyMap<string, KeyInfo> = (() => {
  const m = new Map<string, KeyInfo>();
  for (const [row, keys, fingers] of LAYOUT) {
    [...keys].forEach((key, i) => {
      const finger = fingers[i]!;
      m.set(key, { key, row, finger, hand: finger.startsWith('L') ? 'left' : 'right', shift: false });
    });
  }
  m.set(' ', { key: ' ', row: 'space', finger: 'T', hand: 'both', shift: false });
  for (const [ch, base] of Object.entries(SHIFTED)) {
    const b = m.get(base)!;
    m.set(ch, { ...b, key: ch, shift: true });
  }
  return m;
})();

/** Belgi uchun tugma ma’lumoti (kichik harfga keltirib). Noma’lum belgi — `undefined`. */
export function keyInfo(ch: string): KeyInfo | undefined {
  const lower = ch.toLowerCase();
  const info = KEYMAP.get(lower);
  if (!info) return undefined;
  return lower !== ch ? { ...info, key: ch, shift: true } : info;
}

export const HOME_ROW = 'asdfghjkl';
export const TOP_ROW = 'qwertyuiop';
export const BOTTOM_ROW = 'zxcvbnm';
