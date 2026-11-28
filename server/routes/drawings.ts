// Shared whiteboards. The browser runs Excalidraw; the server stores elements one per row and
// merges concurrent edits by element version, so two people drawing at once never overwrite
// each other. Changes are relayed to other tabs through the realtime "change" event.
import { drawingPatchSchema, drawingSchema, drawingSyncSchema } from '../../shared/schemas.ts';
import type { Drawing, DrawingElement, DrawingFile, DrawingSummary } from '../../shared/types.ts';
import { all, get, insert, run, tx, update, type Row } from '../db.ts';
import { record } from '../lib/audit.ts';
import { body, notFound, router } from '../lib/http.ts';
import { newId, nowISO } from '../lib/util.ts';

export const drawingRoutes = router();

const SUMMARY = `
  SELECT d.*, (SELECT COUNT(*) FROM drawing_elements e WHERE e.drawing_id = d.id AND NOT e.deleted) AS element_count
  FROM drawings d`;

function mapSummary(r: Row): DrawingSummary {
  return {
    id: r.id as string,
    name: r.name as string,
    position: Number(r.position),
    background: r.background as string,
    element_count: Number(r.element_count ?? 0),
    updated_by: (r.updated_by as string) ?? null,
    updated_at: r.updated_at as string,
    created_at: r.created_at as string,
  };
}

async function loadDrawing(id: string): Promise<Drawing | null> {
  const row = await get(`${SUMMARY} WHERE d.id = ?`, id);
  if (!row) return null;
  // Text, not jsonb: the rows go back out as they are, without a parse/serialize round trip here.
  // Excalidraw orders elements by their fractional index (byte order).
  const elements = await all<{ data: string }>(
    `SELECT data::text AS data FROM drawing_elements WHERE drawing_id = ? AND NOT deleted ORDER BY data->>'index' COLLATE "C", id`,
    id,
  );
  const files = await all<{ id: string; mime_type: string; data_url: string; created: number }>(
    'SELECT id, mime_type, data_url, created FROM drawing_files WHERE drawing_id = ?',
    id,
  );
  return {
    ...mapSummary(row),
    elements: elements.map((e) => JSON.parse(e.data) as DrawingElement),
    files: Object.fromEntries(
      files.map((f): [string, DrawingFile] => [f.id, { id: f.id, mimeType: f.mime_type, dataURL: f.data_url, created: Number(f.created) }]),
    ),
  };
}

drawingRoutes.get('/', async (c) => {
  const rows = await all(`${SUMMARY} ORDER BY d.position, d.created_at`);
  return c.json(rows.map(mapSummary));
});

drawingRoutes.post('/', async (c) => {
  const data = await body(c, drawingSchema);
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  const { max } = (await get<{ max: number | null }>('SELECT MAX(position) AS max FROM drawings'))!;
  await insert('drawings', { id, name: data.name, position: (max ?? -1) + 1, created_by: user.id, updated_by: user.id, created_at: now, updated_at: now });
  await record(c, { action: 'created', entity: 'drawing', id, label: data.name });
  return c.json(await loadDrawing(id), 201);
});

drawingRoutes.get('/:id', async (c) => {
  const drawing = await loadDrawing(c.req.param('id'));
  if (!drawing) throw notFound('Dessin');
  return c.json(drawing);
});

drawingRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, drawingPatchSchema);
  const before = await get<{ name: string }>('SELECT name FROM drawings WHERE id = ?', id);
  if (!before) throw notFound('Dessin');
  await update('drawings', id, { ...data, updated_by: c.get('user').id, updated_at: nowISO() });
  const renamed = data.name !== undefined && data.name !== before.name;
  const summary = mapSummary((await get(`${SUMMARY} WHERE d.id = ?`, id))!);
  await record(c, {
    action: renamed ? 'renamed' : 'updated',
    entity: 'drawing',
    id,
    label: summary.name,
    meta: renamed ? { from: before.name } : null,
    log: renamed,
    data: { drawingId: id, meta: { name: summary.name, background: summary.background } },
  });
  return c.json(summary);
});

/** Merges changed elements (and new images) into the stored scene. */
drawingRoutes.post('/:id/elements', async (c) => {
  const id = c.req.param('id');
  const { elements, files } = await body(c, drawingSyncSchema);
  const drawing = await get<{ name: string }>('SELECT name FROM drawings WHERE id = ?', id);
  if (!drawing) throw notFound('Dessin');
  const now = nowISO();
  const userId = c.get('user').id;
  const applied = await tx(async () => {
    let rows: { data: string }[] = [];
    if (elements.length) {
      rows = await all<{ data: string }>(
        `INSERT INTO drawing_elements AS cur (drawing_id, id, version, version_nonce, deleted, data, updated_at)
         SELECT ?::text, x.data->>'id', (x.data->>'version')::int, (x.data->>'versionNonce')::bigint,
                COALESCE((x.data->>'isDeleted')::boolean, false), x.data, ?::text
         FROM jsonb_array_elements(?::text::jsonb) AS x(data)
         ON CONFLICT (drawing_id, id) DO UPDATE
           SET version = excluded.version, version_nonce = excluded.version_nonce, deleted = excluded.deleted,
               data = excluded.data, updated_at = excluded.updated_at
           WHERE excluded.version > cur.version
              OR (excluded.version = cur.version AND excluded.version_nonce < cur.version_nonce)
         RETURNING data::text AS data`,
        id,
        now,
        JSON.stringify(dedupe(elements)),
      );
    }
    if (files.length) {
      await run(
        `INSERT INTO drawing_files (drawing_id, id, mime_type, data_url, created)
         SELECT ?::text, f.id, f."mimeType", f."dataURL", f.created
         FROM jsonb_to_recordset(?::text::jsonb) AS f(id text, "mimeType" text, "dataURL" text, created bigint)
         ON CONFLICT (drawing_id, id) DO NOTHING`,
        id,
        JSON.stringify(files),
      );
    }
    if (rows.length || files.length) await run('UPDATE drawings SET updated_at = ?, updated_by = ? WHERE id = ?', now, userId, id);
    return rows.map((r) => JSON.parse(r.data) as DrawingElement);
  });
  if (applied.length || files.length) {
    await record(c, {
      action: 'updated',
      entity: 'drawing',
      id,
      label: drawing.name,
      coalesce: true,
      // Images are not relayed (too large): listeners fetch them when an element needs one.
      data: { drawingId: id, elements: applied, files: files.map((f) => f.id) },
    });
  }
  return c.json({ ok: true, applied: applied.length });
});

/** Keeps the winning copy when the same element appears twice in one batch. */
function dedupe(elements: DrawingElement[]): DrawingElement[] {
  const byId = new Map<string, DrawingElement>();
  for (const e of elements) {
    const prev = byId.get(e.id);
    if (!prev || e.version > prev.version || (e.version === prev.version && e.versionNonce < prev.versionNonce)) byId.set(e.id, e);
  }
  return [...byId.values()];
}

drawingRoutes.post('/:id/duplicate', async (c) => {
  const src = await get<{ name: string; background: string }>('SELECT name, background FROM drawings WHERE id = ?', c.req.param('id'));
  if (!src) throw notFound('Dessin');
  const srcId = c.req.param('id');
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  const name = `${src.name} (copie)`.slice(0, 80);
  await tx(async () => {
    const { max } = (await get<{ max: number | null }>('SELECT MAX(position) AS max FROM drawings'))!;
    await insert('drawings', {
      id,
      name,
      position: (max ?? -1) + 1,
      background: src.background,
      created_by: user.id,
      updated_by: user.id,
      created_at: now,
      updated_at: now,
    });
    await run(
      `INSERT INTO drawing_elements (drawing_id, id, version, version_nonce, deleted, data, updated_at)
       SELECT ?::text, id, version, version_nonce, deleted, data, ?::text FROM drawing_elements WHERE drawing_id = ? AND NOT deleted`,
      id,
      now,
      srcId,
    );
    await run(
      `INSERT INTO drawing_files (drawing_id, id, mime_type, data_url, created)
       SELECT ?::text, id, mime_type, data_url, created FROM drawing_files WHERE drawing_id = ?`,
      id,
      srcId,
    );
  });
  await record(c, { action: 'created', entity: 'drawing', id, label: name, meta: { from: src.name } });
  return c.json(await loadDrawing(id), 201);
});

drawingRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const row = await get<{ name: string }>('SELECT name FROM drawings WHERE id = ?', id);
  if (!row) throw notFound('Dessin');
  await run('DELETE FROM drawings WHERE id = ?', id);
  await record(c, { action: 'deleted', entity: 'drawing', id, label: row.name });
  return c.json({ ok: true });
});
