import { eventPatchSchema, eventSchema } from '../../shared/schemas.ts';
import { get, insert, run, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { body, notFound, router } from '../lib/http.ts';
import { EVENT_SELECT, mapEvent } from '../lib/queries.ts';
import { newId, nowISO } from '../lib/util.ts';

export const eventRoutes = router();

const load = (id: string) => {
  const row = get(`${EVENT_SELECT} WHERE e.id = ?`, id);
  return row ? mapEvent(row) : null;
};
const ctx = (e: { client_id: string | null; project_id: string | null }) => {
  let clientId = e.client_id;
  if (!clientId && e.project_id) clientId = get<{ client_id: string }>('SELECT client_id FROM projects WHERE id = ?', e.project_id)?.client_id ?? null;
  return { clientId, projectId: e.project_id };
};

eventRoutes.post('/', async (c) => {
  const data = await body(c, eventSchema);
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  insert('events', { id, ...data, created_by: user.id, updated_by: user.id, created_at: now, updated_at: now });
  const ev = load(id)!;
  record(c, { action: 'created', entity: 'event', id, label: ev.title, meta: { date: ev.date }, ...ctx(ev) });
  return c.json(ev, 201);
});

eventRoutes.get('/:id', (c) => {
  const ev = load(c.req.param('id'));
  if (!ev) throw notFound('Événement');
  return c.json(ev);
});

eventRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, eventPatchSchema);
  const before = load(id);
  if (!before) throw notFound('Événement');
  update('events', id, { ...data, updated_by: c.get('user').id, updated_at: nowISO() });
  const ev = load(id)!;
  const toggled = data.done !== undefined && data.done !== before.done && Object.keys(data).length === 1;
  record(c, {
    action: toggled ? (ev.done ? 'completed' : 'reopened') : 'updated',
    entity: 'event',
    id,
    label: ev.title,
    meta: { date: ev.date },
    coalesce: !toggled,
    ...ctx(ev),
  });
  return c.json(ev);
});

eventRoutes.delete('/:id', (c) => {
  const id = c.req.param('id');
  const ev = load(id);
  if (!ev) throw notFound('Événement');
  run('DELETE FROM events WHERE id = ?', id);
  record(c, { action: 'deleted', entity: 'event', id, label: ev.title, ...ctx(ev) });
  return c.json({ ok: true });
});
