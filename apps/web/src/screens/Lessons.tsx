import { LESSON_STAGES, STAGES } from '@teztype/dictionary';
import { isLessonUnlocked } from '../controller/profiles';
import { useApp } from '../store';

export function Lessons() {
  const profile = useApp((s) => s.profile)!;
  const startLesson = useApp((s) => s.startLesson);
  return (
    <div className="card">
      <h2>Darslar 1–9</h2>
      <ol className="lessons">
        {LESSON_STAGES.map((st) => {
          const def = STAGES[st];
          const pr = profile.lessons[st];
          const open = isLessonUnlocked(profile, st);
          return (
            <li key={st} className={open ? '' : 'locked'}>
              <button type="button" disabled={!open} onClick={() => startLesson(st)}>
                <span className="num">{st}</span>
                <span className="title">{def.title}</span>
                <span className="stars" aria-label={`${pr?.stars ?? 0} yulduz`}>
                  {'★'.repeat(pr?.stars ?? 0)}
                  {'☆'.repeat(3 - (pr?.stars ?? 0))}
                </span>
                <small>
                  Shart: aniqlik ≥ {def.pass.minAccuracy}%{def.pass.minWpm ? `, ≥ ${def.pass.minWpm} WPM` : ''}
                  {pr ? ` · eng yaxshi: ${pr.bestWpm} WPM, ${pr.bestAccuracy}%` : ''}
                </small>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
