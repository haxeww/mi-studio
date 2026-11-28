// Time tracking: manual entries and one running timer per person; billable time turns into
// invoice lines at an hourly rate.
import { todayISO } from '../../shared/invoice.ts';
import { timeEntryPatchSchema, timeEntrySchema, timeInvoiceSchema, timerStartSchema, type InvoicingSettings } from '../../shared/schemas.ts';
import type { TimeEntry } from '../../shared/types.ts';
import { all, get, getSetting, insert, run, tx, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { body, HttpError, notFound, router, type Ctx } from '../lib/http.ts';
import { mapTime, TIME_SELECT } from '../lib/queries.ts';
import { newId, nowISO } from '../lib/util.ts';
import { createDraftInvoice } from './invoices.ts';

export const timeRoutes = router();

const hours = (minutes: number) => Math.round((minutes / 60) * 100) / 100;
export const formatDuration = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`;
};

async function load(id: string): Promise<TimeEntry | null> {
  const row = await get(`${TIME_SELECT} WHERE t.id = ?`, id);
  return row ? mapTime(row) : null;
}
async function projectCtx(projectId: string) {
  const p = await get<{ client_id: string; name: string }>('SELECT client_id, name FROM projects WHERE id = ?', projectId);
  if (!p) throw new HttpError(422, 'Projet introuvable', { project_id: 'Projet introuvable' });
  return p;
}
const changed = (c: Ctx, action: string, e: TimeEntry, log = true) =>
  record(c, {
    action,
    entity: 'time',
    id: e.id,
    label: e.project_name,
    meta: { minutes: e.minutes, duration: formatDuration(e.minutes) },
    clientId: e.client_id,
    projectId: e.project_id,
    log,
  });

/** Stops the caller's running timer, if any, adding the elapsed time. */
async function stopRunning(userId: string): Promise<string | null> {
  const running = await get<{ id: string; started_at: string; minutes: number }>('SELECT id, started_at, minutes FROM time_entries WHERE user_id = ? AND started_at IS NOT NULL', userId);
  if (!running) return null;
  const elapsed = Math.max(1, Math.round((Date.now() - Date.parse(running.started_at)) / 60_000));
  await run('UPDATE time_entries SET minutes = ?, started_at = NULL, updated_at = ? WHERE id = ?', Math.min(24 * 60, running.minutes + elapsed), nowISO(), running.id);
  return running.id;
}

timeRoutes.get('/', async (c) => {
  const where: string[] = [];
  const params: string[] = [];
  const project = c.req.query('project');
  const user = c.req.query('user');
  const from = c.req.query('from');
  const to = c.req.query('to');
  if (project) where.push('t.project_id = ?') && params.push(project);
  if (user) where.push('t.user_id = ?') && params.push(user);
  if (from) where.push('t.date >= ?') && params.push(from);
  if (to) where.push('t.date <= ?') && params.push(to);
  const rows = await all(`${TIME_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY t.date DESC, t.created_at DESC LIMIT 1000`, ...params);
  return c.json(rows.map(mapTime));
});

timeRoutes.get('/running', async (c) => {
  const row = await get(`${TIME_SELECT} WHERE t.user_id = ? AND t.started_at IS NOT NULL`, c.get('user').id);
  return c.json(row ? mapTime(row) : null);
});

timeRoutes.post('/', async (c) => {
  const data = await body(c, timeEntrySchema);
  await projectCtx(data.project_id);
  const id = newId();
  const now = nowISO();
  await insert('time_entries', { id, ...data, user_id: c.get('user').id, created_at: now, updated_at: now });
  const e = (await load(id))!;
  await changed(c, 'created', e);
  return c.json(e, 201);
});

timeRoutes.post('/start', async (c) => {
  const data = await body(c, timerStartSchema);
  await projectCtx(data.project_id);
  const user = c.get('user');
  const id = newId();
  const now = nowISO();
  let stopped: string | null = null;
  await tx(async () => {
    stopped = await stopRunning(user.id);
    await insert('time_entries', { id, project_id: data.project_id, description: data.description ?? null, user_id: user.id, date: todayISO(), minutes: 0, billable: true, started_at: now, created_at: now, updated_at: now });
  });
  if (stopped) {
    const prev = await load(stopped);
    if (prev) await changed(c, 'tracked', prev);
  }
  const e = (await load(id))!;
  await changed(c, 'started', e, false);
  return c.json(e, 201);
});

timeRoutes.post('/stop', async (c) => {
  const id = await stopRunning(c.get('user').id);
  if (!id) throw new HttpError(409, 'Aucun chronomètre en cours');
  const e = (await load(id))!;
  await changed(c, 'tracked', e);
  return c.json(e);
});

timeRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const data = await body(c, timeEntryPatchSchema);
  const before = await load(id);
  if (!before) throw notFound('Saisie');
  if (before.invoice_id && (data.minutes !== undefined || data.billable !== undefined || data.project_id !== undefined)) {
    throw new HttpError(409, `Ce temps figure déjà sur la facture ${before.invoice_number ?? ''}`.trim());
  }
  if (data.project_id) await projectCtx(data.project_id);
  await update('time_entries', id, { ...data, updated_at: nowISO() });
  const e = (await load(id))!;
  await changed(c, 'updated', e);
  return c.json(e);
});

timeRoutes.delete('/:id', async (c) => {
  const e = await load(c.req.param('id'));
  if (!e) throw notFound('Saisie');
  if (e.invoice_id) throw new HttpError(409, `Ce temps figure déjà sur la facture ${e.invoice_number ?? ''}`.trim());
  await run('DELETE FROM time_entries WHERE id = ?', e.id);
  await changed(c, 'deleted', e);
  return c.json({ ok: true });
});

/** Puts the project's unbilled billable time on a new draft invoice. */
timeRoutes.post('/invoice', async (c) => {
  const data = await body(c, timeInvoiceSchema);
  const project = await projectCtx(data.project_id);
  const entries = (
    await all(`${TIME_SELECT} WHERE t.project_id = ? AND t.billable = 1 AND t.invoice_id IS NULL AND t.started_at IS NULL AND t.minutes > 0 ORDER BY t.date, t.created_at`, data.project_id)
  ).map(mapTime);
  if (!entries.length) throw new HttpError(409, 'Aucun temps facturable à facturer sur ce projet');
  const total = entries.reduce((m, e) => m + e.minutes, 0);
  const fr = (d: string) => d.split('-').reverse().join('/');
  const vat = (await getSetting<InvoicingSettings>('invoicing'))?.default_vat_rate ?? 0;
  const items =
    data.detail === 'total'
      ? [{ description: `Temps passé · ${project.name} (${fr(entries[0].date)} – ${fr(entries.at(-1)!.date)})`, quantity: hours(total), unit_price: data.hourly_rate, vat_rate: vat }]
      : entries.map((e) => ({ description: `${fr(e.date)} · ${e.description ?? project.name}`, quantity: hours(e.minutes), unit_price: data.hourly_rate, vat_rate: vat }));
  const user = c.get('user');
  let invoiceId = '';
  await tx(async () => {
    invoiceId = await createDraftInvoice(user.id, { client_id: project.client_id, project_id: data.project_id, subject: project.name, notes: null, items });
    await run('UPDATE time_entries SET invoice_id = ?, updated_at = ? WHERE id IN (SELECT jsonb_array_elements_text(?::text::jsonb))', invoiceId, nowISO(), JSON.stringify(entries.map((e) => e.id)));
  });
  await record(c, {
    action: 'created',
    entity: 'invoice',
    id: invoiceId,
    label: `Brouillon · ${project.name}`,
    meta: { from_time: formatDuration(total) },
    clientId: project.client_id,
    projectId: data.project_id,
  });
  return c.json({ invoice_id: invoiceId, minutes: total, entries: entries.length }, 201);
});
