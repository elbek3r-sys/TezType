/**
 * Jang maydoni: mening va raqibning 5 ta jon so‘zi, zirh qatlamlari, soya,
 * joriy urinish, rejim (Hujum/Tiklash), taymer. Manba — core `BattleState`
 * (mahalliy) yoki server `BattleView` (onlayn): turi bir xil.
 */

import type { BattleView } from '@teztype/protocol';
import { displayChars } from '../controller/drill';

export interface BattleBoardProps {
  view: BattleView;
  you: string;
  /** Jang soati (ms), view.nowMs bilan bir xil sanoqda. */
  clockMs: number;
  opponentName: string;
  onSelect: (wordIndex: number) => void;
}

function fmt(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function Layers({ n, max }: { n: number; max: number }) {
  return (
    <span className="layers" aria-label={`${n}/${max} qatlam`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={i < n ? 'layer layer--on' : 'layer'} />
      ))}
    </span>
  );
}

export function BattleBoard({ view, you, clockMs, opponentName, onSelect }: BattleBoardProps) {
  const me = view.players.find((p) => p.id === you)!;
  const opp = view.players.find((p) => p.id !== you)!;
  const attempt = me.attempt;
  const timeLeft = view.endsAtMs === null ? null : view.endsAtMs - clockMs;
  const cooldown = Math.max(0, me.modeCooldownUntilMs - clockMs);
  const shadowOnMe = me.shadow && (me.shadow.fadeAtMs === null || me.shadow.fadeAtMs > clockMs) ? me.shadow : null;
  const oppDisconnected = !opp.connected && opp.disconnectedAtMs !== null ? Math.max(0, opp.disconnectedAtMs + view.rules.disconnectTimeoutMs - clockMs) : null;

  const renderWord = (owner: typeof me, i: number, mine: boolean) => {
    const w = owner.words[i]!;
    const typing = attempt && attempt.ownerId === owner.id && attempt.wordIndex === i ? attempt.pos : 0;
    const shadow = mine && shadowOnMe && shadowOnMe.wordIndex === i ? shadowOnMe.progress : 0;
    // Har bir kanonik belgi = 1 tugma; tutuq ekranda ʻ/ʼ (uzunlik bir xil).
    const chars = displayChars([...w.text]);
    const tp = Math.min(typing, chars.length);
    const sp = Math.min(shadow, chars.length);
    const selectable = !w.lost && (mine ? me.mode === 'restore' : me.mode === 'attack');
    const selected = me.selectedTarget[me.mode] === i && selectable;
    return (
      <button
        type="button"
        key={i}
        className={`word${w.lost ? ' word--lost' : ''}${selected ? ' word--selected' : ''}${typing > 0 ? ' word--typing' : ''}`}
        disabled={!selectable}
        onClick={() => onSelect(i)}
        title={w.lost ? 'Yoʻqotilgan' : `${w.layers}/${w.maxLayers} qatlam`}
      >
        <span className="word-text">
          {chars.map((ch, ci) => (
            <span key={ci} className={ci < tp ? 'ch ch--typed' : ci < sp ? 'ch ch--shadow' : 'ch'}>
              {ch}
            </span>
          ))}
        </span>
        <Layers n={w.layers} max={w.maxLayers} />
      </button>
    );
  };

  return (
    <div className="board">
      <div className="board-head">
        <span className={`mode mode--${me.mode}`}>{me.mode === 'attack' ? '⚔ Hujum' : '🛡 Tiklash'}</span>
        <span className="hint">Tab — rejimni almashtirish{cooldown > 0 ? ` (${(cooldown / 1000).toFixed(1)} s)` : ''}</span>
        <span className="timer">{timeLeft === null ? '∞' : fmt(timeLeft)}</span>
      </div>
      {oppDisconnected !== null && <div className="banner">Raqib uzildi — {Math.ceil(oppDisconnected / 1000)} s ichida qaytmasa, gʻalaba sizniki.</div>}
      <section className="side side--opp">
        <h3>
          {opponentName} <small>({opp.words.filter((w) => !w.lost).length} tirik soʻz)</small>
        </h3>
        <div className="words">{opp.words.map((_, i) => renderWord(opp, i, false))}</div>
      </section>
      <section className="side side--me">
        <h3>
          Siz <small>(tiklangan qatlamlar: {me.layersRestored}/{view.rules.restoreLimit})</small>
        </h3>
        <div className="words">{me.words.map((_, i) => renderWord(me, i, true))}</div>
        {me.restoreStreak && me.mode === 'restore' && (
          <p className="hint">
            Tiklash: {me.restoreStreak.count}/{view.rules.restoreTypingsPerLayer} ketma-ket xatosiz
          </p>
        )}
      </section>
    </div>
  );
}
