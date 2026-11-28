import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { DOCUMENT_KINDS, MAX_UPLOAD_BYTES } from '../../shared/constants.ts';
import { documentPatchSchema } from '../../shared/schemas.ts';
import { all, get, insert, run, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { guessMime, isInlineSafe, readFile, removeFile, sanitizeName, storeFile } from '../lib/files.ts';
import { badRequest, body, HttpError, notFound, router, validate } from '../lib/http.ts';
import { DOCUMENT_SELECT, mapDocument } from '../lib/queries.ts';
import { newId, nowISO } from '../lib/util.ts';

export const documentRoutes = router();

const load = async (id: string) => {
  const row = await get(`${DOCUMENT_SELECT} WHERE d.id = ?`, id);
  return row ? mapDocument(row) : null;
};

const uploadFields = z.object({
  kind: z.enum(DOCUMENT_KINDS).default('other'),
  client_id: z.string().max(64).nullable().optional(),
  project_id: z.string().max(64).nullable().optional(),
  invoice_id: z.string().max(64).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
});

/** Resolves and checks links; a project implies its client, an invoice implies both. */
async function resolveLinks(input: { client_id?: string | null; project_id?: string | null; invoice_id?: string | null }) {
  let client_id = input.client_id || null;
  let project_id = input.project_id || null;
  const invoice_id = input.invoice_id || null;
  if (invoice_id) {
    const inv = await get<{ client_id: string; project_id: string | null }>('SELECT client_id, project_id FROM invoices WHERE id = ?', invoice_id);
    if (!inv) throw new HttpError(422, 'Facture introuvable');
    client_id ??= inv.client_id;
    project_id ??= inv.project_id;
  }
  if (project_id) {
    const p = await get<{ client_id: string }>('SELECT client_id FROM projects WHERE id = ?', project_id);
    if (!p) throw new HttpError(422, 'Projet introuvable');
    client_id ??= p.client_id;
  }
  if (client_id && !(await get('SELECT 1 FROM clients WHERE id = ?', client_id))) throw new HttpError(422, 'Client introuvable');
  return { client_id, project_id, invoice_id };
}

documentRoutes.get('/', async (c) => {
  const rows = await all(`${DOCUMENT_SELECT} ORDER BY d.created_at DESC`);
  return c.json(rows.map(mapDocument));
});

documentRoutes.post(
  '/',
  bodyLimit({
    // Workers accept request bodies up to 100 MB on the free plan.
    maxSize: MAX_UPLOAD_BYTES * 2,
    onError: () => {
      throw new HttpError(413, 'Envoi trop volumineux');
    },
  }),
  async (c) => {
    const form = await c.req.parseBody({ all: true });
    const rawFiles = ([] as unknown[]).concat(form.file ?? []);
    const files = rawFiles.filter((f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f);
    if (!files.length) throw badRequest('Aucun fichier reçu');
    const str = (k: string) => (typeof form[k] === 'string' && (form[k] as string).trim() ? (form[k] as string).trim() : null);
    const fields = validate(uploadFields, {
      kind: str('kind') ?? undefined,
      client_id: str('client_id'),
      project_id: str('project_id'),
      invoice_id: str('invoice_id'),
      description: str('description'),
    });
    const links = await resolveLinks(fields);
    const user = c.get('user');
    const created = [];
    for (const file of files) {
      if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(413, `« ${file.name} » dépasse ${MAX_UPLOAD_BYTES / 1024 / 1024} Mo`);
      const id = newId();
      const now = nowISO();
      const name = sanitizeName(file.name);
      const mime = guessMime(name, file.type);
      const key = await storeFile(file, mime);
      try {
        await insert('documents', {
          id,
          name,
          file_key: key,
          original_name: name,
          mime,
          size: file.size,
          kind: fields.kind,
          ...links,
          description: fields.description ?? null,
          uploaded_by: user.id,
          created_at: now,
          updated_at: now,
        });
      } catch (err) {
        await removeFile(key);
        throw err;
      }
      const doc = (await load(id))!;
      created.push(doc);
      await record(c, {
        action: 'uploaded',
        entity: 'document',
        id,
        label: doc.name,
        meta: { kind: doc.kind, size: doc.size },
        clientId: doc.client_id,
        projectId: doc.project_id,
      });
    }
    return c.json(created, 201);
  },
);

documentRoutes.get('/:id/file', async (c) => {
  const row = await get<{ file_key: string; name: string; mime: string; size: number }>(
    'SELECT file_key, name, mime, size FROM documents WHERE id = ?',
    c.req.param('id'),
  );
  if (!row) throw notFound('Document');
  const stream = await readFile(row.file_key);
  if (!stream) throw notFound('Fichier');
  const download = c.req.query('download') === '1' || !isInlineSafe(row.mime);
  c.header('Content-Type', download ? 'application/octet-stream' : row.mime);
  c.header('Content-Length', String(row.size));
  c.header('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(row.name)}`);
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Cache-Control', 'private, max-age=300');
  // Untrusted content: sandbox everything except PDFs, which need the browser's built-in viewer.
  c.header(
    'Content-Security-Policy',
    row.mime === 'application/pdf' && !download ? "frame-ancestors 'self'" : "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
  );
  return c.body(stream);
});

documentRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, documentPatchSchema);
  const before = await load(id);
  if (!before) throw notFound('Document');
  const linksTouched = data.client_id !== undefined || data.project_id !== undefined || data.invoice_id !== undefined;
  const links = linksTouched
    ? await resolveLinks({
        client_id: data.client_id !== undefined ? data.client_id : before.client_id,
        project_id: data.project_id !== undefined ? data.project_id : before.project_id,
        invoice_id: data.invoice_id !== undefined ? data.invoice_id : before.invoice_id,
      })
    : {};
  await update('documents', id, {
    name: data.name ? sanitizeName(data.name) : undefined,
    kind: data.kind,
    description: data.description,
    ...links,
    updated_at: nowISO(),
  });
  const doc = (await load(id))!;
  await record(c, { action: 'updated', entity: 'document', id, label: doc.name, coalesce: true, clientId: doc.client_id, projectId: doc.project_id });
  return c.json(doc);
});

documentRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const row = await get<{ file_key: string; name: string; client_id: string | null; project_id: string | null }>(
    'SELECT file_key, name, client_id, project_id FROM documents WHERE id = ?',
    id,
  );
  if (!row) throw notFound('Document');
  await run('DELETE FROM documents WHERE id = ?', id);
  await removeFile(row.file_key);
  await record(c, { action: 'deleted', entity: 'document', id, label: row.name, clientId: row.client_id, projectId: row.project_id });
  return c.json({ ok: true });
});
