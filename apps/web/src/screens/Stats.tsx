import { summarizeStats } from '../controller/stats';
import { useApp } from '../store';

export function Stats() {
  const profile = useApp((s) => s.profile)!;
  const st = profile.stats;
  const sum = summarizeStats(st, Date.now());
  const recent = [...st.history].reverse().slice(0, 15);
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
      </div>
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
              <td>{r.kind === 'lesson' ? `${r.stage}-dars` : `Jang (${r.arena === 'bot' ? 'bot' : r.arena === 'friends' ? 'tanishlar' : 'ommaviy'})`}</td>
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
