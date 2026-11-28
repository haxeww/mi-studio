// Read-only aggregates: dashboard, finance, calendar feed, global search, activity journal.
import { addDaysISO, todayISO } from '../../shared/invoice.ts';
import type {
  CalendarItem,
  DashboardData,
  FinanceData,
  MonthPoint,
  SearchResults,
} from '../../shared/types.ts';
import { all, get } from '../db.ts';
import { HttpError, router } from '../lib/http.ts';
import {
  CLIENT_SELECT,
  EVENT_SELECT,
  INVOICE_SELECT,
  mapActivity,
  mapClient,
  mapEvent,
  mapInvoice,
  mapPayment,
  mapProject,
  PAYMENT_SELECT,
  PROJECT_SELECT,
} from '../lib/queries.ts';
import { clientNameSql, likePattern } from '../lib/util.ts';

export const insightRoutes = router();

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const endY = Number(to.slice(0, 4));
  const endM = Number(to.slice(5, 7));
  while ((y < endY || (y === endY && m <= endM)) && out.length < 240) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

async function monthSeries(from: string, to: string): Promise<MonthPoint[]> {
  const invoiced = new Map(
    (await all<{ m: string; v: number }>(
      `SELECT substr(issue_date, 1, 7) AS m, SUM(subtotal) AS v FROM invoices
       WHERE status IN ('sent','paid') AND issue_date BETWEEN ? AND ? GROUP BY m`,
      from,
      to,
    )).map((r) => [r.m, r.v]),
  );
  const collected = new Map(
    (await all<{ m: string; v: number }>(
      `SELECT substr(date, 1, 7) AS m, SUM(amount) AS v FROM payments WHERE date BETWEEN ? AND ? GROUP BY m`,
      from,
      to,
    )).map((r) => [r.m, r.v]),
  );
  return monthsBetween(from, to).map((month) => ({
    month,
    invoiced: invoiced.get(month) ?? 0,
    collected: collected.get(month) ?? 0,
  }));
}

export async function calendarItems(from: string, to: string): Promise<CalendarItem[]> {
  const items: CalendarItem[] = [];
  for (const e of (await all(`${EVENT_SELECT} WHERE e.date BETWEEN ? AND ?`, from, to)).map(mapEvent)) {
    items.push({
      key: `event:${e.id}`,
      kind: 'event',
      date: e.date,
      time: e.start_time,
      title: e.title,
      subtitle: e.project_name ?? e.client_name ?? e.location,
      href: `/calendar?event=${e.id}`,
      done: e.done,
      event: e,
      event_type: e.type,
    });
  }
  for (const p of await all<Record<string, string>>(
    `SELECT p.id, p.name, p.status, p.due_date, p.delivered_date, ${clientNameSql('c')} AS client_name
     FROM projects p JOIN clients c ON c.id = p.client_id
     WHERE (p.status IN ('todo','in_progress','waiting') AND p.due_date BETWEEN ? AND ?)
        OR (p.status = 'done' AND p.delivered_date BETWEEN ? AND ?)`,
    from,
    to,
    from,
    to,
  )) {
    const done = p.status === 'done';
    items.push({
      key: `project:${p.id}`,
      kind: 'project_due',
      date: done ? p.delivered_date : p.due_date,
      time: null,
      title: `${done ? 'Livré' : 'Livraison'} · ${p.name}`,
      subtitle: p.client_name,
      href: `/projects/${p.id}`,
      done,
    });
  }
  for (const i of await all<Record<string, string | number>>(
    `SELECT i.id, i.number, i.due_date, i.total, i.paid_total, ${clientNameSql('c')} AS client_name
     FROM invoices i JOIN clients c ON c.id = i.client_id
     WHERE i.status IN ('sent','paid') AND i.due_date BETWEEN ? AND ?`,
    from,
    to,
  )) {
    const remaining = Number(i.total) - Number(i.paid_total);
    items.push({
      key: `invoice:${i.id}`,
      kind: 'invoice_due',
      date: i.due_date as string,
      time: null,
      title: `Échéance · ${i.number}`,
      subtitle: i.client_name as string,
      href: `/invoices/${i.id}`,
      done: remaining <= 0,
      amount: remaining > 0 ? remaining : Number(i.total),
    });
  }
  for (const w of await all<Record<string, string>>(
    `SELECT w.project_id, w.domain, w.domain_expiry_date, p.name, ${clientNameSql('c')} AS client_name
     FROM project_web w JOIN projects p ON p.id = w.project_id JOIN clients c ON c.id = p.client_id
     WHERE w.domain_expiry_date BETWEEN ? AND ? AND p.status != 'cancelled'`,
    from,
    to,
  )) {
    items.push({
      key: `domain:${w.project_id}`,
      kind: 'domain_expiry',
      date: w.domain_expiry_date,
      time: null,
      title: `Renouvellement · ${w.domain || w.name}`,
      subtitle: w.client_name,
      href: `/projects/${w.project_id}?tab=web`,
      done: false,
    });
  }
  return items.sort((a, b) => (a.date + (a.time ?? '99')).localeCompare(b.date + (b.time ?? '99')));
}

// Dashboard
insightRoutes.get('/dashboard', async (c) => {
  const today = todayISO();
  const d30 = addDaysISO(today, -30);
  const yearStart = `${today.slice(0, 4)}-01-01`;

  const twelveAgo = (() => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - 11);
    return todayISO(d);
  })();

  // One statement for every figure: the database is a network hop away.
  const k = (await get<Record<string, number>>(
    `SELECT
       (SELECT COUNT(*) FROM clients) AS clients,
       (SELECT COUNT(*) FROM clients WHERE created_at >= ?) AS clients_new_30d,
       COUNT(*) FILTER (WHERE status IN ('todo','in_progress','waiting')) AS projects_open,
       COUNT(*) FILTER (WHERE status = 'in_progress') AS projects_in_progress,
       COUNT(*) FILTER (WHERE status = 'done') AS projects_done,
       COUNT(*) FILTER (WHERE status = 'done' AND delivered_date >= ?) AS projects_done_30d,
       (SELECT COALESCE(SUM(subtotal), 0) FROM invoices WHERE status IN ('sent','paid')) AS invoiced_ht,
       (SELECT COALESCE(SUM(subtotal), 0) FROM invoices WHERE status IN ('sent','paid') AND issue_date >= ?) AS invoiced_ht_year,
       (SELECT COALESCE(SUM(amount), 0) FROM payments) AS collected,
       (SELECT COALESCE(SUM(total - paid_total), 0) FROM invoices WHERE status = 'sent') AS pending,
       (SELECT COALESCE(SUM(total - paid_total), 0) FROM invoices WHERE status = 'sent' AND due_date < ?) AS overdue,
       (SELECT COUNT(*) FROM invoices WHERE status = 'sent' AND due_date < ? AND paid_total < total) AS overdue_count
     FROM projects`,
    d30,
    d30,
    yearStart,
    today,
    today,
  ))!;

  const [calendar, series, latestInvoices, latestClients, activeProjects, activity] = await Promise.all([
    calendarItems(addDaysISO(today, -90), addDaysISO(today, 30)),
    monthSeries(twelveAgo, today),
    all(`${INVOICE_SELECT} WHERE i.status != 'draft' ORDER BY i.issue_date DESC, i.number DESC LIMIT 6`),
    all(`${CLIENT_SELECT} ORDER BY c.created_at DESC LIMIT 5`),
    all(
      `${PROJECT_SELECT} WHERE p.status IN ('in_progress','waiting','todo')
       ORDER BY CASE p.status WHEN 'in_progress' THEN 0 WHEN 'waiting' THEN 1 ELSE 2 END, p.due_date IS NULL, p.due_date LIMIT 6`,
    ),
    all('SELECT * FROM activity ORDER BY created_at DESC, id DESC LIMIT 14'),
  ]);
  const upcoming = calendar
    .filter((it) => !it.done && (it.date >= today || it.kind === 'invoice_due' || it.kind === 'project_due'))
    .slice(0, 9);

  const data: DashboardData = {
    counts: {
      clients: k.clients,
      clients_new_30d: k.clients_new_30d,
      projects_open: k.projects_open,
      projects_in_progress: k.projects_in_progress,
      projects_done: k.projects_done,
      projects_done_30d: k.projects_done_30d,
    },
    revenue: {
      invoiced_ht: k.invoiced_ht,
      invoiced_ht_year: k.invoiced_ht_year,
      collected: k.collected,
      pending: k.pending,
      overdue: k.overdue,
      overdue_count: k.overdue_count,
    },
    series,
    latest_invoices: latestInvoices.map((r) => mapInvoice(r, today)),
    upcoming,
    latest_clients: latestClients.map(mapClient),
    active_projects: activeProjects.map(mapProject),
    activity: activity.map(mapActivity),
  };
  return c.json(data);
});

// Finance
insightRoutes.get('/finance', async (c) => {
  const today = todayISO();
  const from = c.req.query('from') ?? `${today.slice(0, 4)}-01-01`;
  const to = c.req.query('to') ?? today;
  if (!isoDate.test(from) || !isoDate.test(to) || from > to) throw new HttpError(400, 'Période invalide');

  const agg = (await get<{ ht: number; ttc: number; n: number }>(
    `SELECT COALESCE(SUM(subtotal), 0) AS ht, COALESCE(SUM(total), 0) AS ttc, COUNT(*) AS n
     FROM invoices WHERE status IN ('sent','paid') AND issue_date BETWEEN ? AND ?`,
    from,
    to,
  ))!;
  const outstandingRows = (await all(
    `${INVOICE_SELECT} WHERE i.status = 'sent' AND i.paid_total < i.total ORDER BY i.due_date IS NULL, i.due_date`,
  )).map((r) => mapInvoice(r, today));

  const data: FinanceData = {
    from,
    to,
    invoiced_ht: agg.ht,
    invoiced_ttc: agg.ttc,
    invoice_count: agg.n,
    collected: (await get<{ v: number }>('SELECT COALESCE(SUM(amount), 0) AS v FROM payments WHERE date BETWEEN ? AND ?', from, to))!.v,
    outstanding: outstandingRows.reduce((s, i) => s + i.total - i.paid_total, 0),
    overdue: outstandingRows.filter((i) => i.display_status === 'overdue').reduce((s, i) => s + i.total - i.paid_total, 0),
    overdue_count: outstandingRows.filter((i) => i.display_status === 'overdue').length,
    average_invoice: agg.n ? Math.round(agg.ht / agg.n) : 0,
    series: await monthSeries(from, to),
    by_category: (await all<{ id: string | null; name: string | null; color: string | null; amount: number }>(
      `SELECT cat.id, cat.name, cat.color, SUM(i.subtotal) AS amount
       FROM invoices i
       LEFT JOIN projects p ON p.id = i.project_id
       LEFT JOIN categories cat ON cat.id = p.category_id
       WHERE i.status IN ('sent','paid') AND i.issue_date BETWEEN ? AND ?
       GROUP BY cat.id ORDER BY amount DESC`,
      from,
      to,
    )).map((r) => ({ ...r, name: r.name ?? 'Sans catégorie' })),
    by_client: await all<{ id: string; name: string; amount: number; count: number }>(
      `SELECT c.id, ${clientNameSql('c')} AS name, SUM(i.subtotal) AS amount, COUNT(*) AS count
       FROM invoices i JOIN clients c ON c.id = i.client_id
       WHERE i.status IN ('sent','paid') AND i.issue_date BETWEEN ? AND ?
       GROUP BY c.id ORDER BY amount DESC LIMIT 8`,
      from,
      to,
    ),
    by_method: await all<{ method: FinanceData['by_method'][number]['method']; amount: number }>(
      `SELECT method, SUM(amount) AS amount FROM payments WHERE date BETWEEN ? AND ? GROUP BY method ORDER BY amount DESC`,
      from,
      to,
    ),
    outstanding_invoices: outstandingRows,
    payments: (await all(`${PAYMENT_SELECT} WHERE pay.date BETWEEN ? AND ? ORDER BY pay.date DESC, pay.created_at DESC LIMIT 100`, from, to)).map(
      mapPayment,
    ),
  };
  return c.json(data);
});

// Calendar feed
insightRoutes.get('/calendar', async (c) => {
  const from = c.req.query('from') ?? '';
  const to = c.req.query('to') ?? '';
  if (!isoDate.test(from) || !isoDate.test(to) || from > to) throw new HttpError(400, 'Période invalide');
  return c.json(await calendarItems(from, to));
});

// Search
insightRoutes.get('/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 100);
  const empty: SearchResults = { clients: [], projects: [], invoices: [], notes: [], documents: [], vault: [] };
  if (!q) return c.json(empty);
  const like = likePattern(q);
  const E = "ESCAPE '\\'";
  const res: SearchResults = {
    clients: await all<{ id: string; title: string; subtitle: string | null }>(
      `SELECT c.id, ${clientNameSql('c')} AS title, COALESCE(c.email, c.phone, c.city) AS subtitle FROM clients c
       WHERE c.company ILIKE ? ${E} OR c.first_name ILIKE ? ${E} OR c.last_name ILIKE ? ${E} OR c.email ILIKE ? ${E} OR c.phone ILIKE ? ${E}
          OR c.extra_emails ILIKE ? ${E} OR c.extra_phones ILIKE ? ${E}
          OR (COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')) ILIKE ? ${E}
       ORDER BY c.updated_at DESC LIMIT 6`,
      like, like, like, like, like, like, like, like,
    ),
    projects: await all(
      `SELECT p.id, p.name AS title, ${clientNameSql('c')} AS subtitle FROM projects p JOIN clients c ON c.id = p.client_id
       LEFT JOIN project_web w ON w.project_id = p.id
       WHERE p.name ILIKE ? ${E} OR w.domain ILIKE ? ${E} OR w.site_url ILIKE ? ${E} ORDER BY p.updated_at DESC LIMIT 6`,
      like, like, like,
    ),
    invoices: await all(
      `SELECT i.id, COALESCE(i.number, 'Brouillon') AS title, ${clientNameSql('c')} || COALESCE(' · ' || i.subject, '') AS subtitle
       FROM invoices i JOIN clients c ON c.id = i.client_id
       WHERE i.number ILIKE ? ${E} OR i.subject ILIKE ? ${E} OR c.company ILIKE ? ${E} OR c.last_name ILIKE ? ${E}
       ORDER BY i.issue_date DESC LIMIT 6`,
      like, like, like, like,
    ),
    notes: await all(
      `SELECT id, CASE WHEN title = '' THEN 'Sans titre' ELSE title END AS title, NULL AS subtitle FROM notes
       WHERE title ILIKE ? ${E} OR content ILIKE ? ${E} ORDER BY updated_at DESC LIMIT 6`,
      like, like,
    ),
    documents: await all(
      `SELECT id, name AS title, original_name AS subtitle FROM documents
       WHERE name ILIKE ? ${E} OR original_name ILIKE ? ${E} OR description ILIKE ? ${E} ORDER BY created_at DESC LIMIT 6`,
      like, like, like,
    ),
    vault: await all(
      `SELECT id, name AS title, url AS subtitle FROM vault_entries WHERE name ILIKE ? ${E} OR url ILIKE ? ${E} ORDER BY name LIMIT 6`,
      like, like,
    ),
  } as SearchResults;
  return c.json(res);
});

// Activity journal
insightRoutes.get('/activity', async (c) => {
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 60));
  const before = c.req.query('before') || null;
  const user = c.req.query('user') || null;
  const entity = c.req.query('entity') || null;
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (before) {
    where.push('created_at < ?');
    params.push(before);
  }
  if (user) {
    where.push('user_id = ?');
    params.push(user);
  }
  if (entity) {
    where.push('entity_type = ?');
    params.push(entity);
  }
  const rows = await all(
    `SELECT * FROM activity ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC, id DESC LIMIT ${limit}`,
    ...params,
  );
  return c.json(rows.map(mapActivity));
});
