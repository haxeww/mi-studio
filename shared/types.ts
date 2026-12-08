// API response shapes shared by server and interface.
import type {
  CategoryScope,
  ClientStatus,
  DocumentKind,
  EventType,
  InvoiceDisplayStatus,
  InvoiceStatus,
  PaymentMethod,
  ProjectStatus,
  QuoteDisplayStatus,
  QuoteStatus,
  UserRole,
} from './constants.ts';
import type { CellFormat, NoteBlock, InvoicingSettings, StickyColor, StudioSettings } from './schemas.ts';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  color: string;
  active: boolean;
  created_at: string;
  last_seen_at: string | null;
}

export interface Category {
  id: string;
  scope: CategoryScope;
  name: string;
  color: string;
  is_web: boolean;
  default_price: number | null;
  position: number;
  usage?: number;
}

export interface ContactValue {
  value: string;
  label?: string | null;
}

export interface Client {
  id: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
  extra_emails: ContactValue[];
  extra_phones: ContactValue[];
  address: string | null;
  postal_code: string | null;
  city: string | null;
  country: string | null;
  siret: string | null;
  website: string | null;
  first_contact_date: string | null;
  status: ClientStatus;
  source: string | null;
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  // aggregates (list + detail)
  project_count?: number;
  open_project_count?: number;
  invoiced_total?: number;
  paid_total?: number;
}

export interface ProjectWeb {
  domain: string | null;
  registrar: string | null;
  domain_purchase_date: string | null;
  domain_expiry_date: string | null;
  host: string | null;
  site_url: string | null;
  cms: string | null;
  tech_notes: string | null;
}

export interface Project {
  id: string;
  name: string;
  client_id: string;
  category_id: string | null;
  description: string | null;
  price: number | null;
  start_date: string | null;
  due_date: string | null;
  delivered_date: string | null;
  status: ProjectStatus;
  internal_notes: string | null;
  is_web: boolean;
  position: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  client_name?: string;
  category_name?: string | null;
  category_color?: string | null;
  web?: ProjectWeb | null;
  invoiced_total?: number;
  paid_total?: number;
  document_count?: number;
}

export interface InvoiceItem {
  id: string;
  position: number;
  description: string;
  quantity: number;
  unit_price: number;
  vat_rate: number;
}

export interface Payment {
  id: string;
  invoice_id: string;
  amount: number;
  date: string;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
  invoice_number?: string | null;
  client_name?: string;
}

export interface ClientSnapshot {
  name: string;
  company: string | null;
  contact: string | null;
  email: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  country: string | null;
  siret: string | null;
}

export interface Invoice {
  id: string;
  number: string | null;
  client_id: string;
  project_id: string | null;
  status: InvoiceStatus;
  display_status: InvoiceDisplayStatus;
  subject: string | null;
  issue_date: string;
  due_date: string | null;
  payment_method: PaymentMethod | null;
  notes: string | null;
  subtotal: number;
  vat_total: number;
  total: number;
  paid_total: number;
  issued_at: string | null;
  paid_at: string | null;
  cancelled_at: string | null;
  client_snapshot: ClientSnapshot | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  client_name?: string;
  project_name?: string | null;
  items?: InvoiceItem[];
  payments?: Payment[];
}

export interface NoteSummary {
  id: string;
  title: string;
  excerpt: string;
  todo_total: number;
  todo_done: number;
  category_id: string | null;
  pinned: boolean;
  client_id: string | null;
  project_id: string | null;
  client_name: string | null;
  project_name: string | null;
  version: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Note extends NoteSummary {
  content: NoteBlock[];
}

export interface SheetSummary {
  id: string;
  name: string;
  position: number;
  row_count: number;
  col_count: number;
  cell_count: number;
  updated_by: string | null;
  updated_at: string;
  created_at: string;
}

export interface SheetCell {
  r: number;
  c: number;
  v: string;
  f: CellFormat | null;
}

export interface Sheet extends SheetSummary {
  col_widths: Record<string, number>;
  header_row: boolean;
  cells: SheetCell[];
}

export interface DrawingSummary {
  id: string;
  name: string;
  position: number;
  background: string;
  element_count: number;
  updated_by: string | null;
  updated_at: string;
  created_at: string;
}

/** An Excalidraw element as stored: opaque apart from the fields used to merge. */
export interface DrawingElement {
  id: string;
  version: number;
  versionNonce: number;
  isDeleted?: boolean;
  [key: string]: unknown;
}

export interface DrawingFile {
  id: string;
  mimeType: string;
  dataURL: string;
  created: number;
}

export interface Drawing extends DrawingSummary {
  elements: DrawingElement[];
  files: Record<string, DrawingFile>;
}

export interface ChatMessage {
  id: string;
  user_id: string | null;
  body: string;
  created_at: string;
  edited_at: string | null;
}

export interface ChatPage {
  messages: ChatMessage[];
  has_more: boolean;
  /** Where each member stopped reading (read receipts). */
  reads: Record<string, string>;
}

export interface InvoiceReminder {
  id: string;
  invoice_id: string;
  level: number;
  note: string | null;
  sent_at: string;
  created_by: string | null;
}

export interface OverdueInvoice {
  invoice: Invoice;
  client_email: string | null;
  days_late: number;
  reminders: InvoiceReminder[];
}

export interface CalEvent {
  id: string;
  title: string;
  type: EventType;
  date: string;
  start_time: string | null;
  end_time: string | null;
  client_id: string | null;
  project_id: string | null;
  description: string | null;
  location: string | null;
  done: boolean;
  /** Reminders: who it is for (null: everyone). */
  assignee_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  client_name?: string | null;
  project_name?: string | null;
}

export type CalendarItemKind = 'event' | 'project_due' | 'invoice_due' | 'domain_expiry';

export interface CalendarItem {
  key: string;
  kind: CalendarItemKind;
  date: string;
  time: string | null;
  title: string;
  subtitle: string | null;
  href: string;
  done: boolean;
  event?: CalEvent;
  event_type?: EventType;
  amount?: number;
}

export interface DocumentFile {
  id: string;
  name: string;
  original_name: string;
  mime: string;
  size: number;
  kind: DocumentKind;
  client_id: string | null;
  project_id: string | null;
  invoice_id: string | null;
  description: string | null;
  uploaded_by: string | null;
  created_at: string;
  updated_at: string;
  client_name?: string | null;
  project_name?: string | null;
  invoice_number?: string | null;
}

export interface VaultConfig {
  configured: boolean;
  salt: string | null;
  iterations: number | null;
  verifier: string | null;
}

export interface VaultEntry {
  id: string;
  name: string;
  url: string | null;
  description: string | null;
  category_id: string | null;
  client_id: string | null;
  project_id: string | null;
  secret: string;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  client_name?: string | null;
  project_name?: string | null;
}

export interface VaultSecret {
  username: string;
  password: string;
  notes: string;
}

export interface Activity {
  id: number;
  user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  label: string | null;
  meta: Record<string, unknown> | null;
  client_id: string | null;
  project_id: string | null;
  created_at: string;
}

export interface PresenceEntry {
  user_id: string;
  path: string | null;
  label: string | null;
  at: string;
}

export interface Settings {
  studio: StudioSettings;
  invoicing: InvoicingSettings & { next_number: number; year: number };
}

export interface MonthPoint {
  month: string; // YYYY-MM
  invoiced: number; // HT, cents
  collected: number; // TTC, cents
}

export interface DashboardData {
  counts: {
    clients: number;
    clients_new_30d: number;
    projects_open: number;
    projects_in_progress: number;
    projects_done: number;
    projects_done_30d: number;
  };
  revenue: {
    invoiced_ht: number;
    invoiced_ht_year: number;
    collected: number;
    pending: number;
    overdue: number;
    overdue_count: number;
  };
  series: MonthPoint[];
  latest_invoices: Invoice[];
  upcoming: CalendarItem[];
  latest_clients: Client[];
  active_projects: Project[];
  activity: Activity[];
}

export interface FinanceData {
  from: string;
  to: string;
  invoiced_ht: number;
  invoiced_ttc: number;
  invoice_count: number;
  collected: number;
  outstanding: number;
  overdue: number;
  overdue_count: number;
  average_invoice: number;
  series: MonthPoint[];
  by_category: { id: string | null; name: string; color: string | null; amount: number }[];
  by_client: { id: string; name: string; amount: number; count: number }[];
  by_method: { method: PaymentMethod; amount: number }[];
  outstanding_invoices: Invoice[];
  payments: Payment[];
}

export interface SearchResults {
  clients: { id: string; title: string; subtitle: string | null }[];
  projects: { id: string; title: string; subtitle: string | null }[];
  invoices: { id: string; title: string; subtitle: string | null }[];
  notes: { id: string; title: string; subtitle: string | null }[];
  documents: { id: string; title: string; subtitle: string | null }[];
  vault: { id: string; title: string; subtitle: string | null }[];
}

export interface ClientDetail {
  client: Client;
  projects: Project[];
  invoices: Invoice[];
  quotes: Quote[];
  payments: Payment[];
  documents: DocumentFile[];
  notes: NoteSummary[];
  events: CalEvent[];
  vault: Omit<VaultEntry, 'secret'>[];
  activity: Activity[];
}

export interface ProjectDetail {
  project: Project;
  client: Client;
  invoices: Invoice[];
  quotes: Quote[];
  time: TimeSummary;
  documents: DocumentFile[];
  notes: NoteSummary[];
  events: CalEvent[];
  vault: Omit<VaultEntry, 'secret'>[];
  activity: Activity[];
}

export interface InvoiceDetail {
  invoice: Invoice;
  client: Client;
  project: Project | null;
  documents: DocumentFile[];
  activity: Activity[];
  reminders: InvoiceReminder[];
}

export interface AuthState {
  needsSetup: boolean;
  user: User | null;
}

export interface SessionInfo {
  id: string;
  created_at: string;
  last_used_at: string;
  expires_at: string | null;
  ip: string | null;
  user_agent: string | null;
  current: boolean;
}

export interface BackupInfo {
  name: string;
  size: number;
  created_at: string;
}

export type RealtimeChange = {
  entity: string;
  id: string | null;
  action: string;
  by: string | null;
  origin: string | null;
  data?: unknown;
};

export interface Quote {
  id: string;
  number: string | null;
  client_id: string;
  project_id: string | null;
  status: QuoteStatus;
  display_status: QuoteDisplayStatus;
  subject: string | null;
  issue_date: string;
  valid_until: string | null;
  notes: string | null;
  subtotal: number;
  vat_total: number;
  total: number;
  sent_at: string | null;
  decided_at: string | null;
  invoice_id: string | null;
  invoice_number: string | null;
  client_snapshot: ClientSnapshot | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  client_name?: string;
  project_name?: string | null;
  items?: InvoiceItem[];
}

export interface QuoteDetail {
  quote: Quote;
  client: Client;
  project: Project | null;
  activity: Activity[];
}

export interface TimeEntry {
  id: string;
  project_id: string;
  project_name: string;
  client_id: string;
  client_name: string;
  user_id: string | null;
  date: string;
  minutes: number;
  description: string | null;
  billable: boolean;
  /** Set while the timer runs. */
  started_at: string | null;
  invoice_id: string | null;
  invoice_number: string | null;
  created_at: string;
  updated_at: string;
}

export interface TimeSummary {
  entries: TimeEntry[];
  total_minutes: number;
  billable_minutes: number;
  /** Billable time not on an invoice yet. */
  unbilled_minutes: number;
}

export interface StickyItem {
  id: string;
  text: string;
  done: boolean;
}
export interface Sticky {
  id: string;
  title: string;
  color: StickyColor;
  items: StickyItem[];
  position: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}
