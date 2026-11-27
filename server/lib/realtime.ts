// In-process realtime hub over Server-Sent Events.
// Every mutation broadcasts a small "change" message; clients refetch or patch what they display.
import type { PresenceEntry, RealtimeChange } from '../../shared/types.ts';
import { nowISO } from './util.ts';

interface Connection {
  id: string;
  userId: string;
  clientId: string;
  path: string | null;
  label: string | null;
  at: string;
  send: (event: string, data: unknown) => void;
}

const connections = new Map<string, Connection>();

export const hub = {
  add(conn: Omit<Connection, 'path' | 'label' | 'at'>) {
    connections.set(conn.id, { ...conn, path: null, label: null, at: nowISO() });
    broadcastPresence();
  },
  remove(id: string) {
    if (connections.delete(id)) broadcastPresence();
  },
  setLocation(clientId: string, userId: string, path: string | null, label: string | null) {
    for (const conn of connections.values()) {
      if (conn.clientId === clientId && conn.userId === userId) {
        conn.path = path;
        conn.label = label;
        conn.at = nowISO();
      }
    }
    broadcastPresence();
  },
  presence(): PresenceEntry[] {
    // One entry per user: their most recently active tab.
    const byUser = new Map<string, PresenceEntry>();
    for (const c of connections.values()) {
      const prev = byUser.get(c.userId);
      if (!prev || prev.at < c.at) byUser.set(c.userId, { user_id: c.userId, path: c.path, label: c.label, at: c.at });
    }
    return [...byUser.values()];
  },
  disconnectUser(userId: string) {
    for (const c of connections.values()) {
      if (c.userId === userId) {
        try {
          c.send('logout', {});
        } catch {
          /* ignore */
        }
      }
    }
  },
  size() {
    return connections.size;
  },
};

export function broadcast(event: string, data: unknown) {
  for (const conn of connections.values()) {
    try {
      conn.send(event, data);
    } catch {
      connections.delete(conn.id);
    }
  }
}

export function broadcastChange(change: RealtimeChange) {
  broadcast('change', change);
}

let presenceTimer: NodeJS.Timeout | null = null;
function broadcastPresence() {
  // Coalesce bursts (tab switches, reconnects) into one message.
  if (presenceTimer) return;
  presenceTimer = setTimeout(() => {
    presenceTimer = null;
    broadcast('presence', hub.presence());
  }, 150);
}
