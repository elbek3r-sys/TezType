import { useState } from 'react';
import { BOT_LEVELS } from '@teztype/bot-ai';
import { lobbyAccess, LOCK_TEXT, normalizeRoomCode, type ArenaAccess } from '../controller/lobby';
import { calibrationProgress } from '../controller/profiles';
import { useApp } from '../store';

function Locked({ a }: { a: ArenaAccess }) {
  return a.ok || !a.reason ? null : <p className="lock">🔒 {LOCK_TEXT[a.reason]}</p>;
}

export function Arena() {
  const profile = useApp((s) => s.profile)!;
  const online = useApp((s) => s.online);
  const startBotBattle = useApp((s) => s.startBotBattle);
  const joinQueue = useApp((s) => s.joinQueue);
  const leaveQueue = useApp((s) => s.leaveQueue);
  const acceptBotOffer = useApp((s) => s.acceptBotOffer);
  const createRoom = useApp((s) => s.createRoom);
  const joinRoom = useApp((s) => s.joinRoom);
  const refreshRoom = useApp((s) => s.refreshRoom);
  const challenge = useApp((s) => s.challenge);
  const showToast = useApp((s) => s.showToast);
  const [code, setCode] = useState('');
  const [roomName, setRoomName] = useState('');

  const access = lobbyAccess({
    shell: profile.shell,
    lifeWordsReady: profile.lifeWords.length === 5,
    online: online.status === 'online',
    signedIn: profile.account !== null,
    publicArenaAllowed: online.me?.publicArenaAllowed ?? profile.shell !== 'kids',
  });
  const cal = calibrationProgress(profile.calibration);

  return (
    <div className="arena-grid">
      <section className="card">
        <h2>🤖 Bot Arena</h2>
        <Locked a={access.bot} />
        <div className="bot-levels">
          {access.bot.levels.map((l) => (
            <button type="button" key={l} disabled={!access.bot.ok} onClick={() => startBotBattle({ level: l })}>
              <strong>{l}</strong> {BOT_LEVELS[l].name}
              <small>~{BOT_LEVELS[l].wpm} WPM</small>
            </button>
          ))}
        </div>
        <div className="shadow-bot">
          <h3>Mening soyam</h3>
          {profile.calibration.profile ? (
            <>
              <p className="hint">
                Sizning yozish uslubingizga kalibratsiya qilingan bot: ~{profile.calibration.profile.target.grossWpm.toFixed(0)} WPM, xato{' '}
                {(profile.calibration.profile.target.errorRate * 100).toFixed(0)}%.
              </p>
              <button type="button" className="primary" disabled={!access.bot.ok} onClick={() => startBotBattle({ shadow: true })}>
                Soyam bilan jang
              </button>
            </>
          ) : (
            <p className="hint">
              Kalibratsiya uchun yana {Math.max(0, cal.needWords - cal.words)} soʻz va {Math.max(0, cal.needBattles - cal.battles)} jang kerak (
              {cal.words}/{cal.needWords} soʻz, {cal.battles}/{cal.needBattles} jang).
            </p>
          )}
        </div>
      </section>

      <section className="card">
        <h2>👫 Tanishlar Arenasi</h2>
        <Locked a={access.friends} />
        {access.friends.ok && (
          <>
            <div className="row">
              <input value={roomName} maxLength={40} placeholder="Xona nomi" onChange={(e) => setRoomName(e.target.value)} />
              <button type="button" onClick={() => void createRoom(roomName.trim() || 'Mening xonam')}>
                Xona ochish
              </button>
            </div>
            <div className="row">
              <input value={code} maxLength={8} placeholder="Kod: ABC234" onChange={(e) => setCode(e.target.value)} />
              <button
                type="button"
                onClick={() => {
                  const c = normalizeRoomCode(code);
                  if (!c) return showToast('Kod 6 belgidan iborat (O, I, 0, 1 harflarisiz).');
                  void joinRoom(c);
                }}
              >
                Qoʻshilish
              </button>
            </div>
            {online.room && (
              <div className="room">
                <h3>
                  {online.room.name} {online.room.code && <code className="code">{online.room.code}</code>}
                </h3>
                <button type="button" className="link" onClick={() => void refreshRoom()}>
                  Yangilash
                </button>
                <ul>
                  {(online.room.members ?? [])
                    .filter((m) => m.userId !== profile.account?.userId)
                    .map((m) => (
                      <li key={m.userId}>
                        {m.online ? '🟢' : '⚪'} {m.nickname}{' '}
                        <button type="button" disabled={!m.online} onClick={() => void challenge(m.userId)}>
                          Jangga chaqirish
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      <section className="card">
        <h2>🌍 Ommaviy Arena</h2>
        <Locked a={access.public} />
        {access.public.ok &&
          (online.queued ? (
            <>
              <p>Raqib qidirilmoqda… (35 s dan keyin bot taklif qilinadi)</p>
              <button type="button" onClick={leaveQueue}>
                Navbatdan chiqish
              </button>
            </>
          ) : (
            <button type="button" className="primary" onClick={joinQueue}>
              Raqib topish
            </button>
          ))}
        {online.botOffer && (
          <div className="offer">
            <p>Hozircha mos raqib yoʻq. {online.botOffer.level}-darajali bot bilan oʻynaysizmi?</p>
            <button type="button" className="primary" onClick={acceptBotOffer}>
              Ha, bot bilan
            </button>
          </div>
        )}
        {online.me && (
          <p className="hint">
            Liga: {online.me.rating.league} · MB {online.me.rating.mb}
          </p>
        )}
      </section>
    </div>
  );
}
