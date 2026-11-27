// Realtime client: one EventSource per tab. Changes made by others invalidate cached queries;
// pages with live editing (notes, sheets) subscribe to the raw events to merge in place.
import type { QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import type { PresenceEntry, RealtimeChange } from '../../../shared/types.ts';
import { CLIENT_ID, http } from './api.ts';

type Handler<T> = (data: T) => void;
const handlers = new Map<string, Set<Handler<unknown>>>();

export function onRealtime<T = unknown>(event: 'change' | 'cursor' | 'presence' | 'reconnect', fn: Handler<T>) {
  let set = handlers.get(event);
  if (!set) handlers.set(event, (set = new Set()));
  set.add(fn as Handler<unknown>);
  return () => {
    set!.delete(fn as Handler<unknown>);
  };
}
function emit(event: string, data: unknown) {
  handlers.get(event)?.forEach((fn) => {
    try {
      fn(data);
    } catch (err) {
      console.error(err);
    }
  });
}

// Presence store
let presence: PresenceEntry[] = [];
let status: 'connecting' | 'open' | 'offline' = 'connecting';
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export function usePresence(): PresenceEntry[] {
  return useSyncExternalStore(subscribe, () => presence);
}
export function useRealtimeStatus() {
  return useSyncExternalStore(subscribe, () => status);
}

/** Everything except live-edited documents (handled by their own pages). */
export function invalidateAll(qc: QueryClient) {
  return qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'note' && q.queryKey[0] !== 'sheet' });
}

let lastLocation: { path: string | null; label: string | null } = { path: null, label: null };
export function reportLocation(path: string | null, label: string | null) {
  lastLocation = { path, label };
  http.post('/realtime/presence', lastLocation).catch(() => {});
}

export function connectRealtime(qc: QueryClient, onLogout: () => void): () => void {
  let es: EventSource | null = null;
  let stopped = false;
  let everOpened = false;
  let retry: ReturnType<typeof setTimeout> | null = null;
  // The server pings every 25 s. Phones freeze background apps and may drop the stream
  // without any error event: a stale stream is reopened (and everything refetched).
  let lastSeen = Date.now();
  const seen = () => {
    lastSeen = Date.now();
  };

  const open = () => {
    if (stopped) return;
    seen();
    es = new EventSource(`/api/realtime?client=${encodeURIComponent(CLIENT_ID)}`);
    es.addEventListener('ping', seen);
    es.addEventListener('hello', (e) => {
      seen();
      presence = (JSON.parse((e as MessageEvent).data) as { presence: PresenceEntry[] }).presence;
      status = 'open';
      notify();
      if (everOpened) {
        // We may have missed events while disconnected: resync everything.
        qc.invalidateQueries();
        emit('reconnect', null);
      }
      everOpened = true;
      if (lastLocation.path) reportLocation(lastLocation.path, lastLocation.label);
    });
    es.addEventListener('change', (e) => {
      seen();
      const change = JSON.parse((e as MessageEvent).data) as RealtimeChange;
      emit('change', change);
      if (change.origin !== CLIENT_ID) {
        invalidateAll(qc);
        if (change.entity === 'user') qc.invalidateQueries({ queryKey: ['me'] });
      }
    });
    es.addEventListener('presence', (e) => {
      seen();
      presence = JSON.parse((e as MessageEvent).data) as PresenceEntry[];
      notify();
      emit('presence', presence);
    });
    es.addEventListener('cursor', (e) => emit('cursor', JSON.parse((e as MessageEvent).data)));
    es.addEventListener('logout', () => onLogout());
    es.onerror = () => {
      status = 'offline';
      notify();
      if (es && es.readyState === EventSource.CLOSED && !stopped) {
        retry = setTimeout(open, 4000);
      }
    };
  };

  const reopen = () => {
    if (stopped) return;
    if (retry) clearTimeout(retry);
    retry = null;
    es?.close();
    status = 'connecting';
    notify();
    open();
  };
  const isStale = () => !es || es.readyState === EventSource.CLOSED || Date.now() - lastSeen > 40_000;

  open();
  const onOnline = () => reopen();
  const onVisible = () => {
    if (document.visibilityState === 'visible' && isStale()) reopen();
  };
  const watchdog = setInterval(() => {
    if (document.visibilityState === 'visible' && Date.now() - lastSeen > 70_000) reopen();
  }, 15_000);
  window.addEventListener('online', onOnline);
  window.addEventListener('pageshow', onVisible);
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    stopped = true;
    if (retry) clearTimeout(retry);
    clearInterval(watchdog);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('pageshow', onVisible);
    document.removeEventListener('visibilitychange', onVisible);
    es?.close();
    presence = [];
    notify();
  };
}
