import { categoryPatchSchema, categorySchema } from '../../shared/schemas.ts';
import { all, get, insert, run, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { body, notFound, router } from '../lib/http.ts';
import { mapCategory } from '../lib/queries.ts';
import { newId, nowISO } from '../lib/util.ts';

export const categoryRoutes = router();

const USAGE = `
  CASE c.scope
    WHEN 'project' THEN (SELECT COUNT(*) FROM projects p WHERE p.category_id = c.id)
    WHEN 'note' THEN (SELECT COUNT(*) FROM notes n WHERE n.category_id = c.id)
    ELSE (SELECT COUNT(*) FROM vault_entries v WHERE v.category_id = c.id)
  END AS usage`;

categoryRoutes.get('/', async (c) => {
  const rows = await all(`SELECT c.*, ${USAGE} FROM categories c ORDER BY c.scope, c.position, c.name`);
  return c.json(rows.map(mapCategory));
});

categoryRoutes.post('/', async (c) => {
  const data = await body(c, categorySchema);
  const id = newId();
  const { max } = (await get<{ max: number | null }>('SELECT MAX(position) AS max FROM categories WHERE scope = ?', data.scope))!;
  await insert('categories', { id, ...data, position: (max ?? -1) + 1, created_at: nowISO() });
  const cat = mapCategory((await get(`SELECT c.*, ${USAGE} FROM categories c WHERE c.id = ?`, id))!);
  await record(c, { action: 'created', entity: 'category', id, label: cat.name, meta: { scope: cat.scope } });
  return c.json(cat, 201);
});

categoryRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, categoryPatchSchema);
  if (!(await get('SELECT 1 FROM categories WHERE id = ?', id))) throw notFound('Catégorie');
  await update('categories', id, data);
  const cat = mapCategory((await get(`SELECT c.*, ${USAGE} FROM categories c WHERE c.id = ?`, id))!);
  await record(c, { action: 'updated', entity: 'category', id, label: cat.name, meta: { scope: cat.scope }, coalesce: true });
  return c.json(cat);
});

categoryRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const row = await get<{ name: string; scope: string }>('SELECT name, scope FROM categories WHERE id = ?', id);
  if (!row) throw notFound('Catégorie');
  await run('DELETE FROM categories WHERE id = ?', id);
  await record(c, { action: 'deleted', entity: 'category', id, label: row.name, meta: { scope: row.scope } });
  return c.json({ ok: true });
});
