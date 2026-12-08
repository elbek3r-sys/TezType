import { modeLabel } from '../controller/speedtest';
import { practiceStreak, summarizeStats, type SessionRecord } from '../controller/stats';
import { useApp } from '../store';

export function Stats() {
  const profile = useApp((s) => s.profile)!;
  const st = profile.stats;
  const sum = summarizeStats(st, Date.now());
  const recent = [...st.history].reverse().slice(0, 15);
  const now = Date.now();
  const streak = practiceStreak(st, now, new Date(now).getTimezoneOffset());
  const bests = Object.entries(st.testBest).sort((a, b) => a[0].localeCompare(b[0]));
  return (
    <div className="card">
      <h2>Statistika</h2>
      <div className="kpis">
        <div>
          <strong>{sum.recentWpm}</strong>
          <span>oʻrtacha WPM (oxirgi 10)</span>
        </div>
        <div>
          <strong>{sum.recentAccuracy}%</strong>
          <span>oʻrtacha aniqlik</span>
        </div>
        <div>
          <strong>{st.best.wpm}</strong>
          <span>eng yaxshi WPM</span>
        </div>
        <div>
          <strong>{sum.winRate === null ? '—' : `${sum.winRate}%`}</strong>
          <span>
            gʻalaba ({st.totals.wins}/{st.totals.wins + st.totals.losses})
          </span>
        </div>
        <div>
          <strong>{sum.sessions7d}</strong>
          <span>7 kunda mashgʻulot</span>
        </div>
        <div>
          <strong>{streak.days}</strong>
          <span>kunlik seriya</span>
        </div>
      </div>
      <h3>Tezlik dinamikasi</h3>
      <TrendChart history={st.history.slice(-40)} />
      {bests.length > 0 && (
        <>
          <h3>Tezlik testi rekordlari</h3>
          <ul className="weak-keys">
            {bests.map(([k, v]) => (
              <li key={k}>
                {modeLabel(k)}: <strong>{v} WPM</strong>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Qiyin tugmalar</h3>
      {sum.weakKeys.length === 0 ? (
        <p className="hint">Hali maʼlumot yoʻq.</p>
      ) : (
        <ul className="weak-keys">
          {sum.weakKeys.map((k) => (
            <li key={k.key}>
              <kbd>{k.key === "'" ? 'ʻ' : k.key.toUpperCase()}</kbd> {k.errors} xato
            </li>
          ))}
        </ul>
      )}
      <h3>Soʻnggi mashgʻulotlar</h3>
      <table className="table">
        <thead>
          <tr>
            <th>Sana</th>
            <th>Turi</th>
            <th>WPM</th>
            <th>Aniqlik</th>
            <th>Natija</th>
          </tr>
        </thead>
        <tbody>
          {recent.map((r, i) => (
            <tr key={i}>
              <td>{new Date(r.atMs).toLocaleString('uz-UZ')}</td>
              <td>{r.kind === 'lesson' ? `${r.stage}-dars` : r.kind === 'test' ? `Test (${modeLabel(r.testMode ?? '')})` : `Jang (${r.arena === 'bot' ? 'bot' : r.arena === 'friends' ? 'tanishlar' : 'ommaviy'})`}</td>
              <td>{r.wpm}</td>
              <td>{r.accuracy}%</td>
              <td>{r.kind === 'battle' ? (r.won === null ? 'durang' : r.won ? 'gʻalaba' : 'magʻlubiyat') : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Oxirgi mashg‘ulotlar bo‘yicha WPM chizig‘i (Monkeytype/Keybr profil grafigi kabi). */
function TrendChart({ history }: { history: SessionRecord[] }) {
  if (history.length < 2) return <p className="hint">Grafik uchun kamida 2 ta mashgʻulot kerak.</p>;
  const W = 600;
  const H = 120;
  const pad = 20;
  const max = Math.max(10, ...history.map((r) => r.wpm));
  const x = (i: number) => pad + (i / (history.length - 1)) * (W - pad * 2);
  const y = (v: number) => H - pad - (v / max) * (H - pad * 2);
  const d = history.map((r, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(r.wpm).toFixed(1)}`).join(' ');
  const first = history[0]!.wpm;
  const last = history[history.length - 1]!.wpm;
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Oxirgi ${history.length} ta mashgʻulot: ${first} dan ${last} WPM gacha`}>
        <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} className="axis" />
        <text x={2} y={y(max) + 4} className="tick">
          {Math.round(max)}
        </text>
        <path d={d} className="net" />
        {history.map((r, i) => (
          <circle key={i} cx={x(i)} cy={y(r.wpm)} r={3} className={`pt pt--${r.kind}`}>
            <title>{`${new Date(r.atMs).toLocaleDateString('uz-UZ')}: ${r.wpm} WPM, ${r.accuracy}%`}</title>
          </circle>
        ))}
      </svg>
      <figcaption className="hint">
        <span className="legend legend--lesson" /> dars · <span className="legend legend--test" /> test · <span className="legend legend--battle" /> jang
      </figcaption>
    </figure>
  );
}
