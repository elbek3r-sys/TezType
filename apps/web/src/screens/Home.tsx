import { LESSON_STAGES } from '@teztype/dictionary';
import { ONBOARDING_STEPS, nextStep } from '../controller/nextStep';
import { calibrationProgress } from '../controller/profiles';
import { useApp, type Screen } from '../store';

export function Home() {
  const profile = useApp((s) => s.profile)!;
  const navigate = useApp((s) => s.navigate);
  const startLesson = useApp((s) => s.startLesson);
  const passed = LESSON_STAGES.filter((st) => profile.lessons[st]?.passed).length;
  const cal = calibrationProgress(profile.calibration);
  const next = nextStep(profile);
  const go = () => {
    if (next.kind === 'lesson') startLesson(next.stage);
    else navigate(next.kind === 'words' ? 'words' : 'arena');
  };
  const tiles: { screen: Screen; title: string; sub: string }[] = [
    { screen: 'lessons', title: 'Darslar', sub: `${passed}/9 bosqich oʻtildi` },
    { screen: 'arena', title: 'Arena', sub: 'Bot · Tanishlar · Ommaviy' },
    { screen: 'words', title: 'Jon soʻzlari', sub: profile.lifeWords.length === 5 ? profile.lifeWords.join(', ').replace(/'/g, 'ʻ') : 'Hali tanlanmagan' },
    { screen: 'stats', title: 'Statistika', sub: `${profile.stats.totals.battles} jang, ${profile.stats.totals.lessons} dars` },
    { screen: 'profile', title: 'Profil', sub: profile.calibration.profile ? 'Soya bot tayyor' : `Kalibratsiya: ${cal.words}/${cal.needWords} soʻz` },
  ];
  return (
    <>
      <section className="card hero" aria-labelledby="next-step-title">
        {next.step <= ONBOARDING_STEPS && (
          <p className="hero-step">
            {next.step}/{ONBOARDING_STEPS}-qadam
          </p>
        )}
        <h1 id="next-step-title">{next.title}</h1>
        <p>{next.text}</p>
        <button type="button" className="primary big" onClick={go}>
          {next.cta}
        </button>
      </section>
      <div className="tiles">
        {tiles.map((t) => (
          <button type="button" key={t.screen} className="tile" onClick={() => navigate(t.screen)}>
            <strong>{t.title}</strong>
            <span>{t.sub}</span>
          </button>
        ))}
      </div>
    </>
  );
}
