import { useEffect, useState } from 'react';
import { BattleBoard } from '../components/BattleBoard';
import { Keyboard } from '../components/Keyboard';
import { LayoutWarning } from '../components/LayoutWarning';
import { getCurrentTarget, type BattleState } from '@teztype/core';
import { isWrongLayoutKey, shouldRecordKey } from '../controller/keys';
import { battleClock } from '../controller/online';
import { useApp } from '../store';

const REASON: Record<string, string> = {
  all_words_lost: 'barcha soʻzlar yoʻqotildi',
  timeout: 'vaqt tugadi',
  disconnect: 'uzilish (texnik)',
  double_disconnect: 'ikkala tomon uzildi',
};

export function Battle() {
  const local = useApp((s) => s.local);
  useApp((s) => s.localVersion); // mahalliy jang o‘zgarganda qayta chizish
  const ob = useApp((s) => s.onlineBattle);
  const pending = useApp((s) => s.online.pendingMatch);
  const pingWarning = useApp((s) => s.online.pingWarning);
  const summary = useApp((s) => s.battleSummary);
  const profile = useApp((s) => s.profile)!;
  const battleKey = useApp((s) => s.battleKey);
  const battleSwitchMode = useApp((s) => s.battleSwitchMode);
  const battleSelectTarget = useApp((s) => s.battleSelectTarget);
  const battleTick = useApp((s) => s.battleTick);
  const battlePaste = useApp((s) => s.battlePaste);
  const leaveBattle = useApp((s) => s.leaveBattle);
  const closeSummary = useApp((s) => s.closeSummary);
  const setShowKeyboard = useApp((s) => s.setShowKeyboard);
  const [, setFrame] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      battleTick();
      setFrame((f) => (f + 1) % 1_000_000);
    }, 50);
    return () => window.clearInterval(id);
  }, [battleTick]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        if (shouldRecordKey(e)) battleSwitchMode(e.timeStamp);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || [...e.key].length !== 1) return;
      e.preventDefault();
      if (!shouldRecordKey(e) || isWrongLayoutKey(e.key)) return; // sintetik va bosib turilgan (auto-repeat) tugmalar yozilmaydi
      battleKey(e.key, e.timeStamp);
    };
    const onPaste = (e: Event) => {
      e.preventDefault();
      const text = e instanceof ClipboardEvent ? (e.clipboardData?.getData('text') ?? '') : '';
      battlePaste(text.length);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    window.addEventListener('drop', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('drop', onPaste);
    };
  }, [battleKey, battleSwitchMode, battlePaste]);

  const now = performance.now();
  let board = null;
  let next: string | undefined;
  if (local) {
    const st = local.state;
    next = getCurrentTarget(st, local.playerId)?.word[getCurrentTarget(st, local.playerId)?.pos ?? 0];
    board = (
      <BattleBoard
        view={st}
        you={local.playerId}
        clockMs={Math.max(st.nowMs, now)}
        opponentName={local.isShadowBot ? 'Soyangiz (bot)' : `Bot ${local.bot.level} — ${local.bot.profile.name}`}
        onSelect={(i) => battleSelectTarget(i)}
      />
    );
  } else if (ob) {
    const me = ob.view.players.find((p) => p.id === ob.you);
    const at = me?.attempt;
    if (me && at) {
      const owner = ob.view.players.find((p) => p.id === at.ownerId);
      next = [...(owner?.words[at.wordIndex]?.text ?? '')][at.pos];
    } else if (me) {
      next = getCurrentTarget(ob.view as BattleState, ob.you)?.word[0];
    }
    board = <BattleBoard view={ob.view} you={ob.you} clockMs={battleClock(ob, now)} opponentName="Raqib" onSelect={(i) => battleSelectTarget(i)} />;
  } else if (pending) {
    return (
      <div className="card narrow">
        <h2>Raqib topildi: {pending.opponent}</h2>
        <p>Jang {Math.max(0, Math.ceil((pending.startsAtPerf - now) / 1000))} s dan keyin boshlanadi…</p>
        {pingWarning && <p className="warn">Internet sekin — kechikish sezilishi mumkin.</p>}
      </div>
    );
  }

  return (
    <div className="card battle">
      {!summary && <LayoutWarning />}
      {board}
      {!summary && <Keyboard next={next} kids={profile.shell === 'kids'} visible={profile.settings.showKeyboard} onToggle={setShowKeyboard} />}
      {!summary && (
        <button type="button" className="link" onClick={leaveBattle}>
          Jangni tark etish
        </button>
      )}
      {summary && (
        <div className="overlay" role="dialog" aria-label="Jang natijasi">
          <div className="card narrow">
            <h2>{summary.won === null ? 'Durang' : summary.won ? '🏆 Gʻalaba!' : 'Magʻlubiyat'}</h2>
            <p className="hint">Sabab: {REASON[summary.result.reason] ?? summary.result.reason}</p>
            {summary.me && (
              <p>
                Sof WPM: {summary.me.netWpm} · Aniqlik: {summary.me.accuracy}% · Tugatilgan soʻzlar: {summary.me.wordsCompleted} · Tiklangan qatlamlar:{' '}
                {summary.me.layersRestored}
              </p>
            )}
            {summary.rating && (
              <p>
                MB: {Math.round(summary.rating.mbBefore)} → {Math.round(summary.rating.mbAfter)} ({summary.rating.league})
              </p>
            )}
            {summary.underReview && <p className="warn">Natija tekshiruvga yuborildi — reyting vaqtincha oʻzgarmaydi.</p>}
            <h3>Kalibratsiya</h3>
            {summary.calibration.outcome?.ok ? (
              <p className="ok">
                Soya bot yangilandi: ~{summary.calibration.outcome.profile.target.grossWpm.toFixed(0)} WPM
                {summary.calibration.outcome.profile.check?.ok ? ' (mezonlardan oʻtdi)' : ' (taxminiy)'}.
              </p>
            ) : (
              <p className="hint">
                Maʼlumot yigʻilmoqda: {summary.calibration.progress.words}/{summary.calibration.progress.needWords} soʻz,{' '}
                {summary.calibration.progress.battles}/{summary.calibration.progress.needBattles} jang.
              </p>
            )}
            <button type="button" className="primary" onClick={closeSummary}>
              Davom etish
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
