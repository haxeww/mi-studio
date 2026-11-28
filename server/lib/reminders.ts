// Due reminders: calendar events of type 'reminder', notified once at their date and time
// (studio time, Europe/Paris; 09:00 when no time is set). Run every minute by the Cron Trigger.
import { all, run } from '../db.ts';
import { notify } from './audit.ts';
import { activeUserIds, pushTo } from './push.ts';
import { clientNameSql, nowISO } from './util.ts';

export const STUDIO_TZ = 'Europe/Paris';
export const DEFAULT_REMINDER_TIME = '09:00';
/** Older than this when first seen (created in the past, or cron outage): marked, not pushed. */
const STALE_MS = 6 * 3600_000;

/** "YYYY-MM-DD HH:mm" in studio time. */
export function studioNow(at = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: STUDIO_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

export async function processDueReminders(at = new Date()): Promise<number> {
  const now = studioNow(at);
  const stale = studioNow(new Date(at.getTime() - STALE_MS));
  const due = await all<{ id: string; title: string; due: string; assignee_id: string | null; client_name: string | null; project_name: string | null }>(
    `SELECT e.id, e.title, e.date || ' ' || COALESCE(e.start_time, ?) AS due, e.assignee_id,
            ${clientNameSql('c')} AS client_name, p.name AS project_name
     FROM events e
     LEFT JOIN clients c ON c.id = e.client_id
     LEFT JOIN projects p ON p.id = e.project_id
     WHERE e.type = 'reminder' AND e.done = 0 AND e.notified_at IS NULL
       AND e.date || ' ' || COALESCE(e.start_time, ?) <= ?
     ORDER BY 3`,
    DEFAULT_REMINDER_TIME,
    DEFAULT_REMINDER_TIME,
    now,
  );
  let pushed = 0;
  for (const r of due) {
    // Claim it first: a slow push must not make the next run notify twice.
    const claimed = await run('UPDATE events SET notified_at = ? WHERE id = ? AND notified_at IS NULL', nowISO(), r.id);
    if (!claimed.count || r.due < stale) continue;
    const recipients = r.assignee_id ? [r.assignee_id] : await activeUserIds();
    const context = r.project_name ?? r.client_name;
    pushed += await pushTo(recipients, {
      title: `Rappel · ${r.title}`,
      body: context ? `${context} · ${r.due.slice(11)}` : `Prévu à ${r.due.slice(11)}`,
      url: `/reminders?open=${r.id}`,
      tag: `reminder-${r.id}`,
    });
    notify({ entity: 'reminder', id: r.id, action: 'due', by: null, origin: null, data: { title: r.title, assignee_id: r.assignee_id } });
  }
  return pushed;
}
