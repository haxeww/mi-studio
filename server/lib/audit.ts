// Activity journal ("who did what, when") + realtime change notification.
import type { RealtimeChange } from '../../shared/types.ts';
import { background, get, run } from '../db.ts';
import type { Ctx } from './http.ts';
import { broadcast } from './supabase.ts';
import { nowISO } from './util.ts';

export interface RecordOptions {
  action: string;
  entity: string;
  id: string | null;
  label?: string | null;
  meta?: Record<string, unknown> | null;
  clientId?: string | null;
  projectId?: string | null;
  /** false = notify other users only, no journal line (e.g. sheet cell edits). */
  log?: boolean;
  /** Merge with the same user's identical action on the same entity within 15 minutes. */
  coalesce?: boolean;
  /** Payload forwarded to realtime listeners (e.g. updated cells). */
  data?: unknown;
}

const COALESCE_MS = 15 * 60 * 1000;

export async function record(c: Ctx | null, o: RecordOptions) {
  const userId = c ? c.get('user')?.id ?? null : null;
  const origin = c ? c.get('clientId') : null;
  if (o.log !== false) {
    const now = nowISO();
    let merged = false;
    if (o.coalesce && o.id) {
      const prev = await get<{ id: number; created_at: string }>(
        `SELECT id, created_at FROM activity
         WHERE user_id IS NOT DISTINCT FROM ? AND entity_type = ? AND entity_id = ? AND action = ?
         ORDER BY id DESC LIMIT 1`,
        userId,
        o.entity,
        o.id,
        o.action,
      );
      if (prev && Date.now() - Date.parse(prev.created_at) < COALESCE_MS) {
        await run('UPDATE activity SET created_at = ?, label = ? WHERE id = ?', now, o.label ?? null, prev.id);
        merged = true;
      }
    }
    if (!merged) {
      await run(
        `INSERT INTO activity (user_id, action, entity_type, entity_id, label, meta, client_id, project_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        userId,
        o.action,
        o.entity,
        o.id,
        o.label ?? null,
        o.meta ? JSON.stringify(o.meta) : null,
        o.clientId ?? null,
        o.projectId ?? null,
        now,
      );
    }
  }
  notify({ entity: o.entity, id: o.id, action: o.action, by: userId, origin, data: o.data });
}

/** Tells every open tab about a change; delivered after the response is sent. */
export function notify(change: RealtimeChange) {
  // Broadcast payloads are capped (256 KB on the free plan): past that, listeners refetch.
  if (change.data !== undefined && JSON.stringify(change.data).length > 200_000) {
    change = { ...change, data: change.entity === 'sheet' ? { sheetId: change.id, meta: true } : undefined };
  }
  background(broadcast('change', change));
}
