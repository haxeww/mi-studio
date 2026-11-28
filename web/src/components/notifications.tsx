// Push notifications on this device: chat messages, reminders, assignments.
import { Bell, BellOff, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { http } from '../lib/api.ts';
import { isIOS, isStandalone } from '../lib/pwa.ts';
import { Button } from './ui/button.tsx';
import { Callout } from './ui/display.tsx';

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(b64url: string) {
  const bin = atob(b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) throw new Error("Le service d'arrière-plan n'est pas encore prêt : rechargez la page puis réessayez.");
  return reg;
}

export function NotificationSettings() {
  const [state, setState] = useState<'loading' | 'unsupported' | 'ios-browser' | 'denied' | 'off' | 'on'>('loading');
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    if (isIOS() && !isStandalone()) return setState('ios-browser');
    if (!supported()) return setState('unsupported');
    if (Notification.permission === 'denied') return setState('denied');
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    setState(sub && Notification.permission === 'granted' ? 'on' : 'off');
  };
  useEffect(() => {
    void refresh();
  }, []);

  const enable = async () => {
    setBusy(true);
    try {
      // Must run straight from the click: browsers only show the prompt on a user gesture.
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        await refresh();
        return;
      }
      const { publicKey } = await http.get<{ publicKey: string }>('/push/key');
      const reg = await registration();
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      const json = sub.toJSON();
      await http.post('/push/subscription', { endpoint: json.endpoint, keys: json.keys });
      toast.success('Notifications activées sur cet appareil');
      await refresh();
    } catch (e) {
      toast.error((e as Error).message || "Impossible d'activer les notifications");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      const reg = await registration();
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await http.del('/push/subscription', { endpoint: sub.endpoint }).catch(() => {});
        await sub.unsubscribe();
      }
      toast.success('Notifications désactivées sur cet appareil');
      await refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    try {
      const { sent } = await http.post<{ sent: number }>('/push/test');
      if (sent) toast.success('Notification envoyée : elle doit arriver dans quelques secondes');
      else toast.error("Aucun appareil n'a reçu la notification. Désactivez puis réactivez-les.");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  if (state === 'loading') return null;
  if (state === 'ios-browser')
    return (
      <Callout tone="info">
        Sur iPhone et iPad, les notifications ne fonctionnent que dans l'application installée sur l'écran d'accueil (iOS 16.4 ou plus récent). Installez-la, ouvrez-la depuis son icône, puis revenez ici.
      </Callout>
    );
  if (state === 'unsupported') return <Callout tone="neutral">Ce navigateur ne prend pas en charge les notifications.</Callout>;
  if (state === 'denied')
    return (
      <Callout tone="warn">
        Les notifications sont bloquées pour ce site. Autorisez-les dans les réglages du navigateur (icône à gauche de l'adresse, ou Réglages du téléphone), puis rechargez la page.
      </Callout>
    );
  return (
    <div className="row wrap gap-2">
      {state === 'off' ? (
        <Button variant="primary" icon={Bell} loading={busy} onClick={enable}>
          Activer les notifications
        </Button>
      ) : (
        <>
          <span className="pill ok">
            <Bell aria-hidden /> Activées sur cet appareil
          </span>
          <Button size="sm" icon={Send} onClick={test}>
            Envoyer un test
          </Button>
          <Button size="sm" variant="ghost" icon={BellOff} loading={busy} onClick={disable}>
            Désactiver
          </Button>
        </>
      )}
    </div>
  );
}
