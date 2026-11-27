// "Add to home screen" invitation: native prompt where the browser offers one (Android, desktop
// Chrome/Edge), step-by-step instructions on iPhone/iPad where Safari has no prompt.
import { CheckCircle2, Download, MoreVertical, PlusSquare, Share, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { COARSE, useMediaQuery } from '../lib/media.ts';
import { promptInstall, useInstall } from '../lib/pwa.ts';
import { Button } from './ui/button.tsx';

const DISMISS_KEY = 'mi-install-dismissed';

function IosSteps() {
  return (
    <ol className="install-steps">
      <li>
        Ouvrez ce site dans <strong>Safari</strong>, touchez <Share aria-label="Partager" /> <strong>Partager</strong>
      </li>
      <li>
        Choisissez <PlusSquare aria-label="" /> <strong>Sur l'écran d'accueil</strong>, puis <strong>Ajouter</strong>
      </li>
    </ol>
  );
}

function OtherSteps() {
  return (
    <ol className="install-steps">
      <li>
        Ouvrez le menu du navigateur <MoreVertical aria-label="" />
      </li>
      <li>
        Choisissez <strong>Installer l'application</strong> ou <strong>Ajouter à l'écran d'accueil</strong>
      </li>
    </ol>
  );
}

async function install() {
  const ok = await promptInstall();
  if (ok) toast.success("MI Studio est installé : retrouvez-le sur l'écran d'accueil");
}

/** Dashboard banner, phones and tablets only, until installed or dismissed. */
export function InstallBanner() {
  const state = useInstall();
  const touch = useMediaQuery(COARSE);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  if (hidden || state.standalone || state.installed || !touch) return null;
  if (!state.ios && !state.canPrompt) return null;
  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* ignore */
    }
  };
  return (
    <div className="install-card mb-4" role="region" aria-label="Installer l'application">
      <img src="/icons/icon-192.png" alt="" />
      <div className="grow">
        <div className="medium">Installer MI Studio sur votre téléphone</div>
        {state.ios ? <IosSteps /> : <div className="subtle small">Une icône sur l'écran d'accueil, en plein écran, comme une application.</div>}
      </div>
      <div className="col gap-1" style={{ alignItems: 'flex-end' }}>
        <button type="button" className="icon-btn sm" onClick={dismiss} aria-label="Ne plus afficher">
          <X aria-hidden />
        </button>
        {!state.ios && (
          <Button size="sm" variant="primary" icon={Download} onClick={install}>
            Installer
          </Button>
        )}
      </div>
    </div>
  );
}

/** Settings section: always explains how, and shows when it is already done. */
export function InstallSettings() {
  const state = useInstall();
  if (state.standalone || state.installed) {
    return (
      <div className="callout accent">
        <CheckCircle2 aria-hidden />
        <div className="grow">Vous utilisez l'application installée sur cet appareil. Les mises à jour s'appliquent automatiquement.</div>
      </div>
    );
  }
  return (
    <div className="install-card">
      <img src="/icons/icon-192.png" alt="" />
      <div className="grow">
        <div className="medium">Installer sur cet appareil</div>
        {state.canPrompt ? (
          <div className="subtle small">Une icône sur l'écran d'accueil ou le bureau, ouverture en plein écran, démarrage instantané.</div>
        ) : state.ios ? (
          <IosSteps />
        ) : (
          <OtherSteps />
        )}
      </div>
      {state.canPrompt && (
        <Button size="sm" variant="primary" icon={Download} onClick={install}>
          Installer
        </Button>
      )}
    </div>
  );
}
