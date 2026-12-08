import { useEffect } from 'react';
import { Keyboard } from '../components/Keyboard';
import { LayoutWarning } from '../components/LayoutWarning';
import { STAGES } from '@teztype/dictionary';
import { drillResult, progress } from '../controller/drill';
import { isWrongLayoutKey, shouldRecordKey } from '../controller/keys';
import { getAppStore, useApp } from '../store';

export function Lesson() {
  const drill = useApp((s) => s.drill);
  const result = useApp((s) => s.drillResult);
  const profile = useApp((s) => s.profile)!;
  const lessonKey = useApp((s) => s.lessonKey);
  const exitLesson = useApp((s) => s.exitLesson);
  const startLesson = useApp((s) => s.startLesson);
  const setShowKeyboard = useApp((s) => s.setShowKeyboard);
  const showToast = useApp((s) => s.showToast);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') return exitLesson();
      // Tez qayta boshlash (Monkeytype kabi): Tab har doim, Enter — natijadan keyin.
      const st = getAppStore().getState();
      const free = document.activeElement === document.body || document.activeElement === null;
      if ((e.key === 'Tab' && free) || (e.key === 'Enter' && free && st.drillResult)) {
        e.preventDefault();
        if (st.drill) startLesson(st.drill.stage);
        return;
      }
      if ([...e.key].length !== 1) return;
      e.preventDefault();
      if (!shouldRecordKey(e) || isWrongLayoutKey(e.key)) return;
      lessonKey(e.key, e.timeStamp);
    };
    const onPaste = (e: Event) => {
      e.preventDefault();
      showToast('Matn joylashtirish (paste) darsda ishlamaydi.');
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    window.addEventListener('drop', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('drop', onPaste);
    };
  }, [lessonKey, exitLesson, showToast, startLesson]);

  if (!drill) return null;
  const live = drillResult(drill, performance.now());
  return (
    <div className="card">
      <div className="row between">
        <h2>
          {drill.stage}-dars: {drill.exercise.title}
        </h2>
        <button type="button" className="link" onClick={exitLesson}>
          Darslarga qaytish
        </button>
      </div>
      <div className="progress">
        <div style={{ width: `${Math.round(progress(drill) * 100)}%` }} />
      </div>
      <LayoutWarning />
      {/* Har belgi o‘zgarishini ekran o‘quvchiga o‘qitmaslik uchun aria-live faqat natijada. */}
      <p className={`drill-text${profile.shell === 'kids' ? ' drill-text--kids' : ''}`} aria-label={`Matn: ${drill.display.join('')}`}>
        {drill.display.map((ch, i) => (
          <span key={i} className={i < drill.pos ? (drill.missed[i] ? 'ch ch--fixed' : 'ch ch--ok') : i === drill.pos ? `ch ch--cursor${drill.lastKeyOk === false ? ' ch--err' : ''}` : 'ch'}>
            {ch === ' ' ? ' ' : ch}
          </span>
        ))}
      </p>
      <p className="hint keys-hint">
        <kbd>Tab</kbd> — qayta boshlash · <kbd>Esc</kbd> — chiqish
      </p>
      <div className="row stats-line">
        <span>WPM: {live.wpm.toFixed(0)}</span>
        <span>Aniqlik: {drill.keystrokes ? live.accuracy.toFixed(1) : '—'}%</span>
        <span>Xatolar: {drill.errors}</span>
      </div>
      {result ? (
        <div className={`result ${result.passed ? 'result--ok' : 'result--fail'}`} role="status" aria-live="polite">
          <h3>{result.passed ? `Barakalla! ${'★'.repeat(result.stars)}` : 'Yana bir bor urinib koʻring'}</h3>
          <p>
            {result.wpm.toFixed(1)} WPM · aniqlik {result.accuracy.toFixed(1)}% · {(result.durationMs / 1000).toFixed(0)} s
          </p>
          {!result.passed && (
            <p className="hint">
              Shart: aniqlik ≥ {STAGES[drill.stage].pass.minAccuracy}%{STAGES[drill.stage].pass.minWpm ? `, ≥ ${STAGES[drill.stage].pass.minWpm} WPM` : ''}.{' '}
              {result.accuracy < STAGES[drill.stage].pass.minAccuracy ? 'Avval aniqlikka eʼtibor bering — tezlik keyin oʻzi keladi.' : 'Aniqlik yaxshi, endi biroz tezroq yozib koʻring.'}
            </p>
          )}
          <div className="row">
            <button type="button" className="primary" onClick={() => startLesson(drill.stage)}>
              Qayta <kbd>Enter</kbd>
            </button>
            {result.passed && drill.stage < 9 && (
              <button type="button" onClick={() => startLesson((drill.stage + 1) as typeof drill.stage)}>
                Keyingi dars
              </button>
            )}
          </div>
        </div>
      ) : (
        <Keyboard next={drill.target[drill.pos]} lastOk={drill.lastKeyOk} kids={profile.shell === 'kids'} visible={profile.settings.showKeyboard} onToggle={setShowKeyboard} />
      )}
    </div>
  );
}
