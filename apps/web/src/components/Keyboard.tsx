/**
 * Virtual klaviatura: QWERTY, barmoqlar rangida; keyingi tugma yoritiladi,
 * oxirgi bosish to‘g‘ri/xato bo‘lsa — yashil/qizil. «Yashirish» tugmasi bor
 * (sozlama profilda saqlanadi). oʻ/gʻ uchun tutuq tugmasi (') — o‘ng jimjiloq.
 */

import { keyInfo, type Finger } from '@teztype/dictionary';

const ROWS: readonly string[] = ['qwertyuiop', "asdfghjkl;'", 'zxcvbnm,./'];

export const FINGER_NAMES: Record<Finger, string> = {
  L5: 'chap jimjiloq',
  L4: 'chap nomsiz',
  L3: 'chap oʻrta',
  L2: 'chap koʻrsatkich',
  R2: 'oʻng koʻrsatkich',
  R3: 'oʻng oʻrta',
  R4: 'oʻng nomsiz',
  R5: 'oʻng jimjiloq',
  T: 'bosh barmoq',
};

export interface KeyboardProps {
  /** Keyingi bosiladigan belgi (kanonik). */
  next?: string | undefined;
  lastOk?: boolean | null;
  kids?: boolean;
  visible: boolean;
  onToggle: (visible: boolean) => void;
}

function label(k: string): string {
  return k === "'" ? 'ʻ' : k.toUpperCase();
}

export function Keyboard({ next, lastOk = null, kids = false, visible, onToggle }: KeyboardProps) {
  const info = next !== undefined ? keyInfo(next) : undefined;
  const nextBase = info ? (info.key === ' ' ? ' ' : info.key.toLowerCase()) : undefined;
  if (!visible) {
    return (
      <div className="kb-hidden">
        <button type="button" className="link" onClick={() => onToggle(true)}>
          Klaviaturani koʻrsatish
        </button>
      </div>
    );
  }
  return (
    <div className={`keyboard${kids ? ' keyboard--kids' : ''}${lastOk === false ? ' keyboard--miss' : ''}`} aria-label="Virtual klaviatura">
      {ROWS.map((row, r) => (
        <div className={`kb-row kb-row-${r}`} key={row}>
          {[...row].map((k) => {
            const f = keyInfo(k)?.finger ?? 'T';
            const active = nextBase === k;
            return (
              <span key={k} className={`key finger-${f}${active ? ' key--next' : ''}${'fj'.includes(k) ? ' key--home' : ''}`} data-key={k} title={FINGER_NAMES[f]}>
                {label(k)}
              </span>
            );
          })}
        </div>
      ))}
      <div className="kb-row">
        <span className={`key key--space finger-T${nextBase === ' ' ? ' key--next' : ''}`} data-key=" ">
          boʻshliq
        </span>
      </div>
      <div className="kb-foot">
        <span className="kb-hint">{info ? `${info.shift ? 'Shift + ' : ''}${label(nextBase ?? '')} — ${FINGER_NAMES[info.finger]}` : ' '}</span>
        <button type="button" className="link" onClick={() => onToggle(false)}>
          Yashirish
        </button>
      </div>
    </div>
  );
}
