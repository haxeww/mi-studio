// Activity journal ("who did what, when") + realtime change notification.
import { get, run } from '../db.ts';
import type { Ctx } from './http.ts';
import { broadcastChange } from './realtime.ts';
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

export function record(c: Ctx | null, o: RecordOptions) {
  const userId = c ? c.get('user')?.id ?? null : null;
  const origin = c ? c.get('clientId') : null;
  if (o.log !== false) {
    const now = nowISO();
    let merged = false;
    if (o.coalesce && o.id) {
      const prev = get<{ id: number; created_at: string }>(
        `SELECT id, created_at FROM activity
         WHERE user_id IS ? AND entity_type = ? AND entity_id = ? AND action = ?
         ORDER BY id DESC LIMIT 1`,
        userId,
        o.entity,
        o.id,
        o.action,
      );
      if (prev && Date.now() - Date.parse(prev.created_at) < COALESCE_MS) {
        run('UPDATE activity SET created_at = ?, label = ? WHERE id = ?', now, o.label ?? null, prev.id);
        merged = true;
      }
    }
    if (!merged) {
      run(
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
  broadcastChange({ entity: o.entity, id: o.id, action: o.action, by: userId, origin, data: o.data });
}
