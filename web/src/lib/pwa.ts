// Installable app support: service worker, install prompt, standalone detection,
// and file saving that also works from an app pinned to an iPhone home screen.
import { useSyncExternalStore } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** True when the app runs from the home screen / as an installed app, not in a browser tab. */
export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  window.matchMedia('(display-mode: fullscreen)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own, quieter invitation
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installedNow = true;
    notify();
  });
  if (isStandalone()) document.documentElement.classList.add('is-standalone');
}

export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        // Long-lived home-screen sessions: look for a new version whenever the app comes back.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  });
}

export interface InstallState {
  standalone: boolean;
  installed: boolean;
  canPrompt: boolean;
  ios: boolean;
}
let snapshot: InstallState | null = null;
function read(): InstallState {
  const next: InstallState = { standalone: isStandalone(), installed: installedNow, canPrompt: !!deferred, ios: isIOS() };
  if (!snapshot || snapshot.standalone !== next.standalone || snapshot.installed !== next.installed || snapshot.canPrompt !== next.canPrompt || snapshot.ios !== next.ios) {
    snapshot = next;
  }
  return snapshot;
}
export function useInstall(): InstallState {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, read);
}
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const e = deferred;
  deferred = null;
  notify();
  await e.prompt();
  const { outcome } = await e.userChoice;
  return outcome === 'accepted';
}

/**
 * After a deployment, a long-open app may ask for page chunks that no longer exist.
 * Reload once to pick up the new version instead of showing a broken page.
 */
export function lazyWithReload<T>(load: () => Promise<T>): () => Promise<T> {
  return () =>
    load().catch((err) => {
      const key = 'mi-chunk-reload';
      let last = 0;
      try {
        last = Number(sessionStorage.getItem(key) ?? 0);
        sessionStorage.setItem(key, String(Date.now()));
      } catch {
        /* storage unavailable */
      }
      if (Date.now() - last > 30_000) {
        window.location.reload();
        return new Promise<T>(() => {});
      }
      throw err;
    });
}

/**
 * Saves a server file. In a home-screen app on iPhone there is no download bar, so the
 * system share sheet is used instead ("Enregistrer dans Fichiers", Mail, WhatsApp…).
 */
export async function saveFile(url: string, filename: string, opts: { share?: boolean; title?: string } = {}) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) {
    let message = 'Téléchargement impossible';
    try {
      message = ((await res.json()) as { error?: { message?: string } }).error?.message ?? message;
    } catch {
      /* not JSON */
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
  const wantShare = opts.share || (isIOS() && isStandalone());
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (wantShare && nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: opts.title ?? filename });
      return 'shared' as const;
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return 'cancelled' as const;
      /* fall back to a regular download */
    }
  }
  const href = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30_000);
  return 'downloaded' as const;
}

/** Whether the device can hand a file to other apps (phones, some desktops). */
export function canShareFiles() {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  try {
    return !!nav.share && !!nav.canShare?.({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] });
  } catch {
    return false;
  }
}
