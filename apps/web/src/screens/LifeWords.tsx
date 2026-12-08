import { useMemo, useState } from 'react';
import { generateBalancedDeck, toDisplay, validateLifeWords } from '@teztype/dictionary';
import { useApp } from '../store';

export function LifeWords() {
  const profile = useApp((s) => s.profile)!;
  const setLifeWords = useApp((s) => s.setLifeWords);
  const navigate = useApp((s) => s.navigate);
  const [words, setWords] = useState<string[]>(() => (profile.lifeWords.length === 5 ? profile.lifeWords.map((w) => toDisplay(w)) : ['', '', '', '', '']));
  const [seed, setSeed] = useState(0);
  const v = useMemo(() => validateLifeWords(words, { ageGroup: profile.shell }), [words, profile.shell]);
  const issuesFor = (i: number) => v.issues.filter((x) => x.wordIndex === i || x.otherIndex === i);
  const general = v.issues.filter((x) => x.wordIndex === undefined);

  const suggest = () => {
    const d = generateBalancedDeck(`${profile.id}:suggest:${seed}`, { ageGroup: profile.shell });
    setSeed(seed + 1);
    setWords([...d.display]);
  };

  return (
    <div className="card narrow">
      <h2>5 ta jon soʻzi</h2>
      <p className="hint">
        Har bir soʻz 5–10 tugma (oʻ, gʻ = 2 tugma), jami 30–40. Raqib shu soʻzlarni yozib, zirhingizni teshadi; siz ularni
        qayta yozib tiklaysiz.
      </p>
      {words.map((w, i) => (
        <label className="field" key={i}>
          {i + 1}.
          <input
            value={w}
            maxLength={16}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setWords(words.map((x, j) => (j === i ? e.target.value : x)))}
            aria-invalid={issuesFor(i).length > 0}
          />
          <small>{v.lengths[i] ?? 0} tugma</small>
          {issuesFor(i).map((x, k) => (
            <span key={k} className="err">
              {x.message}
            </span>
          ))}
        </label>
      ))}
      <p className={v.ok ? 'ok' : 'hint'}>Jami: {v.total} tugma</p>
      {general.map((x, k) => (
        <p key={k} className="err">
          {x.message}
        </p>
      ))}
      <div className="row">
        <button type="button" onClick={suggest}>
          Taklif qilish
        </button>
        <button
          type="button"
          className="primary"
          disabled={!v.ok}
          onClick={() => {
            setLifeWords(v.words);
            navigate('arena');
          }}
        >
          Saqlash
        </button>
      </div>
    </div>
  );
}
