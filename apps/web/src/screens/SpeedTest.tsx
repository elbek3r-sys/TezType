import { useEffect, useState } from 'react';
import { LayoutWarning } from '../components/LayoutWarning';
import { isWrongLayoutKey, shouldRecordKey } from '../controller/keys';
import { modeKey, modeLabel, TIME_OPTIONS, timeLeftMs, WORD_OPTIONS, wordView, type TestMode, type TestResult } from '../controller/speedtest';
import { getAppStore, useApp } from '../store';

/** Bir vaqtda ko‘rinadigan so‘zlar (Monkeytype kabi 3 qator atrofida). */
const WINDOW_BEFORE = 6;
const WINDOW_AFTER = 30;

export function SpeedTest() {
  const test = useApp((s) => s.test);
  const result = useApp((s) => s.testResult);
  const prefs = useApp((s) => s.testPrefs);
  const profile = useApp((s) => s.profile)!;
  const startTest = useApp((s) => s.startTest);
  const testKey = useApp((s) => s.testKey);
  const testBackspace = useApp((s) => s.testBackspace);
  const testTick = useApp((s) => s.testTick);
  const exitTest = useApp((s) => s.exitTest);
  const showToast = useApp((s) => s.showToast);
  const [, setFrame] = useState(0);

  // Taymer: vaqt rejimini yakunlash va jonli ko‘rsatkichlarni yangilash.
  useEffect(() => {
    const id = window.setInterval(() => {
      testTick();
      setFrame((f) => f + 1);
    }, 200);
    return () => window.clearInterval(id);
  }, [testTick]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return exitTest();
      // Tab faqat fokus hech bir tugmada bo‘lmaganda qayta boshlaydi (klaviatura navigatsiyasi buzilmasin).
      const free = document.activeElement === document.body || document.activeElement === null;
      if ((e.key === 'Tab' && free) || (e.key === 'Enter' && free && getAppStore().getState().testResult)) {
        e.preventDefault();
        return startTest();
      }
      if (e.metaKey) return;
      if (e.key === 'Backspace') {
        e.preventDefault();
        return testBackspace(e.ctrlKey || e.altKey);
      }
      if (e.ctrlKey || e.altKey || [...e.key].length !== 1) return;
      e.preventDefault();
      if (!shouldRecordKey(e) || isWrongLayoutKey(e.key)) return;
      testKey(e.key, e.timeStamp);
    };
    const onPaste = (e: Event) => {
      e.preventDefault();
      showToast('Matn joylashtirish (paste) testda ishlamaydi.');
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    window.addEventListener('drop', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('drop', onPaste);
    };
  }, [testKey, testBackspace, startTest, exitTest, showToast]);

  if (!test) return null;
  const now = performance.now();
  const left = timeLeftMs(test, now);
  const elapsedMin = test.startedAtMs === null ? 0 : (now - test.startedAtMs) / 60_000;
  const liveWpm = elapsedMin > 0 ? test.correctChars / 5 / elapsedMin : 0;
  const best = profile.stats.testBest[modeKey(test.mode, test.source)];
  const from = Math.max(0, test.wordIdx - WINDOW_BEFORE);
  const to = Math.min(test.words.length, test.wordIdx + WINDOW_AFTER);
  const blur = () => (document.activeElement as HTMLElement | null)?.blur?.();
  const setMode = (mode: TestMode) => {
    blur();
    startTest({ mode });
  };
  const isMode = (m: TestMode) => modeKey(m) === modeKey(prefs.mode);

  return (
    <div className="card speedtest">
      <div className="row between">
        <h2>Tezlik testi</h2>
        <button type="button" className="link" onClick={exitTest}>
          Chiqish
        </button>
      </div>

      <div className="test-modes" role="group" aria-label="Test rejimi">
        {TIME_OPTIONS.map((sec) => {
          const m: TestMode = { kind: 'time', seconds: sec };
          return (
            <button type="button" key={`t${sec}`} className={isMode(m) ? 'chip chip--on' : 'chip'} aria-pressed={isMode(m)} onClick={() => setMode(m)}>
              {sec} s
            </button>
          );
        })}
        <span className="sep" aria-hidden="true" />
        {WORD_OPTIONS.map((n) => {
          const m: TestMode = { kind: 'words', count: n };
          return (
            <button type="button" key={`w${n}`} className={isMode(m) ? 'chip chip--on' : 'chip'} aria-pressed={isMode(m)} onClick={() => setMode(m)}>
              {n} soʻz
            </button>
          );
        })}
        <span className="sep" aria-hidden="true" />
        <button
          type="button"
          className={prefs.source === 'weak' ? 'chip chip--on' : 'chip'}
          aria-pressed={prefs.source === 'weak'}
          title="Eng koʻp xato qilgan harflaringiz bor soʻzlar"
          onClick={() => {
            blur();
            startTest({ source: prefs.source === 'weak' ? 'common' : 'weak' });
          }}
        >
          Zaif harflar
        </button>
      </div>
      {test.source === 'weak' && test.focusKeys.length > 0 && (
        <p className="hint">
          Mashq harflari:{' '}
          {test.focusKeys.map((k) => (
            <kbd key={k}>{k === "'" ? 'ʻ' : k.toUpperCase()}</kbd>
          ))}
        </p>
      )}

      {result ? (
        <TestResultView
          result={result}
          onRestart={() => {
            blur();
            startTest();
          }}
          onWeak={() => {
            blur();
            startTest({ source: 'weak' });
          }}
        />
      ) : (
        <>
          <div className="row stats-line test-live" aria-hidden="true">
            <span className="big-num">{left !== null ? Math.ceil(left / 1000) : `${test.wordIdx}/${test.words.length}`}</span>
            <span>{test.startedAtMs === null ? 'Yozishni boshlang — taymer birinchi tugmadan yonadi' : `${liveWpm.toFixed(0)} WPM`}</span>
            {best !== undefined && <span>Rekord: {best} WPM</span>}
          </div>
          <LayoutWarning />
          <div className={`test-words${profile.shell === 'kids' ? ' test-words--kids' : ''}`} aria-label="Yoziladigan soʻzlar">
            {test.displayWords.slice(from, to).map((_, j) => {
              const i = from + j;
              const cls = i < test.wordIdx ? (test.done[i]?.correct ? 'w w--ok' : 'w w--bad') : i === test.wordIdx ? 'w w--cur' : 'w';
              const chars = wordView(test, i);
              return (
                <span key={i} className={cls}>
                  {chars.map((c, k) => (
                    <span key={k} className={`c c--${c.state}${i === test.wordIdx && k === test.input.length ? ' c--caret' : ''}`}>
                      {c.ch}
                    </span>
                  ))}
                  {i === test.wordIdx && test.input.length >= chars.length && <span className="c c--caret c--end"> </span>}
                </span>
              );
            })}
          </div>
          <p className="hint keys-hint">
            <kbd>Bo‘shliq</kbd> — keyingi soʻz · <kbd>Backspace</kbd> — tuzatish · <kbd>Tab</kbd> — qayta boshlash · <kbd>Esc</kbd> — chiqish
          </p>
        </>
      )}
    </div>
  );
}

function TestResultView({ result, onRestart, onWeak }: { result: TestResult & { pb: boolean; previousBest: number }; onRestart: () => void; onWeak: () => void }) {
  const errs = Object.entries(result.errorKeys)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  return (
    <div className="result test-result" role="status" aria-live="polite">
      {result.pb && (
        <p className="pb">
          Yangi shaxsiy rekord! {result.previousBest > 0 ? `(${result.previousBest} → ${result.wpm} WPM)` : ''}
        </p>
      )}
      <div className="kpis">
        <div>
          <strong>{result.wpm}</strong>
          <span>WPM (sof)</span>
        </div>
        <div>
          <strong>{result.accuracy}%</strong>
          <span>aniqlik</span>
        </div>
        <div>
          <strong>{result.rawWpm}</strong>
          <span title="Barcha bosishlar, xatolar bilan">yalpi WPM</span>
        </div>
        <div>
          <strong>{result.consistency}%</strong>
          <span title="Tezligingiz soniyadan soniyaga qanchalik bir tekis">barqarorlik</span>
        </div>
        <div>
          <strong>
            {result.correctWords}/{result.correctWords + result.wrongWords}
          </strong>
          <span>toʻgʻri soʻz</span>
        </div>
      </div>
      <TimelineChart timeline={result.timeline} />
      <p className="hint">
        {modeLabel(result.mode)} · {(result.durationMs / 1000).toFixed(1)} s · {result.keystrokes} bosish · ortiqcha {result.extraChars} · tushib qolgan {result.missedChars}
      </p>
      {errs.length > 0 && (
        <>
          <h3>Xato qilingan harflar</h3>
          <ul className="weak-keys">
            {errs.map(([k, n]) => (
              <li key={k}>
                <kbd>{k === "'" ? 'ʻ' : k.toUpperCase()}</kbd> {n}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="row">
        <button type="button" className="primary" onClick={onRestart}>
          Yana <kbd>Enter</kbd>
        </button>
        {errs.length > 0 && (
          <button type="button" onClick={onWeak}>
            Shu harflarni mashq qilish
          </button>
        )}
      </div>
    </div>
  );
}

/** Soniyama-soniya grafik: yalpi tezlik (ustunlar), sof WPM (chiziq), xatolar (nuqtalar). */
export function TimelineChart({ timeline }: { timeline: TestResult['timeline'] }) {
  if (timeline.length < 2) return null;
  const W = 600;
  const H = 140;
  const pad = 24;
  const max = Math.max(10, ...timeline.map((t) => Math.max(t.raw, t.net)));
  const x = (i: number) => pad + (i / (timeline.length - 1)) * (W - pad * 2);
  const y = (v: number) => H - pad - (v / max) * (H - pad * 2);
  const line = timeline.map((t, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(t.net).toFixed(1)}`).join(' ');
  const raw = timeline.map((t, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(t.raw).toFixed(1)}`).join(' ');
  const desc = `Grafik: sof WPM ${timeline[0]!.net} dan ${timeline[timeline.length - 1]!.net} gacha, ${timeline.reduce((a, t) => a + t.errors, 0)} xato.`;
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={desc}>
        <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} className="axis" />
        <text x={4} y={y(max) + 4} className="tick">
          {Math.round(max)}
        </text>
        <text x={4} y={H - pad + 4} className="tick">
          0
        </text>
        <path d={raw} className="raw" />
        <path d={line} className="net" />
        {timeline.map((t, i) => (t.errors > 0 ? <circle key={i} cx={x(i)} cy={y(t.raw)} r={3} className="errdot" /> : null))}
      </svg>
      <figcaption className="hint">
        <span className="legend legend--net" /> sof WPM · <span className="legend legend--raw" /> yalpi · <span className="legend legend--err" /> xato
      </figcaption>
    </figure>
  );
}
