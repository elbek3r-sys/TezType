import { useEffect, useState } from 'react';
import { breakRemainingMs } from '../controller/breaks';
import { useApp } from '../store';

/** FX-10: bolalar uchun 60 soniyalik «Ko‘zlaringizga dam bering» ekrani (jang/dars tugagach). */
export function BreakOverlay() {
  const session = useApp((s) => s.playSession);
  const [now, setNow] = useState(() => Date.now());
  const left = breakRemainingMs(session, now);

  useEffect(() => {
    if (session.breakUntil === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [session.breakUntil]);

  if (left <= 0) return null;
  return (
    <div className="break-overlay" role="dialog" aria-modal="true" aria-labelledby="break-title">
      <div className="break-card">
        <h2 id="break-title">Koʻzlaringizga dam bering</h2>
        <p>Siz 20 daqiqa toʻxtovsiz oʻynadingiz. Uzoqqa qarang, qoʻllaringizni silkiting va bir oz choʻziling.</p>
        <p className="break-timer" aria-live="polite">{Math.ceil(left / 1000)} soniya</p>
      </div>
    </div>
  );
}
