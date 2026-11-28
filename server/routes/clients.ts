import { clientPatchSchema, clientSchema } from '../../shared/schemas.ts';
import type { ClientDetail } from '../../shared/types.ts';
import { all, get, insert, run, tx, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { body, HttpError, notFound, router } from '../lib/http.ts';
import {
  activityFor,
  CLIENT_SELECT,
  DOCUMENT_SELECT,
  EVENT_SELECT,
  INVOICE_SELECT,
  mapClient,
  mapDocument,
  mapEvent,
  mapInvoice,
  mapQuote,
  QUOTE_SELECT,
  mapNoteSummary,
  mapPayment,
  mapProject,
  NOTE_SELECT,
  PAYMENT_SELECT,
  PROJECT_SELECT,
  VAULT_SELECT,
  vaultMeta,
} from '../lib/queries.ts';
import { clientDisplayName, newId, nowISO } from '../lib/util.ts';

export const clientRoutes = router();

type ContactList = { value: string; label?: string | null }[] | undefined;
/** Contact lists are stored as JSON text. */
function columns<T extends { extra_emails?: ContactList; extra_phones?: ContactList }>(data: T, creating = false) {
  const json = (list: ContactList) =>
    list === undefined ? (creating ? '[]' : undefined) : JSON.stringify(list.map(({ value, label }) => ({ value, label: label ?? null })));
  return { ...data, extra_emails: json(data.extra_emails), extra_phones: json(data.extra_phones) };
}

clientRoutes.get('/', async (c) => {
  const rows = await all(`${CLIENT_SELECT} ORDER BY c.created_at DESC`);
  return c.json(rows.map(mapClient));
});

clientRoutes.post('/', async (c) => {
  const data = await body(c, clientSchema);
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  await insert('clients', {
    id,
    ...columns(data, true),
    first_contact_date: data.first_contact_date ?? now.slice(0, 10),
    created_by: user.id,
    updated_by: user.id,
    created_at: now,
    updated_at: now,
  });
  const client = mapClient((await get(`${CLIENT_SELECT} WHERE c.id = ?`, id))!);
  await record(c, { action: 'created', entity: 'client', id, label: clientDisplayName(client), clientId: id });
  return c.json(client, 201);
});

clientRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  const row = await get(`${CLIENT_SELECT} WHERE c.id = ?`, id);
  if (!row) throw notFound('Client');
  const detail: ClientDetail = {
    client: mapClient(row),
    projects: (await all(`${PROJECT_SELECT} WHERE p.client_id = ? ORDER BY p.created_at DESC`, id)).map(mapProject),
    invoices: (await all(`${INVOICE_SELECT} WHERE i.client_id = ? ORDER BY i.issue_date DESC, i.created_at DESC`, id)).map((r) =>
      mapInvoice(r),
    ),
    quotes: (await all(`${QUOTE_SELECT} WHERE q.client_id = ? ORDER BY q.issue_date DESC, q.created_at DESC`, id)).map((r) => mapQuote(r)),
    payments: (await all(`${PAYMENT_SELECT} WHERE i.client_id = ? ORDER BY pay.date DESC`, id)).map(mapPayment),
    documents: (await all(
      `${DOCUMENT_SELECT} WHERE d.client_id = ? OR d.project_id IN (SELECT id FROM projects WHERE client_id = ?) ORDER BY d.created_at DESC`,
      id,
      id,
    )).map(mapDocument),
    notes: (await all(
      `${NOTE_SELECT} WHERE n.client_id = ? OR n.project_id IN (SELECT id FROM projects WHERE client_id = ?) ORDER BY n.pinned DESC, n.updated_at DESC`,
      id,
      id,
    )).map(mapNoteSummary),
    events: (await all(
      `${EVENT_SELECT} WHERE e.client_id = ? OR e.project_id IN (SELECT id FROM projects WHERE client_id = ?) ORDER BY e.date DESC`,
      id,
      id,
    )).map(mapEvent),
    vault: (await all(
      `${VAULT_SELECT} WHERE v.client_id = ? OR v.project_id IN (SELECT id FROM projects WHERE client_id = ?) ORDER BY v.name`,
      id,
      id,
    )).map(vaultMeta),
    activity: await activityFor('client_id = ?', [id], 60),
  };
  return c.json(detail);
});

clientRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, clientPatchSchema);
  const before = await get(`SELECT * FROM clients WHERE id = ?`, id);
  if (!before) throw notFound('Client');
  const merged = { ...before, ...data };
  if (!merged.company && !merged.first_name && !merged.last_name) {
    throw new HttpError(422, 'Indiquez au moins un nom ou une entreprise', { last_name: 'Indiquez au moins un nom ou une entreprise' });
  }
  await update('clients', id, { ...columns(data), updated_by: c.get('user').id, updated_at: nowISO() });
  const client = mapClient((await get(`${CLIENT_SELECT} WHERE c.id = ?`, id))!);
  const changed = Object.keys(data).filter((k) => (before as Record<string, unknown>)[k] !== (data as Record<string, unknown>)[k]);
  await record(c, {
    action: data.status && data.status !== before.status ? 'status' : 'updated',
    entity: 'client',
    id,
    label: clientDisplayName(client),
    meta: { fields: changed, status: data.status },
    clientId: id,
    coalesce: !data.status,
  });
  return c.json(client);
});

clientRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const row = await get(`SELECT * FROM clients WHERE id = ?`, id);
  if (!row) throw notFound('Client');
  const { n } = (await get<{ n: number }>("SELECT COUNT(*) AS n FROM invoices WHERE client_id = ? AND status != 'draft'", id))!;
  if (n > 0) {
    throw new HttpError(
      409,
      `Ce client a ${n} facture${n > 1 ? 's' : ''} émise${n > 1 ? 's' : ''}, conservée${n > 1 ? 's' : ''} pour votre comptabilité. Passez-le en « Inactif » pour l'archiver.`,
    );
  }
  await tx(async () => {
    await run("DELETE FROM invoices WHERE client_id = ? AND status = 'draft'", id);
    await run('DELETE FROM clients WHERE id = ?', id);
  });
  await record(c, { action: 'deleted', entity: 'client', id, label: clientDisplayName(row) });
  return c.json({ ok: true });
});
