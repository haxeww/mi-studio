import { eventPatchSchema, eventSchema } from '../../shared/schemas.ts';
import { all, background, get, insert, run, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { body, notFound, router, type Ctx } from '../lib/http.ts';
import { pushTo } from '../lib/push.ts';
import { EVENT_SELECT, mapEvent } from '../lib/queries.ts';
import { newId, nowISO } from '../lib/util.ts';

export const eventRoutes = router();

const load = async (id: string) => {
  const row = await get(`${EVENT_SELECT} WHERE e.id = ?`, id);
  return row ? mapEvent(row) : null;
};
const ctx = async (e: { client_id: string | null; project_id: string | null }) => {
  let clientId = e.client_id;
  if (!clientId && e.project_id) clientId = (await get<{ client_id: string }>('SELECT client_id FROM projects WHERE id = ?', e.project_id))?.client_id ?? null;
  return { clientId, projectId: e.project_id };
};

/** Tells someone a reminder was set for them by someone else. */
function pushAssigned(c: Ctx, ev: { id: string; title: string; type: string; date: string; start_time: string | null; assignee_id: string | null }) {
  const user = c.get('user');
  if (ev.type !== 'reminder' || !ev.assignee_id || ev.assignee_id === user.id) return;
  const when = ev.date.split('-').reverse().join('/') + (ev.start_time ? ` à ${ev.start_time}` : '');
  background(pushTo([ev.assignee_id], { title: `${user.name} vous a ajouté un rappel`, body: `${ev.title} · ${when}`, url: `/reminders?open=${ev.id}`, tag: `reminder-${ev.id}` }));
}

/** Reminders: everything still open, plus what was done in the last 30 days. */
eventRoutes.get('/reminders', async (c) => {
  const since = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
  const rows = await all(
    `${EVENT_SELECT} WHERE e.type = 'reminder' AND (e.done = 0 OR e.date >= ?) ORDER BY e.done, e.date, e.start_time NULLS FIRST, e.created_at`,
    since,
  );
  return c.json(rows.map(mapEvent));
});

eventRoutes.post('/', async (c) => {
  const data = await body(c, eventSchema);
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  await insert('events', { id, ...data, created_by: user.id, updated_by: user.id, created_at: now, updated_at: now });
  const ev = (await load(id))!;
  await record(c, { action: 'created', entity: 'event', id, label: ev.title, meta: { date: ev.date }, ...await ctx(ev) });
  pushAssigned(c, ev);
  return c.json(ev, 201);
});

eventRoutes.get('/:id', async (c) => {
  const ev = await load(c.req.param('id'));
  if (!ev) throw notFound('Événement');
  return c.json(ev);
});

eventRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, eventPatchSchema);
  const before = await load(id);
  if (!before) throw notFound('Événement');
  // A reminder moved in time, or reopened, is due again.
  const rescheduled =
    (data.date !== undefined && data.date !== before.date) ||
    (data.start_time !== undefined && data.start_time !== before.start_time) ||
    (data.type !== undefined && data.type !== before.type) ||
    (data.done === false && before.done);
  await update('events', id, { ...data, updated_by: c.get('user').id, updated_at: nowISO() });
  if (rescheduled) await run('UPDATE events SET notified_at = NULL WHERE id = ?', id);
  const ev = (await load(id))!;
  if (data.assignee_id !== undefined && data.assignee_id !== before.assignee_id) pushAssigned(c, ev);
  const toggled = data.done !== undefined && data.done !== before.done && Object.keys(data).length === 1;
  await record(c, {
    action: toggled ? (ev.done ? 'completed' : 'reopened') : 'updated',
    entity: 'event',
    id,
    label: ev.title,
    meta: { date: ev.date },
    coalesce: !toggled,
    ...await ctx(ev),
  });
  return c.json(ev);
});

eventRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const ev = await load(id);
  if (!ev) throw notFound('Événement');
  await run('DELETE FROM events WHERE id = ?', id);
  await record(c, { action: 'deleted', entity: 'event', id, label: ev.title, ...await ctx(ev) });
  return c.json({ ok: true });
});
