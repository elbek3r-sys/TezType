import { useEffect, useState } from 'react';
import { isWrongLayoutKey } from '../controller/keys';

/**
 * Kirill tartibida yozilsa — doimiy banner; lotin harfi bosilganda yo‘qoladi.
 * Yozish ekranlari (dars, test, jang) ichida ko‘rsatiladi.
 */
export function LayoutWarning() {
  const [wrong, setWrong] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ([...e.key].length !== 1 || e.key === ' ') return;
      setWrong(isWrongLayoutKey(e.key));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!wrong) return null;
  return (
    <p className="warn layout-warn" role="alert">
      Klaviatura kirill tartibida. Lotin (EN yoki UZ-Latin) tartibiga oʻting — masalan, <kbd>Alt</kbd>+<kbd>Shift</kbd> yoki <kbd>Win</kbd>+<kbd>Space</kbd>. Bu bosishlar xato hisoblanmadi.
    </p>
  );
}
