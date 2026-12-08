import { useEffect } from 'react';
import { BreakOverlay } from './components/BreakOverlay';
import { SHELLS } from './controller/shells';
import { Arena } from './screens/Arena';
import { Battle } from './screens/Battle';
import { Home } from './screens/Home';
import { Lesson } from './screens/Lesson';
import { Lessons } from './screens/Lessons';
import { LifeWords } from './screens/LifeWords';
import { Onboarding } from './screens/Onboarding';
import { Profile } from './screens/Profile';
import { SpeedTest } from './screens/SpeedTest';
import { Stats } from './screens/Stats';
import { useApp, type Screen } from './store';

const NAV: { screen: Screen; label: string }[] = [
  { screen: 'home', label: 'Bosh sahifa' },
  { screen: 'lessons', label: 'Darslar' },
  { screen: 'test', label: 'Tezlik testi' },
  { screen: 'arena', label: 'Arena' },
  { screen: 'words', label: 'Jon soʻzlari' },
  { screen: 'stats', label: 'Statistika' },
  { screen: 'profile', label: 'Profil' },
];

function Current({ screen }: { screen: Screen }) {
  switch (screen) {
    case 'onboarding':
      return <Onboarding />;
    case 'home':
      return <Home />;
    case 'lessons':
      return <Lessons />;
    case 'lesson':
      return <Lesson />;
    case 'test':
      return <SpeedTest />;
    case 'words':
      return <LifeWords />;
    case 'arena':
      return <Arena />;
    case 'battle':
      return <Battle />;
    case 'stats':
      return <Stats />;
    case 'profile':
      return <Profile />;
  }
}

export function App() {
  const profile = useApp((s) => s.profile);
  const screen = useApp((s) => s.screen);
  const navigate = useApp((s) => s.navigate);
  const toast = useApp((s) => s.toast);
  const showToast = useApp((s) => s.showToast);
  const online = useApp((s) => s.online.status);
  const inBattle = screen === 'battle' || screen === 'lesson' || screen === 'test';

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => showToast(null), 4000);
    return () => window.clearTimeout(id);
  }, [toast, showToast]);

  const shown: Screen = profile ? screen : 'onboarding';
  return (
    <div className={`app shell-${profile?.shell ?? 'none'}`}>
      <header className="topbar">
        <a className="skip" href="#main">Asosiy qismga oʻtish</a>
        <span className="logo">TezType</span>
        {profile && !inBattle && (
          <nav aria-label="Asosiy menyu">
            {NAV.map((n) => (
              <button type="button" key={n.screen} className={screen === n.screen ? 'active' : ''} aria-current={screen === n.screen ? 'page' : undefined} onClick={() => navigate(n.screen)}>
                {n.label}
              </button>
            ))}
          </nav>
        )}
        {profile && (
          <span className="who">
            {profile.nickname} · {SHELLS[profile.shell].ages} <span className={`dot dot--${online}`} role="img" aria-label={online === 'online' ? 'Serverga ulangan' : 'Oflayn'} title={online === 'online' ? 'Serverga ulangan' : 'Oflayn'} />
          </span>
        )}
      </header>
      <main id="main">
        <Current screen={shown} />
      </main>
      <BreakOverlay />
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
          <button type="button" className="toast-close" aria-label="Yopish" onClick={() => showToast(null)}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}
