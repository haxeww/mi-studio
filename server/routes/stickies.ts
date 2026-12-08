// Post-its: small coloured cards holding a short checklist, shared by the whole studio.
// They are quick scratch space, so changes notify open tabs but stay out of the activity log.
import { stickyPatchSchema, stickySchema } from '../../shared/schemas.ts';
import type { Sticky } from '../../shared/types.ts';
import { all, get, insert, run, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { body, notFound, router, type Ctx } from '../lib/http.ts';
import { newId, nowISO } from '../lib/util.ts';

export const stickyRoutes = router();

type Row = Omit<Sticky, 'items'> & { items: string };
const map = (r: Row): Sticky => ({ ...r, items: JSON.parse(r.items) });

async function load(id: string) {
  const row = await get<Row>('SELECT * FROM stickies WHERE id = ?', id);
  return row ? map(row) : null;
}
const changed = (c: Ctx, action: string, id: string, data?: Sticky) => record(c, { action, entity: 'sticky', id, log: false, data });

stickyRoutes.get('/', async (c) => {
  const rows = await all<Row>('SELECT * FROM stickies ORDER BY position, created_at DESC');
  return c.json(rows.map(map));
});

stickyRoutes.post('/', async (c) => {
  const data = await body(c, stickySchema);
  const id = newId();
  const now = nowISO();
  const user = c.get('user').id;
  // New post-its go first.
  const first = await get<{ position: number | null }>('SELECT MIN(position) AS position FROM stickies');
  await insert('stickies', {
    ...data,
    id,
    items: JSON.stringify(data.items),
    position: (first?.position ?? 1) - 1,
    created_by: user,
    updated_by: user,
    created_at: now,
    updated_at: now,
  });
  const sticky = (await load(id))!;
  await changed(c, 'created', id, sticky);
  return c.json(sticky, 201);
});

stickyRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const { items, ...data } = await body(c, stickyPatchSchema);
  if (!(await get('SELECT 1 FROM stickies WHERE id = ?', id))) throw notFound('Post-it');
  await update('stickies', id, {
    ...data,
    items: items ? JSON.stringify(items) : undefined,
    updated_by: c.get('user').id,
    updated_at: nowISO(),
  });
  const sticky = (await load(id))!;
  await changed(c, 'updated', id, sticky);
  return c.json(sticky);
});

stickyRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  if (!(await get('SELECT 1 FROM stickies WHERE id = ?', id))) throw notFound('Post-it');
  await run('DELETE FROM stickies WHERE id = ?', id);
  await changed(c, 'deleted', id);
  return c.json({ ok: true });
});
