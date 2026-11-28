import { z } from 'zod';
import { INVOICE_STATUS_LABEL, PAYMENT_METHODS } from '../../shared/constants.ts';
import { addDaysISO, computeTotals, todayISO } from '../../shared/invoice.ts';
import { invoiceReminderSchema, invoiceSchema, invoiceStatusSchema, paymentSchema, type InvoiceInput, type InvoicingSettings, type StudioSettings } from '../../shared/schemas.ts';
import { invoiceFileName, invoicePdf } from '../lib/invoice-pdf.ts';
import type { ClientSnapshot, InvoiceDetail, InvoiceItem, InvoiceReminder, OverdueInvoice } from '../../shared/types.ts';
import { all, get, getSetting, insert, run, tx, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { body, HttpError, notFound, router, validate } from '../lib/http.ts';
import {
  activityFor,
  CLIENT_SELECT,
  DOCUMENT_SELECT,
  INVOICE_SELECT,
  mapClient,
  mapDocument,
  mapInvoice,
  mapPayment,
  mapProject,
  PAYMENT_SELECT,
  PROJECT_SELECT,
} from '../lib/queries.ts';
import { clientDisplayName, newId, nowISO } from '../lib/util.ts';

export const invoiceRoutes = router();

const fmtEUR = (cents: number) =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(cents / 100);

// Helpers
export function formatInvoiceNumber(prefix: string, year: number, seq: number) {
  const num = `${year}-${String(seq).padStart(3, '0')}`;
  return prefix ? `${prefix}-${num}` : num;
}

export async function peekNextNumber(year: number): Promise<{ seq: number; number: string }> {
  const settings = await getSetting<InvoicingSettings>('invoicing');
  const row = await get<{ value: number }>('SELECT value FROM counters WHERE key = ?', `invoice:${year}`);
  const seq = (row?.value ?? 0) + 1;
  return { seq, number: formatInvoiceNumber(settings?.prefix ?? 'MI', year, seq) };
}

async function takeNextNumber(year: number): Promise<string> {
  const settings = await getSetting<InvoicingSettings>('invoicing');
  const key = `invoice:${year}`;
  await run('INSERT INTO counters (key, value) VALUES (?, 0) ON CONFLICT(key) DO NOTHING', key);
  // Skip any number already used (e.g. imported invoices).
  for (let guard = 0; guard < 10000; guard++) {
    const { value } = (await get<{ value: number }>('UPDATE counters SET value = value + 1 WHERE key = ? RETURNING value', key))!;
    const number = formatInvoiceNumber(settings?.prefix ?? 'MI', year, value);
    if (!(await get('SELECT 1 FROM invoices WHERE number = ?', number))) return number;
  }
  throw new HttpError(500, 'Impossible de générer un numéro de facture');
}

export async function snapshotClient(clientId: string): Promise<ClientSnapshot> {
  const c = (await get<Record<string, string | null>>('SELECT * FROM clients WHERE id = ?', clientId))!;
  const contact = [c.first_name, c.last_name].filter(Boolean).join(' ') || null;
  return {
    name: clientDisplayName(c),
    company: c.company,
    contact: c.company ? contact : null,
    email: c.email,
    address: c.address,
    postal_code: c.postal_code,
    city: c.city,
    country: c.country,
    siret: c.siret,
  };
}

export async function writeItems(invoiceId: string, items: InvoiceInput['items']) {
  await run('DELETE FROM invoice_items WHERE invoice_id = ?', invoiceId);
  if (items.length) {
    const rows = items.map((it, i) => ({
      id: newId(),
      position: i,
      description: it.description,
      quantity: it.quantity,
      unit_price: it.unit_price,
      vat_rate: it.vat_rate,
    }));
    await run(
      `INSERT INTO invoice_items (id, invoice_id, position, description, quantity, unit_price, vat_rate)
       SELECT x.id, ?::text, x.position, x.description, x.quantity, x.unit_price, x.vat_rate
       FROM jsonb_to_recordset(?::text::jsonb) AS x(id text, position int, description text, quantity float8, unit_price int, vat_rate float8)`,
      invoiceId,
      JSON.stringify(rows),
    );
  }
  const totals = computeTotals(items);
  await run('UPDATE invoices SET subtotal = ?, vat_total = ?, total = ? WHERE id = ?', totals.subtotal, totals.vat_total, totals.total, invoiceId);
}

/** Recomputes paid_total and moves the invoice between "sent" and "paid". */
async function syncPayments(invoiceId: string) {
  const inv = (await get<{ status: string; total: number }>('SELECT status, total FROM invoices WHERE id = ?', invoiceId))!;
  const { paid, last } = (await get<{ paid: number; last: string | null }>(
    'SELECT COALESCE(SUM(amount), 0) AS paid, MAX(date) AS last FROM payments WHERE invoice_id = ?',
    invoiceId,
  ))!;
  let status = inv.status;
  let paidAt: string | null = null;
  if (status === 'sent' && inv.total > 0 && paid >= inv.total) {
    status = 'paid';
    paidAt = last;
  } else if (status === 'paid' && paid < inv.total) {
    status = 'sent';
  } else if (status === 'paid') {
    paidAt = last;
  }
  await run('UPDATE invoices SET paid_total = ?, status = ?, paid_at = ? WHERE id = ?', paid, status, paidAt, invoiceId);
  return { before: inv.status, after: status };
}

export async function loadInvoice(id: string) {
  const row = await get(`${INVOICE_SELECT} WHERE i.id = ?`, id);
  if (!row) return null;
  const inv = mapInvoice(row);
  inv.items = await all<InvoiceItem>(
    'SELECT id, position, description, quantity, unit_price, vat_rate FROM invoice_items WHERE invoice_id = ? ORDER BY position',
    id,
  );
  inv.payments = (await all(`${PAYMENT_SELECT} WHERE pay.invoice_id = ? ORDER BY pay.date, pay.created_at`, id)).map(mapPayment);
  return inv;
}

export async function assertRefs(data: { client_id: string; project_id?: string | null }) {
  if (!(await get('SELECT 1 FROM clients WHERE id = ?', data.client_id))) {
    throw new HttpError(422, 'Client introuvable', { client_id: 'Client introuvable' });
  }
  if (data.project_id) {
    const p = await get<{ client_id: string }>('SELECT client_id FROM projects WHERE id = ?', data.project_id);
    if (!p) throw new HttpError(422, 'Projet introuvable', { project_id: 'Projet introuvable' });
    if (p.client_id !== data.client_id) {
      throw new HttpError(422, "Ce projet n'appartient pas à ce client", { project_id: "Ce projet n'appartient pas à ce client" });
    }
  }
}

async function issue(id: string) {
  const inv = (await get<{ issue_date: string; client_id: string; due_date: string | null }>(
    'SELECT issue_date, client_id, due_date FROM invoices WHERE id = ?',
    id,
  ))!;
  const year = Number(inv.issue_date.slice(0, 4));
  // French rules: numbering must be continuous *and* chronological within the year.
  const last = (await get<{ d: string | null }>(
    'SELECT MAX(issue_date) AS d FROM invoices WHERE number IS NOT NULL AND substr(issue_date, 1, 4) = ?',
    String(year),
  ))?.d;
  if (last && inv.issue_date < last) {
    const fr = last.split('-').reverse().join('/');
    throw new HttpError(422, `La date d'émission ne peut pas précéder celle de la dernière facture émise (${fr}) : la numérotation doit rester chronologique.`, {
      issue_date: `Au plus tôt le ${fr}`,
    });
  }
  const number = await takeNextNumber(year);
  const terms = (await getSetting<InvoicingSettings>('invoicing'))?.payment_terms_days ?? 30;
  await run(
    "UPDATE invoices SET number = ?, status = 'sent', issued_at = ?, client_snapshot = ?, due_date = COALESCE(due_date, ?) WHERE id = ?",
    number,
    nowISO(),
    JSON.stringify(await snapshotClient(inv.client_id)),
    addDaysISO(inv.issue_date, terms),
    id,
  );
  await syncPayments(id);
  return number;
}

/** Creates a draft invoice (used by quote conversion and time billing). */
export async function createDraftInvoice(
  userId: string,
  data: { client_id: string; project_id: string | null; subject: string | null; notes: string | null; items: InvoiceInput['items'] },
): Promise<string> {
  const id = newId();
  const now = nowISO();
  const terms = (await getSetting<InvoicingSettings>('invoicing'))?.payment_terms_days ?? 30;
  const { items, ...fields } = data;
  await insert('invoices', {
    id,
    ...fields,
    issue_date: todayISO(),
    due_date: addDaysISO(todayISO(), terms),
    status: 'draft',
    created_by: userId,
    updated_by: userId,
    created_at: now,
    updated_at: now,
  });
  await writeItems(id, items);
  return id;
}

export const ctxIds = (inv: { client_id: string; project_id: string | null }) => ({ clientId: inv.client_id, projectId: inv.project_id });
export const labelOf = (inv: { number: string | null; client_name?: string }) =>
  `${inv.number ?? 'Brouillon'} · ${inv.client_name ?? ''}`.trim();

// Routes
invoiceRoutes.get('/', async (c) => {
  const today = todayISO();
  const rows = await all(`${INVOICE_SELECT} ORDER BY (i.status = 'draft') DESC, i.issue_date DESC, i.number DESC, i.created_at DESC`);
  return c.json(rows.map((r) => mapInvoice(r, today)));
});

invoiceRoutes.get('/next-number', async (c) => {
  const year = Number(c.req.query('year')) || new Date().getFullYear();
  return c.json(await peekNextNumber(year));
});

// Payment reminders
const mapReminder = (r: Record<string, unknown>): InvoiceReminder => ({
  id: r.id as string,
  invoice_id: r.invoice_id as string,
  level: Number(r.level),
  note: (r.note as string) ?? null,
  sent_at: r.sent_at as string,
  created_by: (r.created_by as string) ?? null,
});
const remindersOf = async (invoiceId: string) =>
  (await all('SELECT * FROM invoice_reminders WHERE invoice_id = ? ORDER BY sent_at', invoiceId)).map(mapReminder);

/** Unpaid invoices past their due date, most overdue first, with the reminders already sent. */
invoiceRoutes.get('/overdue', async (c) => {
  const today = todayISO();
  const rows = await all(
    `${INVOICE_SELECT} WHERE i.status = 'sent' AND i.paid_total < i.total AND i.due_date < ? ORDER BY i.due_date, i.number`,
    today,
  );
  const reminders = await all(
    `SELECT r.* FROM invoice_reminders r JOIN invoices i ON i.id = r.invoice_id
     WHERE i.status = 'sent' AND i.due_date < ? ORDER BY r.sent_at`,
    today,
  );
  const emails = new Map(
    (await all<{ id: string; email: string | null }>(`SELECT id, email FROM clients WHERE id IN (SELECT client_id FROM invoices WHERE status = 'sent' AND due_date < ?)`, today)).map(
      (r) => [r.id, r.email],
    ),
  );
  const day = 86400_000;
  return c.json<OverdueInvoice[]>(
    rows.map((r) => {
      const invoice = mapInvoice(r, today);
      return {
        invoice,
        client_email: invoice.client_snapshot?.email ?? emails.get(invoice.client_id) ?? null,
        days_late: Math.round((Date.parse(today) - Date.parse(invoice.due_date!)) / day),
        reminders: reminders.filter((x) => x.invoice_id === invoice.id).map(mapReminder),
      };
    }),
  );
});

/** Records that a reminder went out (the e-mail itself is sent from the user's mailbox). */
invoiceRoutes.post('/:id/reminders', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, invoiceReminderSchema);
  const inv = await loadInvoice(id);
  if (!inv) throw notFound('Facture');
  if (inv.status !== 'sent') throw new HttpError(409, 'Seule une facture envoyée et non soldée peut être relancée');
  const reminder: InvoiceReminder = { id: newId(), invoice_id: id, level: data.level, note: data.note ?? null, sent_at: nowISO(), created_by: c.get('user').id };
  await insert('invoice_reminders', { ...reminder });
  await record(c, { action: 'reminded', entity: 'invoice', id, label: labelOf(inv), meta: { level: data.level }, ...ctxIds(inv) });
  return c.json(await remindersOf(id), 201);
});

invoiceRoutes.post('/', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const data = validate(invoiceSchema, raw);
  const issueNow = !!(raw && typeof raw === 'object' && (raw as { issue?: unknown }).issue === true);
  await assertRefs(data);
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  const { items, ...fields } = data;
  let number: string | null = null;
  await tx(async () => {
    await insert('invoices', { id, ...fields, status: 'draft', created_by: user.id, updated_by: user.id, created_at: now, updated_at: now });
    await writeItems(id, items);
    if (issueNow) number = await issue(id);
  });
  const inv = (await loadInvoice(id))!;
  await record(c, {
    action: issueNow ? 'issued' : 'created',
    entity: 'invoice',
    id,
    label: labelOf(inv),
    meta: { total: inv.total, number },
    ...ctxIds(inv),
  });
  return c.json(inv, 201);
});

invoiceRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  const invoice = await loadInvoice(id);
  if (!invoice) throw notFound('Facture');
  const projectRow = invoice.project_id ? await get(`${PROJECT_SELECT} WHERE p.id = ?`, invoice.project_id) : null;
  const detail: InvoiceDetail = {
    invoice,
    client: mapClient((await get(`${CLIENT_SELECT} WHERE c.id = ?`, invoice.client_id))!),
    project: projectRow ? mapProject(projectRow) : null,
    documents: (await all(`${DOCUMENT_SELECT} WHERE d.invoice_id = ? ORDER BY d.created_at DESC`, id)).map(mapDocument),
    activity: await activityFor("entity_type = 'invoice' AND entity_id = ?", [id], 40),
    reminders: await remindersOf(id),
  };
  return c.json(detail);
});

// Real PDF file (download, share sheet on phones, e-mail attachment).
invoiceRoutes.get('/:id/pdf', async (c) => {
  const inv = await loadInvoice(c.req.param('id'));
  if (!inv) throw notFound('Facture');
  const studio = await getSetting<StudioSettings>('studio');
  const invoicing = await getSetting<InvoicingSettings>('invoicing');
  if (!studio || !invoicing) throw new HttpError(500, 'Paramètres du studio manquants');
  const client = inv.client_snapshot ?? await snapshotClient(inv.client_id);
  const pdf = invoicePdf(inv, client, studio, invoicing);
  const name = invoiceFileName(inv, client.name);
  const inline = c.req.query('inline') === '1';
  c.header('Content-Type', 'application/pdf');
  c.header('Content-Length', String(pdf.length));
  c.header('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  c.header('Cache-Control', 'private, no-store');
  c.header('Content-Security-Policy', "frame-ancestors 'self'");
  return c.body(new Uint8Array(pdf));
});

invoiceRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, invoiceSchema);
  const before = await get<{ status: string; client_id: string }>('SELECT status, client_id FROM invoices WHERE id = ?', id);
  if (!before) throw notFound('Facture');
  if (before.status === 'paid' || before.status === 'cancelled') {
    throw new HttpError(409, `Une facture ${before.status === 'paid' ? 'payée' : 'annulée'} ne peut plus être modifiée`);
  }
  await assertRefs(data);
  const { items, ...fields } = data;
  await tx(async () => {
    await update('invoices', id, { ...fields, updated_by: c.get('user').id, updated_at: nowISO() });
    await writeItems(id, items);
    if (before.status === 'sent') {
      await run('UPDATE invoices SET client_snapshot = ? WHERE id = ?', JSON.stringify(await snapshotClient(data.client_id)), id);
      await syncPayments(id);
    }
  });
  const inv = (await loadInvoice(id))!;
  await record(c, { action: 'updated', entity: 'invoice', id, label: labelOf(inv), coalesce: true, ...ctxIds(inv) });
  return c.json(inv);
});

invoiceRoutes.post('/:id/issue', async (c) => {
  const id = c.req.param('id');
  const before = await get<{ status: string }>('SELECT status FROM invoices WHERE id = ?', id);
  if (!before) throw notFound('Facture');
  if (before.status !== 'draft') throw new HttpError(409, 'Cette facture a déjà été émise');
  const number = await tx(async () => await issue(id));
  const inv = (await loadInvoice(id))!;
  await record(c, { action: 'issued', entity: 'invoice', id, label: labelOf(inv), meta: { number, total: inv.total }, ...ctxIds(inv) });
  return c.json(inv);
});

invoiceRoutes.post('/:id/status', async (c) => {
  const id = c.req.param('id');
  const { status } = await body(c, invoiceStatusSchema);
  const before = await get<{ status: string; number: string | null }>('SELECT status, number FROM invoices WHERE id = ?', id);
  if (!before) throw notFound('Facture');
  if (status === 'cancelled') {
    if (before.status === 'draft') throw new HttpError(409, 'Un brouillon se supprime, il ne s’annule pas');
    if (before.status === 'cancelled') throw new HttpError(409, 'Facture déjà annulée');
    await run("UPDATE invoices SET status = 'cancelled', cancelled_at = ?, updated_at = ? WHERE id = ?", nowISO(), nowISO(), id);
  } else if (status === 'sent') {
    if (before.status !== 'cancelled') throw new HttpError(409, 'Seule une facture annulée peut être réactivée');
    await run("UPDATE invoices SET status = 'sent', cancelled_at = NULL, updated_at = ? WHERE id = ?", nowISO(), id);
    await syncPayments(id);
  } else {
    throw new HttpError(409, 'Une facture émise ne peut pas redevenir un brouillon : la numérotation doit rester continue');
  }
  const inv = (await loadInvoice(id))!;
  await record(c, {
    action: 'status',
    entity: 'invoice',
    id,
    label: labelOf(inv),
    meta: { to: inv.status, label: INVOICE_STATUS_LABEL[inv.status] },
    ...ctxIds(inv),
  });
  return c.json(inv);
});

invoiceRoutes.post('/:id/payments', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, paymentSchema);
  const inv0 = await get<{ status: string; total: number; paid_total: number }>('SELECT status, total, paid_total FROM invoices WHERE id = ?', id);
  if (!inv0) throw notFound('Facture');
  if (inv0.status === 'draft') throw new HttpError(409, 'Émettez la facture avant d’enregistrer un paiement');
  if (inv0.status === 'cancelled') throw new HttpError(409, 'Cette facture est annulée');
  const remaining = inv0.total - inv0.paid_total;
  if (data.amount > remaining) {
    throw new HttpError(422, `Le montant dépasse le reste à payer (${fmtEUR(remaining)})`, {
      amount: `Reste à payer : ${fmtEUR(remaining)}`,
    });
  }
  const pid = newId();
  const { after } = await tx(async () => {
    await insert('payments', { id: pid, invoice_id: id, ...data, created_by: c.get('user').id, created_at: nowISO() });
    return await syncPayments(id);
  });
  const inv = (await loadInvoice(id))!;
  await record(c, {
    action: after === 'paid' ? 'paid' : 'payment',
    entity: 'invoice',
    id,
    label: labelOf(inv),
    meta: { amount: data.amount, method: data.method },
    ...ctxIds(inv),
  });
  return c.json(inv, 201);
});

const markPaidSchema = z.object({
  method: z.enum(PAYMENT_METHODS),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
invoiceRoutes.post('/:id/mark-paid', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, markPaidSchema);
  const inv0 = await get<{ status: string; total: number; paid_total: number }>('SELECT status, total, paid_total FROM invoices WHERE id = ?', id);
  if (!inv0) throw notFound('Facture');
  if (inv0.status !== 'sent') throw new HttpError(409, 'Seule une facture envoyée peut être marquée comme payée');
  const remaining = inv0.total - inv0.paid_total;
  await tx(async () => {
    if (remaining > 0) {
      await insert('payments', {
        id: newId(),
        invoice_id: id,
        amount: remaining,
        date: data.date,
        method: data.method,
        note: 'Solde',
        created_by: c.get('user').id,
        created_at: nowISO(),
      });
    }
    await syncPayments(id);
    await run("UPDATE invoices SET status = 'paid', paid_at = COALESCE(paid_at, ?) WHERE id = ?", data.date, id);
  });
  const inv = (await loadInvoice(id))!;
  await record(c, { action: 'paid', entity: 'invoice', id, label: labelOf(inv), meta: { amount: remaining, method: data.method }, ...ctxIds(inv) });
  return c.json(inv);
});

invoiceRoutes.delete('/:id/payments/:pid', async (c) => {
  const id = c.req.param('id');
  const pid = c.req.param('pid');
  const pay = await get<{ amount: number }>('SELECT amount FROM payments WHERE id = ? AND invoice_id = ?', pid, id);
  if (!pay) throw notFound('Paiement');
  await tx(async () => {
    await run('DELETE FROM payments WHERE id = ?', pid);
    await syncPayments(id);
  });
  const inv = (await loadInvoice(id))!;
  await record(c, { action: 'payment_deleted', entity: 'invoice', id, label: labelOf(inv), meta: { amount: pay.amount }, ...ctxIds(inv) });
  return c.json(inv);
});

invoiceRoutes.post('/:id/duplicate', async (c) => {
  const src = await loadInvoice(c.req.param('id'));
  if (!src) throw notFound('Facture');
  const id = newId();
  const now = nowISO();
  const user = c.get('user');
  const today = todayISO();
  const terms = (await getSetting<InvoicingSettings>('invoicing'))?.payment_terms_days ?? 30;
  await tx(async () => {
    await insert('invoices', {
      id,
      client_id: src.client_id,
      project_id: src.project_id,
      subject: src.subject,
      issue_date: today,
      due_date: addDaysISO(today, terms),
      payment_method: src.payment_method,
      notes: src.notes,
      status: 'draft',
      created_by: user.id,
      updated_by: user.id,
      created_at: now,
      updated_at: now,
    });
    await writeItems(id, (src.items ?? []).map(({ description, quantity, unit_price, vat_rate }) => ({ description, quantity, unit_price, vat_rate })));
  });
  const inv = (await loadInvoice(id))!;
  await record(c, { action: 'created', entity: 'invoice', id, label: labelOf(inv), meta: { from: src.number }, ...ctxIds(inv) });
  return c.json(inv, 201);
});

invoiceRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const inv = await loadInvoice(id);
  if (!inv) throw notFound('Facture');
  if (inv.status !== 'draft') {
    throw new HttpError(409, 'Une facture émise ne peut pas être supprimée (obligation de numérotation continue). Annulez-la plutôt.');
  }
  await run('DELETE FROM invoices WHERE id = ?', id);
  await record(c, { action: 'deleted', entity: 'invoice', id, label: labelOf(inv), ...ctxIds(inv) });
  return c.json({ ok: true });
});
