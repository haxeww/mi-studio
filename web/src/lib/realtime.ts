// Realtime client over Supabase Realtime: one private channel ("studio") per tab.
// The API broadcasts a "change" after every mutation: changes made by others invalidate cached
// queries, and pages with live editing (notes, sheets) subscribe to the raw events to merge in place.
// Presence (who is where) and spreadsheet cursors go peer to peer on the same channel.
import type { QueryClient } from '@tanstack/react-query';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import type { PresenceEntry, RealtimeChange } from '../../../shared/types.ts';
import { CLIENT_ID } from './api.ts';
import { currentUserId, supabase } from './supabase.ts';

type Handler<T> = (data: T) => void;
const handlers = new Map<string, Set<Handler<unknown>>>();

export function onRealtime<T = unknown>(event: 'change' | 'cursor' | 'pointer' | 'typing' | 'presence' | 'reconnect', fn: Handler<T>) {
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
  return qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'note' && q.queryKey[0] !== 'sheet' && q.queryKey[0] !== 'drawing' });
}

let channel: RealtimeChannel | null = null;
let joined = false;
let lastLocation: { path: string | null; label: string | null } = { path: null, label: null };

function track() {
  const userId = currentUserId();
  if (!channel || !joined || !userId) return;
  const entry: PresenceEntry = { user_id: userId, ...lastLocation, at: new Date().toISOString() };
  channel.track(entry).catch(() => {});
}

export function reportLocation(path: string | null, label: string | null) {
  lastLocation = { path, label };
  track();
}

export function sendCursor(cursor: { sheetId: string; r: number; c: number }) {
  const userId = currentUserId();
  if (!channel || !joined || !userId) return;
  channel.send({ type: 'broadcast', event: 'cursor', payload: { ...cursor, user_id: userId, origin: CLIENT_ID } }).catch(() => {});
}

/** Whiteboard pointer, in scene coordinates. */
export function sendPointer(pointer: { drawingId: string; x: number; y: number; button: 'up' | 'down' }) {
  const userId = currentUserId();
  if (!channel || !joined || !userId) return;
  channel.send({ type: 'broadcast', event: 'pointer', payload: { ...pointer, user_id: userId, origin: CLIENT_ID } }).catch(() => {});
}

/** Chat "is typing" signal, sent at most every few seconds while typing. */
export function sendTyping() {
  const userId = currentUserId();
  if (!channel || !joined || !userId) return;
  channel.send({ type: 'broadcast', event: 'typing', payload: { user_id: userId, origin: CLIENT_ID } }).catch(() => {});
}

function readPresence(ch: RealtimeChannel) {
  // One entry per user: their most recently active tab.
  const byUser = new Map<string, PresenceEntry>();
  for (const metas of Object.values(ch.presenceState<PresenceEntry>())) {
    for (const m of metas) {
      const prev = byUser.get(m.user_id);
      if (!prev || prev.at < m.at) byUser.set(m.user_id, { user_id: m.user_id, path: m.path ?? null, label: m.label ?? null, at: m.at });
    }
  }
  presence = [...byUser.values()];
  notify();
  emit('presence', presence);
}

export function connectRealtime(qc: QueryClient, onLogout: () => void): () => void {
  let stopped = false;
  let everJoined = false;

  const open = async () => {
    if (stopped) return;
    status = 'connecting';
    notify();
    // Private channels authorize with the user's access token (RLS on realtime.messages).
    await supabase.realtime.setAuth();
    if (stopped) return;
    const ch = supabase.channel('studio', {
      config: { private: true, broadcast: { self: false }, presence: { key: CLIENT_ID } },
    });
    channel = ch;
    ch.on('broadcast', { event: 'change' }, ({ payload }) => {
      const change = payload as RealtimeChange;
      emit('change', change);
      if (change.origin !== CLIENT_ID) {
        invalidateAll(qc);
        if (change.entity === 'user') qc.invalidateQueries({ queryKey: ['me'] });
      }
    });
    ch.on('broadcast', { event: 'cursor' }, ({ payload }) => emit('cursor', payload));
    ch.on('broadcast', { event: 'pointer' }, ({ payload }) => emit('pointer', payload));
    ch.on('broadcast', { event: 'typing' }, ({ payload }) => emit('typing', payload));
    ch.on('broadcast', { event: 'logout' }, ({ payload }) => {
      if ((payload as { user_id?: string }).user_id === currentUserId()) onLogout();
    });
    ch.on('presence', { event: 'sync' }, () => readPresence(ch));
    ch.subscribe((state) => {
      if (channel !== ch) return;
      if (state === 'SUBSCRIBED') {
        joined = true;
        status = 'open';
        notify();
        if (everJoined) {
          // We may have missed events while disconnected: resync everything.
          qc.invalidateQueries();
          emit('reconnect', null);
        }
        everJoined = true;
        track();
      } else {
        joined = false;
        status = 'offline';
        notify();
      }
    });
  };

  const reopen = () => {
    if (stopped) return;
    const old = channel;
    channel = null;
    joined = false;
    if (old) void supabase.removeChannel(old);
    void open();
  };

  void open();
  // Phones freeze background apps and may drop the socket silently: rejoin when we come back.
  const onOnline = () => reopen();
  const onVisible = () => {
    if (document.visibilityState === 'visible' && !joined) reopen();
  };
  window.addEventListener('online', onOnline);
  window.addEventListener('pageshow', onVisible);
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    stopped = true;
    window.removeEventListener('online', onOnline);
    window.removeEventListener('pageshow', onVisible);
    document.removeEventListener('visibilitychange', onVisible);
    const old = channel;
    channel = null;
    joined = false;
    if (old) void supabase.removeChannel(old);
    presence = [];
    notify();
  };
}
