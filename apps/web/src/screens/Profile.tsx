import { useState } from 'react';
import { leagueOf } from '@teztype/matchmaking';
import { calibrationProgress } from '../controller/profiles';
import { SHELLS } from '../controller/shells';
import { useApp } from '../store';

const METRIC: Record<string, string> = { wpm: 'Tezlik (±7%)', errorRate: 'Xato ulushi (±2 f.b.)', digraph: 'Birikmalar oʻ/gʻ/sh/ch/ng (±0.05)', restore: 'Tiklash xulqi' };

export function Profile() {
  const profile = useApp((s) => s.profile)!;
  const online = useApp((s) => s.online);
  const warnings = useApp((s) => s.restoreWarnings);
  const clearCalibration = useApp((s) => s.clearCalibration);
  const resetProfile = useApp((s) => s.resetProfile);
  const exportProfile = useApp((s) => s.exportProfile);
  const importProfile = useApp((s) => s.importProfile);
  const connect = useApp((s) => s.connect);
  const registerAndConnect = useApp((s) => s.registerAndConnect);
  const disconnect = useApp((s) => s.disconnect);
  const [json, setJson] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [apiUrl, setApiUrl] = useState(profile.account?.apiUrl ?? profile.settings.apiUrl);
  const [login, setLogin] = useState(profile.account?.nickname ?? '');
  const [password, setPassword] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const cal = profile.calibration.profile;
  const prog = calibrationProgress(profile.calibration);

  return (
    <div className="arena-grid">
      <section className="card">
        <h2>Profil</h2>
        <p>
          <strong>{profile.nickname}</strong> · {SHELLS[profile.shell].ages} ({SHELLS[profile.shell].title})
        </p>
        {warnings.length > 0 && (
          <div className="warn">
            <p>Profil tiklanganda tuzatildi:</p>
            <ul>
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}
        <h3>Kalibratsiya (soya bot)</h3>
        <p className="hint">
          Yigʻilgan: {prog.words}/{prog.needWords} soʻz, {prog.battles}/{prog.needBattles} jang (oxirgi 20 jang saqlanadi).
        </p>
        {cal ? (
          <>
            <p>
              Maqsad: {cal.target.grossWpm.toFixed(1)} WPM · xato {(cal.target.errorRate * 100).toFixed(1)}% · birikma{' '}
              {cal.target.digraphFactor?.toFixed(2) ?? '—'} · tiklash {cal.target.restoreRate === null ? '—' : `${Math.round(cal.target.restoreRate * 100)}%`} · yangilanish #
              {cal.updates}
            </p>
            {cal.clamped.length > 0 && <p className="hint">±30% chegarasi qoʻllandi: {cal.clamped.join(', ')}</p>}
            {cal.check && (
              <table className="table">
                <tbody>
                  {cal.check.items.map((i) => (
                    <tr key={i.metric}>
                      <td>{METRIC[i.metric]}</td>
                      <td>{i.skipped ? 'tekshirilmadi' : i.ok ? '✓' : '✗'}</td>
                      <td>
                        {i.target === null ? '—' : i.target.toFixed(3)} → {i.actual === null ? '—' : i.actual.toFixed(3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        ) : (
          <p className="hint">Soya bot hali yoʻq.</p>
        )}
        <div className="row">
          <button type="button" onClick={clearCalibration}>
            Kalibratsiyani tozalash
          </button>
          <button
            type="button"
            onClick={() => {
              const s = exportProfile();
              if (s) setJson(s);
            }}
          >
            Eksport (JSON)
          </button>
        </div>
        <textarea value={json} rows={4} placeholder="Profil JSON (eksport natijasi yoki tiklash uchun)" onChange={(e) => setJson(e.target.value)} />
        <div className="row">
          <button
            type="button"
            onClick={() => {
              const r = importProfile(json);
              setMsg(r.message);
            }}
          >
            JSON dan tiklash
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (window.confirm('Profil, statistika va kalibratsiya oʻchiriladi. Davom etasizmi?')) resetProfile();
            }}
          >
            Profilni oʻchirish
          </button>
        </div>
        {msg && <p className="hint">{msg}</p>}
      </section>

      <section className="card">
        <h2>Server (Tanishlar va Ommaviy arena)</h2>
        {online.status === 'online' && online.me ? (
          <>
            <p className="ok">
              Ulangan: {online.me.user.nickname} · MB {online.me.rating.mb} · {leagueOf(online.me.rating.mb).name}
            </p>
            {profile.shell === 'kids' && !online.me.publicArenaAllowed && <p className="hint">Ommaviy arena ota-ona ruxsatini kutmoqda.</p>}
            <button type="button" onClick={disconnect}>
              Uzish
            </button>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void connect({ apiUrl: apiUrl.trim(), login: login.trim(), password });
            }}
          >
            <details className="advanced" open={!apiUrl}>
              <summary>Server manzili{apiUrl ? `: ${apiUrl}` : ''}</summary>
              <label className="field">
                API manzili
                <input type="url" inputMode="url" value={apiUrl} placeholder="https://api.teztype.uz" onChange={(e) => setApiUrl(e.target.value)} />
              </label>
            </details>
            <label className="field">
              Login (taxallus yoki email)
              <input value={login} autoComplete="username" onChange={(e) => setLogin(e.target.value)} />
            </label>
            <label className="field">
              Parol
              <input type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} />
            </label>
            {profile.shell === 'kids' && (
              <label className="field">
                Ota-ona emaili (roʻyxatdan oʻtish uchun)
                <input type="email" value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} />
              </label>
            )}
            <div className="row">
              <button type="submit" className="primary" disabled={!apiUrl || online.status === 'connecting'}>
                {online.status === 'connecting' ? 'Ulanmoqda…' : 'Kirish'}
              </button>
              <button
                type="button"
                disabled={!apiUrl || password.length < 8 || online.status === 'connecting'}
                onClick={() => void registerAndConnect({ apiUrl: apiUrl.trim(), password, ...(profile.shell === 'kids' ? { parentEmail } : { nickname: login.trim() || profile.nickname }) })}
              >
                Roʻyxatdan oʻtish
              </button>
            </div>
            {online.message && <p className="err">{online.message}</p>}
          </form>
        )}
      </section>
    </div>
  );
}
