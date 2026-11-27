// In-memory vault key with inactivity auto-lock. Never persisted (not even sessionStorage).
import { useSyncExternalStore } from 'react';

const AUTO_LOCK_MS = 10 * 60_000;
/** Leaving the app (other app, locked phone, other tab) for longer than this locks the vault. */
const BACKGROUND_LOCK_MS = 60_000;
let key: CryptoKey | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let deadline = 0;
let hiddenAt = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function arm() {
  if (timer) clearTimeout(timer);
  deadline = Date.now() + AUTO_LOCK_MS;
  if (key) timer = setTimeout(lockVault, AUTO_LOCK_MS);
}

export function setVaultKey(k: CryptoKey) {
  key = k;
  arm();
  notify();
}
export function lockVault() {
  key = null;
  if (timer) clearTimeout(timer);
  timer = null;
  notify();
}
export function getVaultKey(): CryptoKey | null {
  return key;
}
/** Call on user activity inside the vault to postpone auto-lock. */
export function touchVault() {
  if (key) arm();
}

export function useVaultKey(): CryptoKey | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => key,
  );
}

let lastTouch = 0;
if (typeof window !== 'undefined') {
  const onActivity = () => {
    const now = Date.now();
    if (now - lastTouch > 15_000) {
      lastTouch = now;
      touchVault();
    }
  };
  window.addEventListener('pointerdown', onActivity, { passive: true });
  window.addEventListener('keydown', onActivity, { passive: true });
  // Timers do not run while a phone has the app frozen in the background: check on return.
  document.addEventListener('visibilitychange', () => {
    if (!key) return;
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    const now = Date.now();
    // Phones and tablets get the stricter rule: they are the devices that get lost or borrowed.
    const mobile = window.matchMedia('(pointer: coarse)').matches;
    if (now >= deadline || (mobile && hiddenAt && now - hiddenAt > BACKGROUND_LOCK_MS)) lockVault();
    hiddenAt = 0;
  });
}
