// Quotes: drafted like invoices, numbered when sent (D-YYYY-NNN), then accepted or declined.
// An accepted quote turns into a draft invoice with the same lines.
import { addDaysISO, computeTotals, todayISO } from '../../shared/invoice.ts';
import { quoteSchema, quoteStatusSchema, type InvoicingSettings, type QuoteInput, type StudioSettings } from '../../shared/schemas.ts';
import type { Invoice, InvoiceItem, Quote, QuoteDetail } from '../../shared/types.ts';
import { all, get, getSetting, insert, run, tx, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { body, HttpError, notFound, router } from '../lib/http.ts';
import { invoiceFileName, invoicePdf } from '../lib/invoice-pdf.ts';
import { activityFor, CLIENT_SELECT, mapClient, mapProject, mapQuote, PROJECT_SELECT, QUOTE_SELECT } from '../lib/queries.ts';
import { newId, nowISO } from '../lib/util.ts';
import { assertRefs, createDraftInvoice, formatInvoiceNumber, snapshotClient } from './invoices.ts';

export const quoteRoutes = router();

const labelOf = (q: { number: string | null; client_name?: string }) => `${q.number ?? 'Devis brouillon'} · ${q.client_name ?? ''}`.trim();
const ctxIds = (q: { client_id: string; project_id: string | null }) => ({ clientId: q.client_id, projectId: q.project_id });

async function writeItems(quoteId: string, items: QuoteInput['items']) {
  await run('DELETE FROM quote_items WHERE quote_id = ?', quoteId);
  if (items.length) {
    const rows = items.map((it, i) => ({ id: newId(), position: i, ...it }));
    await run(
      `INSERT INTO quote_items (id, quote_id, position, description, quantity, unit_price, vat_rate)
       SELECT x.id, ?::text, x.position, x.description, x.quantity, x.unit_price, x.vat_rate
       FROM jsonb_to_recordset(?::text::jsonb) AS x(id text, position int, description text, quantity float8, unit_price int, vat_rate float8)`,
      quoteId,
      JSON.stringify(rows),
    );
  }
  const totals = computeTotals(items);
  await run('UPDATE quotes SET subtotal = ?, vat_total = ?, total = ? WHERE id = ?', totals.subtotal, totals.vat_total, totals.total, quoteId);
}

async function loadQuote(id: string): Promise<Quote | null> {
  const row = await get(`${QUOTE_SELECT} WHERE q.id = ?`, id);
  if (!row) return null;
  const quote = mapQuote(row);
  quote.items = await all<InvoiceItem>('SELECT id, position, description, quantity, unit_price, vat_rate FROM quote_items WHERE quote_id = ? ORDER BY position', id);
  return quote;
}

async function takeNumber(year: number): Promise<string> {
  const settings = await getSetting<InvoicingSettings>('invoicing');
  const prefix = settings?.quote_prefix ?? 'D';
  const key = `quote:${year}`;
  await run('INSERT INTO counters (key, value) VALUES (?, 0) ON CONFLICT (key) DO NOTHING', key);
  for (let guard = 0; guard < 10000; guard++) {
    const { value } = (await get<{ value: number }>('UPDATE counters SET value = value + 1 WHERE key = ? RETURNING value', key))!;
    const number = formatInvoiceNumber(prefix, year, value);
    if (!(await get('SELECT 1 FROM quotes WHERE number = ?', number))) return number;
  }
  throw new HttpError(500, 'Impossible de générer un numéro de devis');
}

async function validityDate(issueDate: string) {
  const days = (await getSetting<InvoicingSettings>('invoicing'))?.quote_validity_days ?? 30;
  return addDaysISO(issueDate, days);
}

quoteRoutes.get('/', async (c) => {
  const today = todayISO();
  const rows = await all(`${QUOTE_SELECT} ORDER BY (q.status = 'draft') DESC, q.issue_date DESC, q.created_at DESC`);
  return c.json(rows.map((r) => mapQuote(r, today)));
});

quoteRoutes.post('/', async (c) => {
  const data = await body(c, quoteSchema);
  await assertRefs(data);
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  const { items, ...fields } = data;
  await tx(async () => {
    await insert('quotes', {
      id,
      ...fields,
      valid_until: fields.valid_until ?? (await validityDate(fields.issue_date)),
      status: 'draft',
      created_by: user.id,
      updated_by: user.id,
      created_at: now,
      updated_at: now,
    });
    await writeItems(id, items);
  });
  const q = (await loadQuote(id))!;
  await record(c, { action: 'created', entity: 'quote', id, label: labelOf(q), meta: { total: q.total }, ...ctxIds(q) });
  return c.json(q, 201);
});

quoteRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  const quote = await loadQuote(id);
  if (!quote) throw notFound('Devis');
  const projectRow = quote.project_id ? await get(`${PROJECT_SELECT} WHERE p.id = ?`, quote.project_id) : null;
  return c.json<QuoteDetail>({
    quote,
    client: mapClient((await get(`${CLIENT_SELECT} WHERE c.id = ?`, quote.client_id))!),
    project: projectRow ? mapProject(projectRow) : null,
    activity: await activityFor("entity_type = 'quote' AND entity_id = ?", [id], 40),
  });
});

quoteRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, quoteSchema);
  const before = await get<{ status: string }>('SELECT status FROM quotes WHERE id = ?', id);
  if (!before) throw notFound('Devis');
  if (before.status === 'accepted' || before.status === 'declined') {
    throw new HttpError(409, `Un devis ${before.status === 'accepted' ? 'accepté' : 'refusé'} ne peut plus être modifié`);
  }
  await assertRefs(data);
  const { items, ...fields } = data;
  await tx(async () => {
    await update('quotes', id, { ...fields, updated_by: c.get('user').id, updated_at: nowISO() });
    await writeItems(id, items);
    if (before.status === 'sent') await run('UPDATE quotes SET client_snapshot = ? WHERE id = ?', JSON.stringify(await snapshotClient(data.client_id)), id);
  });
  const q = (await loadQuote(id))!;
  await record(c, { action: 'updated', entity: 'quote', id, label: labelOf(q), coalesce: true, ...ctxIds(q) });
  return c.json(q);
});

quoteRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const q = await loadQuote(id);
  if (!q) throw notFound('Devis');
  if (q.number) throw new HttpError(409, 'Un devis envoyé est conservé : marquez-le comme refusé plutôt que de le supprimer');
  await run('DELETE FROM quotes WHERE id = ?', id);
  await record(c, { action: 'deleted', entity: 'quote', id, label: labelOf(q), ...ctxIds(q) });
  return c.json({ ok: true });
});

/** Sending gives the quote its number and freezes the client's details. */
quoteRoutes.post('/:id/send', async (c) => {
  const id = c.req.param('id');
  const q = await loadQuote(id);
  if (!q) throw notFound('Devis');
  if (q.status !== 'draft') throw new HttpError(409, 'Ce devis a déjà été envoyé');
  await tx(async () => {
    const number = await takeNumber(Number(q.issue_date.slice(0, 4)));
    await run(
      "UPDATE quotes SET number = ?, status = 'sent', sent_at = ?, client_snapshot = ?, valid_until = COALESCE(valid_until, ?) WHERE id = ?",
      number,
      nowISO(),
      JSON.stringify(await snapshotClient(q.client_id)),
      await validityDate(q.issue_date),
      id,
    );
  });
  const after = (await loadQuote(id))!;
  await record(c, { action: 'sent', entity: 'quote', id, label: labelOf(after), meta: { total: after.total }, ...ctxIds(after) });
  return c.json(after);
});

quoteRoutes.post('/:id/status', async (c) => {
  const id = c.req.param('id');
  const { status } = await body(c, quoteStatusSchema);
  const q = await loadQuote(id);
  if (!q) throw notFound('Devis');
  if (status === 'accepted' || status === 'declined') {
    if (q.status === 'draft') throw new HttpError(409, "Envoyez d'abord le devis");
    if (q.invoice_id && status === 'declined') throw new HttpError(409, 'Ce devis a déjà été facturé');
  }
  if (status === 'draft' && q.number) throw new HttpError(409, 'Un devis envoyé ne repasse pas en brouillon');
  if (status === 'sent' && !q.number) throw new HttpError(409, 'Utilisez « Envoyer » pour numéroter le devis');
  await run('UPDATE quotes SET status = ?, decided_at = ?, updated_by = ?, updated_at = ? WHERE id = ?', status, status === 'accepted' || status === 'declined' ? nowISO() : null, c.get('user').id, nowISO(), id);
  const after = (await loadQuote(id))!;
  await record(c, { action: status === 'accepted' ? 'accepted' : status === 'declined' ? 'declined' : 'reopened', entity: 'quote', id, label: labelOf(after), ...ctxIds(after) });
  return c.json(after);
});

/** Accepts the quote (if needed) and creates a draft invoice with the same lines. */
quoteRoutes.post('/:id/convert', async (c) => {
  const id = c.req.param('id');
  const q = await loadQuote(id);
  if (!q) throw notFound('Devis');
  if (q.invoice_id) throw new HttpError(409, 'Ce devis a déjà été transformé en facture');
  if (q.status === 'declined') throw new HttpError(409, 'Un devis refusé ne peut pas être facturé');
  const user = c.get('user');
  let invoiceId = '';
  await tx(async () => {
    invoiceId = await createDraftInvoice(user.id, {
      client_id: q.client_id,
      project_id: q.project_id,
      subject: q.subject,
      notes: q.number ? `Suivant devis ${q.number} du ${q.issue_date.split('-').reverse().join('/')}.` : q.notes,
      items: (q.items ?? []).map(({ description, quantity, unit_price, vat_rate }) => ({ description, quantity, unit_price, vat_rate })),
    });
    await run(
      "UPDATE quotes SET invoice_id = ?, status = CASE WHEN status = 'draft' THEN status ELSE 'accepted' END, decided_at = COALESCE(decided_at, ?), updated_at = ? WHERE id = ?",
      invoiceId,
      nowISO(),
      nowISO(),
      id,
    );
  });
  const after = (await loadQuote(id))!;
  await record(c, { action: 'converted', entity: 'quote', id, label: labelOf(after), ...ctxIds(after) });
  await record(c, { action: 'created', entity: 'invoice', id: invoiceId, label: `Brouillon · ${after.client_name}`, meta: { total: after.total, from_quote: after.number }, ...ctxIds(after) });
  return c.json({ quote: after, invoice_id: invoiceId }, 201);
});

quoteRoutes.post('/:id/duplicate', async (c) => {
  const q = await loadQuote(c.req.param('id'));
  if (!q) throw notFound('Devis');
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  const today = todayISO();
  await tx(async () => {
    await insert('quotes', {
      id,
      client_id: q.client_id,
      project_id: q.project_id,
      subject: q.subject,
      notes: q.notes,
      issue_date: today,
      valid_until: await validityDate(today),
      status: 'draft',
      created_by: user.id,
      updated_by: user.id,
      created_at: now,
      updated_at: now,
    });
    await writeItems(id, (q.items ?? []).map(({ description, quantity, unit_price, vat_rate }) => ({ description, quantity, unit_price, vat_rate })));
  });
  const after = (await loadQuote(id))!;
  await record(c, { action: 'created', entity: 'quote', id, label: labelOf(after), ...ctxIds(after) });
  return c.json(after, 201);
});

quoteRoutes.get('/:id/pdf', async (c) => {
  const q = await loadQuote(c.req.param('id'));
  if (!q) throw notFound('Devis');
  const studio = await getSetting<StudioSettings>('studio');
  const invoicing = await getSetting<InvoicingSettings>('invoicing');
  if (!studio || !invoicing) throw new HttpError(500, 'Paramètres du studio manquants');
  const client = q.client_snapshot ?? (await snapshotClient(q.client_id));
  // The PDF layout is shared with invoices: validity goes where the due date would be.
  const asInvoice = {
    ...q,
    status: q.status === 'declined' ? 'cancelled' : q.status === 'draft' ? 'draft' : 'sent',
    due_date: q.valid_until,
    payment_method: null,
    paid_total: 0,
  } as unknown as Invoice;
  const pdf = invoicePdf(asInvoice, client, studio, invoicing, 'quote');
  const name = invoiceFileName(q, client.name, 'quote');
  c.header('Content-Type', 'application/pdf');
  c.header('Content-Length', String(pdf.length));
  c.header('Content-Disposition', `${c.req.query('inline') === '1' ? 'inline' : 'attachment'}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  c.header('Cache-Control', 'private, no-store');
  c.header('Content-Security-Policy', "frame-ancestors 'self'");
  return c.body(new Uint8Array(pdf));
});
