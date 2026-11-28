import { notePatchSchema, noteSchema } from '../../shared/schemas.ts';
import { all, get, insert, run, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { body, notFound, router } from '../lib/http.ts';
import { mapNote, mapNoteSummary, NOTE_SELECT } from '../lib/queries.ts';
import { newId, nowISO } from '../lib/util.ts';

export const noteRoutes = router();

const load = async (id: string) => {
  const row = await get(`${NOTE_SELECT} WHERE n.id = ?`, id);
  return row ? mapNote(row) : null;
};
const ctx = async (n: { client_id: string | null; project_id: string | null }) => {
  let clientId = n.client_id;
  if (!clientId && n.project_id) clientId = (await get<{ client_id: string }>('SELECT client_id FROM projects WHERE id = ?', n.project_id))?.client_id ?? null;
  return { clientId, projectId: n.project_id };
};

noteRoutes.get('/', async (c) => {
  const rows = await all(`${NOTE_SELECT} ORDER BY n.pinned DESC, n.updated_at DESC`);
  return c.json(rows.map(mapNoteSummary));
});

noteRoutes.post('/', async (c) => {
  const data = await body(c, noteSchema);
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  await insert('notes', {
    ...data,
    id,
    content: JSON.stringify(data.content),
    version: 1,
    created_by: user.id,
    updated_by: user.id,
    created_at: now,
    updated_at: now,
  });
  const note = (await load(id))!;
  await record(c, { action: 'created', entity: 'note', id, label: note.title || 'Sans titre', ...await ctx(note), data: note });
  return c.json(note, 201);
});

noteRoutes.get('/:id', async (c) => {
  const note = await load(c.req.param('id'));
  if (!note) throw notFound('Note');
  return c.json(note);
});

/**
 * Optimistic concurrency: the client sends the version it edited from.
 * On mismatch we answer 409 with the current note so the client can merge block-by-block and retry.
 */
noteRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const { base_version, content, ...data } = await body(c, notePatchSchema);
  const current = await get<{ version: number }>('SELECT version FROM notes WHERE id = ?', id);
  if (!current) throw notFound('Note');
  if (base_version !== undefined && base_version !== current.version) {
    return c.json({ error: { message: 'La note a été modifiée entre-temps', conflict: true }, note: await load(id) }, 409);
  }
  await update('notes', id, {
    ...data,
    content: content ? JSON.stringify(content) : undefined,
    version: current.version + 1,
    updated_by: c.get('user').id,
    updated_at: nowISO(),
  });
  const note = (await load(id))!;
  const metaOnly = content === undefined && data.title === undefined;
  await record(c, {
    action: data.pinned !== undefined && metaOnly ? (data.pinned ? 'pinned' : 'unpinned') : 'updated',
    entity: 'note',
    id,
    label: note.title || 'Sans titre',
    coalesce: true,
    ...await ctx(note),
    data: note,
  });
  return c.json(note);
});

noteRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const note = await load(id);
  if (!note) throw notFound('Note');
  await run('DELETE FROM notes WHERE id = ?', id);
  await record(c, { action: 'deleted', entity: 'note', id, label: note.title || 'Sans titre', ...await ctx(note) });
  return c.json({ ok: true });
});
