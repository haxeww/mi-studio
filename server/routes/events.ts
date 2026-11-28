import { eventPatchSchema, eventSchema } from '../../shared/schemas.ts';
import { get, insert, run, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { body, notFound, router } from '../lib/http.ts';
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

eventRoutes.post('/', async (c) => {
  const data = await body(c, eventSchema);
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  await insert('events', { id, ...data, created_by: user.id, updated_by: user.id, created_at: now, updated_at: now });
  const ev = (await load(id))!;
  await record(c, { action: 'created', entity: 'event', id, label: ev.title, meta: { date: ev.date }, ...await ctx(ev) });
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
  await update('events', id, { ...data, updated_by: c.get('user').id, updated_at: nowISO() });
  const ev = (await load(id))!;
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
