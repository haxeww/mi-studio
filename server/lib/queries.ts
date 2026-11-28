// Reusable SELECTs and row → API mappers.
import { displayStatus, todayISO } from '../../shared/invoice.ts';
import type { NoteBlock } from '../../shared/schemas.ts';
import type {
  Activity,
  CalEvent,
  Category,
  Client,
  ClientSnapshot,
  ContactValue,
  DocumentFile,
  Invoice,
  NoteSummary,
  Payment,
  Project,
  Quote,
  TimeEntry,
  TimeSummary,
  VaultEntry,
} from '../../shared/types.ts';
import { all, type Row } from '../db.ts';
import { bool, clientNameSql, parseJSON } from './util.ts';

const s = (v: unknown) => (v === undefined || v === null || v === '' ? null : (v as string));
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const nn = (v: unknown) => (v === null || v === undefined ? null : Number(v));

// Clients
export const CLIENT_SELECT = `
  SELECT c.*,
    (SELECT COUNT(*) FROM projects p WHERE p.client_id = c.id) AS project_count,
    (SELECT COUNT(*) FROM projects p WHERE p.client_id = c.id AND p.status IN ('todo','in_progress','waiting')) AS open_project_count,
    (SELECT COALESCE(SUM(i.subtotal), 0) FROM invoices i WHERE i.client_id = c.id AND i.status IN ('sent','paid')) AS invoiced_total,
    (SELECT COALESCE(SUM(i.paid_total), 0) FROM invoices i WHERE i.client_id = c.id AND i.status IN ('sent','paid')) AS paid_total
  FROM clients c`;

export function mapClient(r: Row): Client {
  return {
    id: r.id as string,
    first_name: s(r.first_name),
    last_name: s(r.last_name),
    company: s(r.company),
    email: s(r.email),
    phone: s(r.phone),
    extra_emails: parseJSON<ContactValue[]>(r.extra_emails, []),
    extra_phones: parseJSON<ContactValue[]>(r.extra_phones, []),
    address: s(r.address),
    postal_code: s(r.postal_code),
    city: s(r.city),
    country: s(r.country),
    siret: s(r.siret),
    website: s(r.website),
    first_contact_date: s(r.first_contact_date),
    status: r.status as Client['status'],
    source: s(r.source),
    notes: s(r.notes),
    created_by: s(r.created_by),
    updated_by: s(r.updated_by),
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    project_count: r.project_count === undefined ? undefined : n(r.project_count),
    open_project_count: r.open_project_count === undefined ? undefined : n(r.open_project_count),
    invoiced_total: r.invoiced_total === undefined ? undefined : n(r.invoiced_total),
    paid_total: r.paid_total === undefined ? undefined : n(r.paid_total),
  };
}

// Projects
export const PROJECT_SELECT = `
  SELECT p.*, ${clientNameSql('c')} AS client_name, cat.name AS category_name, cat.color AS category_color,
    w.project_id AS w_project_id, w.domain AS w_domain, w.registrar AS w_registrar,
    w.domain_purchase_date AS w_domain_purchase_date, w.domain_expiry_date AS w_domain_expiry_date,
    w.host AS w_host, w.site_url AS w_site_url, w.cms AS w_cms, w.tech_notes AS w_tech_notes,
    (SELECT COALESCE(SUM(i.subtotal), 0) FROM invoices i WHERE i.project_id = p.id AND i.status IN ('sent','paid')) AS invoiced_total,
    (SELECT COALESCE(SUM(i.paid_total), 0) FROM invoices i WHERE i.project_id = p.id AND i.status IN ('sent','paid')) AS paid_total,
    (SELECT COUNT(*) FROM documents d WHERE d.project_id = p.id) AS document_count
  FROM projects p
  JOIN clients c ON c.id = p.client_id
  LEFT JOIN categories cat ON cat.id = p.category_id
  LEFT JOIN project_web w ON w.project_id = p.id`;

export function mapProject(r: Row): Project {
  return {
    id: r.id as string,
    name: r.name as string,
    client_id: r.client_id as string,
    category_id: s(r.category_id),
    description: s(r.description),
    price: nn(r.price),
    start_date: s(r.start_date),
    due_date: s(r.due_date),
    delivered_date: s(r.delivered_date),
    status: r.status as Project['status'],
    internal_notes: s(r.internal_notes),
    is_web: bool(r.is_web),
    position: n(r.position),
    created_by: s(r.created_by),
    updated_by: s(r.updated_by),
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    client_name: (r.client_name as string) || 'Client sans nom',
    category_name: s(r.category_name),
    category_color: s(r.category_color),
    web: r.w_project_id
      ? {
          domain: s(r.w_domain),
          registrar: s(r.w_registrar),
          domain_purchase_date: s(r.w_domain_purchase_date),
          domain_expiry_date: s(r.w_domain_expiry_date),
          host: s(r.w_host),
          site_url: s(r.w_site_url),
          cms: s(r.w_cms),
          tech_notes: s(r.w_tech_notes),
        }
      : null,
    invoiced_total: n(r.invoiced_total),
    paid_total: n(r.paid_total),
    document_count: n(r.document_count),
  };
}

// Invoices
export const INVOICE_SELECT = `
  SELECT i.*, ${clientNameSql('c')} AS client_name, p.name AS project_name
  FROM invoices i
  JOIN clients c ON c.id = i.client_id
  LEFT JOIN projects p ON p.id = i.project_id`;

export function mapInvoice(r: Row, today = todayISO()): Invoice {
  const inv = {
    id: r.id as string,
    number: s(r.number),
    client_id: r.client_id as string,
    project_id: s(r.project_id),
    status: r.status as Invoice['status'],
    subject: s(r.subject),
    issue_date: r.issue_date as string,
    due_date: s(r.due_date),
    payment_method: s(r.payment_method) as Invoice['payment_method'],
    notes: s(r.notes),
    subtotal: n(r.subtotal),
    vat_total: n(r.vat_total),
    total: n(r.total),
    paid_total: n(r.paid_total),
    issued_at: s(r.issued_at),
    paid_at: s(r.paid_at),
    cancelled_at: s(r.cancelled_at),
    client_snapshot: parseJSON<ClientSnapshot | null>(r.client_snapshot, null),
    created_by: s(r.created_by),
    updated_by: s(r.updated_by),
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    client_name: (r.client_name as string) || 'Client sans nom',
    project_name: s(r.project_name),
  };
  return { ...inv, display_status: displayStatus(inv, today) };
}

export const PAYMENT_SELECT = `
  SELECT pay.*, i.number AS invoice_number, ${clientNameSql('c')} AS client_name
  FROM payments pay
  JOIN invoices i ON i.id = pay.invoice_id
  JOIN clients c ON c.id = i.client_id`;

export function mapPayment(r: Row): Payment {
  return {
    id: r.id as string,
    invoice_id: r.invoice_id as string,
    amount: n(r.amount),
    date: r.date as string,
    method: r.method as Payment['method'],
    reference: s(r.reference),
    note: s(r.note),
    created_by: s(r.created_by),
    created_at: r.created_at as string,
    invoice_number: s(r.invoice_number),
    client_name: (r.client_name as string) ?? undefined,
  };
}

// Notes
export const NOTE_SELECT = `
  SELECT n.*, ${clientNameSql('c')} AS client_name, p.name AS project_name
  FROM notes n
  LEFT JOIN clients c ON c.id = n.client_id
  LEFT JOIN projects p ON p.id = n.project_id`;

export function noteStats(blocks: NoteBlock[]) {
  const todos = blocks.filter((b) => b.type === 'todo');
  const excerpt = blocks
    .filter((b) => b.text.trim())
    .slice(0, 4)
    .map((b) => b.text.trim())
    .join(' · ')
    .slice(0, 220);
  return { excerpt, todo_total: todos.length, todo_done: todos.filter((t) => t.done).length };
}

export function mapNoteSummary(r: Row): NoteSummary {
  const blocks = parseJSON<NoteBlock[]>(r.content, []);
  return {
    id: r.id as string,
    title: (r.title as string) ?? '',
    ...noteStats(blocks),
    category_id: s(r.category_id),
    pinned: bool(r.pinned),
    client_id: s(r.client_id),
    project_id: s(r.project_id),
    client_name: s(r.client_name),
    project_name: s(r.project_name),
    version: n(r.version),
    created_by: s(r.created_by),
    updated_by: s(r.updated_by),
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
  };
}

export function mapNote(r: Row) {
  return { ...mapNoteSummary(r), content: parseJSON<NoteBlock[]>(r.content, []) };
}

// Events
export const EVENT_SELECT = `
  SELECT e.*, ${clientNameSql('c')} AS client_name, p.name AS project_name
  FROM events e
  LEFT JOIN clients c ON c.id = e.client_id
  LEFT JOIN projects p ON p.id = e.project_id`;

export function mapEvent(r: Row): CalEvent {
  return {
    id: r.id as string,
    title: r.title as string,
    type: r.type as CalEvent['type'],
    date: r.date as string,
    start_time: s(r.start_time),
    end_time: s(r.end_time),
    client_id: s(r.client_id),
    project_id: s(r.project_id),
    description: s(r.description),
    location: s(r.location),
    done: bool(r.done),
    assignee_id: s(r.assignee_id),
    created_by: s(r.created_by),
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    client_name: s(r.client_name),
    project_name: s(r.project_name),
  };
}

// Documents
export const DOCUMENT_SELECT = `
  SELECT d.*, ${clientNameSql('c')} AS client_name, p.name AS project_name, i.number AS invoice_number
  FROM documents d
  LEFT JOIN clients c ON c.id = d.client_id
  LEFT JOIN projects p ON p.id = d.project_id
  LEFT JOIN invoices i ON i.id = d.invoice_id`;

export function mapDocument(r: Row): DocumentFile {
  return {
    id: r.id as string,
    name: r.name as string,
    original_name: r.original_name as string,
    mime: r.mime as string,
    size: n(r.size),
    kind: r.kind as DocumentFile['kind'],
    client_id: s(r.client_id),
    project_id: s(r.project_id),
    invoice_id: s(r.invoice_id),
    description: s(r.description),
    uploaded_by: s(r.uploaded_by),
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    client_name: s(r.client_name),
    project_name: s(r.project_name),
    invoice_number: s(r.invoice_number),
  };
}

// Vault
export const VAULT_SELECT = `
  SELECT v.*, ${clientNameSql('c')} AS client_name, p.name AS project_name
  FROM vault_entries v
  LEFT JOIN clients c ON c.id = v.client_id
  LEFT JOIN projects p ON p.id = v.project_id`;

export function mapVault(r: Row): VaultEntry {
  return {
    id: r.id as string,
    name: r.name as string,
    url: s(r.url),
    description: s(r.description),
    category_id: s(r.category_id),
    client_id: s(r.client_id),
    project_id: s(r.project_id),
    secret: r.secret as string,
    created_by: s(r.created_by),
    updated_by: s(r.updated_by),
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    client_name: s(r.client_name),
    project_name: s(r.project_name),
  };
}

export function vaultMeta(r: Row): Omit<VaultEntry, 'secret'> {
  const { secret: _secret, ...rest } = mapVault(r);
  return rest;
}

// Categories & activity
export function mapCategory(r: Row): Category {
  return {
    id: r.id as string,
    scope: r.scope as Category['scope'],
    name: r.name as string,
    color: r.color as string,
    is_web: bool(r.is_web),
    default_price: nn(r.default_price),
    position: n(r.position),
    usage: r.usage === undefined ? undefined : n(r.usage),
  };
}

export function mapActivity(r: Row): Activity {
  return {
    id: n(r.id),
    user_id: s(r.user_id),
    action: r.action as string,
    entity_type: r.entity_type as string,
    entity_id: s(r.entity_id),
    label: s(r.label),
    meta: parseJSON<Record<string, unknown> | null>(r.meta, null),
    client_id: s(r.client_id),
    project_id: s(r.project_id),
    created_at: r.created_at as string,
  };
}

export async function activityFor(where: string, params: (string | number)[], limit = 50): Promise<Activity[]> {
  const rows = await all(`SELECT * FROM activity WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT ${Number(limit)}`, ...params);
  return rows.map(mapActivity);
}

// Quotes
export const QUOTE_SELECT = `
  SELECT q.*, ${clientNameSql('c')} AS client_name, p.name AS project_name, i.number AS invoice_number
  FROM quotes q
  JOIN clients c ON c.id = q.client_id
  LEFT JOIN projects p ON p.id = q.project_id
  LEFT JOIN invoices i ON i.id = q.invoice_id`;

export function mapQuote(r: Row, today = todayISO()): Quote {
  const status = r.status as Quote['status'];
  const validUntil = s(r.valid_until);
  return {
    id: r.id as string,
    number: s(r.number),
    client_id: r.client_id as string,
    project_id: s(r.project_id),
    status,
    display_status: status === 'sent' && validUntil && validUntil < today ? 'expired' : status,
    subject: s(r.subject),
    issue_date: r.issue_date as string,
    valid_until: validUntil,
    notes: s(r.notes),
    subtotal: n(r.subtotal),
    vat_total: n(r.vat_total),
    total: n(r.total),
    sent_at: s(r.sent_at),
    decided_at: s(r.decided_at),
    invoice_id: s(r.invoice_id),
    invoice_number: s(r.invoice_number),
    client_snapshot: parseJSON<ClientSnapshot | null>(r.client_snapshot, null),
    created_by: s(r.created_by),
    updated_by: s(r.updated_by),
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
    client_name: (r.client_name as string) || 'Client sans nom',
    project_name: s(r.project_name),
  };
}

// Time tracking
export const TIME_SELECT = `
  SELECT t.*, p.name AS project_name, p.client_id, ${clientNameSql('c')} AS client_name, i.number AS invoice_number
  FROM time_entries t
  JOIN projects p ON p.id = t.project_id
  JOIN clients c ON c.id = p.client_id
  LEFT JOIN invoices i ON i.id = t.invoice_id`;

export function mapTime(r: Row): TimeEntry {
  return {
    id: r.id as string,
    project_id: r.project_id as string,
    project_name: r.project_name as string,
    client_id: r.client_id as string,
    client_name: (r.client_name as string) || 'Client sans nom',
    user_id: s(r.user_id),
    date: r.date as string,
    minutes: n(r.minutes),
    description: s(r.description),
    billable: bool(r.billable),
    started_at: s(r.started_at),
    invoice_id: s(r.invoice_id),
    invoice_number: s(r.invoice_number),
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
  };
}

export async function timeSummary(where: string, params: (string | number)[]): Promise<TimeSummary> {
  const entries = (await all(`${TIME_SELECT} WHERE ${where} ORDER BY t.date DESC, t.created_at DESC`, ...params)).map(mapTime);
  const done = entries.filter((e) => !e.started_at);
  const sum = (list: TimeEntry[]) => list.reduce((m, e) => m + e.minutes, 0);
  return {
    entries,
    total_minutes: sum(done),
    billable_minutes: sum(done.filter((e) => e.billable)),
    unbilled_minutes: sum(done.filter((e) => e.billable && !e.invoice_id)),
  };
}
