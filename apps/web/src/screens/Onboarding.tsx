import { useState } from 'react';
import { SHELLS, SHELL_IDS, type Shell } from '../controller/shells';
import { useApp } from '../store';

const FAIL_TEXT = {
  invalid_json: 'Saqlangan profil buzilgan edi (JSON xato). Ilova xavfsiz boshlangʻich holatga qaytdi.',
  wrong_schema: 'Saqlangan profil boshqa versiyaga tegishli. Ilova boshlangʻich holatga qaytdi.',
  invalid_profile: 'Saqlangan profil notoʻgʻri. Ilova boshlangʻich holatga qaytdi.',
} as const;

export function Onboarding() {
  const createProfile = useApp((s) => s.createProfile);
  const bootFailure = useApp((s) => s.bootFailure);
  const [shell, setShell] = useState<Shell | null>(null);
  const [nickname, setNickname] = useState('');

  return (
    <div className="card narrow">
      <h1>TezType ga xush kelibsiz!</h1>
      <p className="lead">Oʻzbek lotin alifbosida tez va xatosiz yozishni oʻrganing — soʻng jang arenasida kuchingizni sinang.</p>
      <ul className="benefits">
        <li>
          <strong>9 ta qisqa dars</strong> — asosiy qatordan oʻ, gʻ, sh, ch gacha, virtual klaviatura bilan.
        </li>
        <li>
          <strong>Soʻz jangi</strong> — raqibning 5 ta «jon soʻzi»ni yozib, yutib oling. Bot bilan internetsiz ham.
        </li>
        <li>
          <strong>Roʻyxatsiz boshlang</strong> — natijalar shu qurilmada saqlanadi, hisob faqat onlayn jang uchun.
        </li>
      </ul>
      {bootFailure && <p className="warn">{FAIL_TEXT[bootFailure]}</p>}
      <h2>Yoshingiz</h2>
      <div className="shells">
        {SHELL_IDS.map((id) => (
          <button type="button" key={id} className={`shell shell--${id}${shell === id ? ' shell--on' : ''}`} aria-pressed={shell === id} onClick={() => setShell(id)}>
            <strong>{SHELLS[id].ages}</strong>
            <span>{SHELLS[id].title}</span>
          </button>
        ))}
      </div>
      {shell && SHELLS[shell].freeNickname && (
        <label className="field">
          Taxallus
          <input value={nickname} maxLength={20} onChange={(e) => setNickname(e.target.value)} placeholder="masalan, Tezkor" />
        </label>
      )}
      {shell === 'kids' && <p className="hint">Bolalar uchun taxallus avtomatik beriladi. Ommaviy arena faqat ota-ona ruxsati bilan ochiladi.</p>}
      <button type="button" className="primary" disabled={!shell} onClick={() => shell && createProfile(shell, nickname)}>
        Boshlash
      </button>
    </div>
  );
}
