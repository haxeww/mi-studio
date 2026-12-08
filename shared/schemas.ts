// Validation schemas shared by the API (authoritative) and the forms (instant feedback).
import { z } from 'zod';
import {
  CATEGORY_SCOPES,
  CLIENT_STATUSES,
  DOCUMENT_KINDS,
  EVENT_TYPES,
  NOTE_BLOCK_TYPES,
  PAYMENT_METHODS,
  PROJECT_STATUSES,
  USER_ROLES,
} from './constants.ts';

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

export const optText = (max = 5000) =>
  z.preprocess(blank, z.string().trim().max(max, `${max} caractères maximum`).nullable().optional());
export const reqText = (label: string, max = 200) =>
  z.string({ error: `${label} est requis` }).trim().min(1, `${label} est requis`).max(max, `${max} caractères maximum`);
export const optDate = z.preprocess(
  blank,
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide').nullable().optional(),
);
export const reqDate = (label = 'La date') =>
  z.string({ error: `${label} est requise` }).regex(/^\d{4}-\d{2}-\d{2}$/, `${label} est requise`);
export const optTime = z.preprocess(blank, z.string().regex(/^\d{2}:\d{2}$/, 'Heure invalide').nullable().optional());
export const optId = z.preprocess(blank, z.string().max(64).nullable().optional());
export const cents = z.number({ error: 'Montant invalide' }).int().min(0, 'Montant invalide').max(10_000_000_000);
export const optCents = z.preprocess((v) => (v === '' ? null : v), cents.nullable().optional());
const optEmail = z.preprocess(
  blank,
  z.string().trim().toLowerCase().max(200).email('Adresse e-mail invalide').nullable().optional(),
);
const optUrl = z.preprocess(blank, z.string().trim().max(500).nullable().optional());
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Couleur invalide');

// Auth & users
export const passwordRule = z
  .string()
  .min(10, 'Au moins 10 caractères')
  .max(200, '200 caractères maximum');

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Adresse e-mail invalide'),
  password: z.string().min(1, 'Mot de passe requis').max(200),
});

export const setupSchema = z.object({
  name: reqText('Le nom', 80),
  email: z.string().trim().toLowerCase().email('Adresse e-mail invalide'),
  password: passwordRule,
});

export const userCreateSchema = setupSchema.extend({
  role: z.enum(USER_ROLES).default('member'),
});

export const userUpdateSchema = z.object({
  name: reqText('Le nom', 80).optional(),
  email: z.string().trim().toLowerCase().email('Adresse e-mail invalide').optional(),
  color: color.optional(),
  role: z.enum(USER_ROLES).optional(),
  active: z.boolean().optional(),
});

export const passwordChangeSchema = z.object({
  current: z.string().min(1, 'Mot de passe actuel requis'),
  next: passwordRule,
});

export const passwordResetSchema = z.object({ password: passwordRule });

// Clients
const contactLabel = optText(60);
/** Additional addresses and numbers, each with an optional label ("Comptabilité", "Perso"…). */
const extraEmails = z
  .array(z.object({ value: z.string().trim().toLowerCase().max(200).email('Adresse e-mail invalide'), label: contactLabel }))
  .max(10, '10 adresses maximum');
const extraPhones = z
  .array(z.object({ value: z.string().trim().min(1, 'Numéro vide').max(40), label: contactLabel }))
  .max(10, '10 numéros maximum');
const clientShape = {
  first_name: optText(80),
  last_name: optText(80),
  company: optText(160),
  email: optEmail,
  phone: optText(40),
  extra_emails: extraEmails.optional(),
  extra_phones: extraPhones.optional(),
  address: optText(300),
  postal_code: optText(20),
  city: optText(100),
  country: optText(80),
  siret: z.preprocess(
    (v) => (typeof v === 'string' ? (v.replace(/\s+/g, '') === '' ? null : v.replace(/\s+/g, '')) : v),
    z.string().regex(/^\d{14}$/, 'Le SIRET contient 14 chiffres').nullable().optional(),
  ),
  website: optUrl,
  first_contact_date: optDate,
  status: z.enum(CLIENT_STATUSES),
  source: optText(120),
  notes: optText(20000),
};

// NB: defaults live only in the *create* schemas. In zod 4 a default inside .partial()
// still fires for missing keys, which would silently overwrite fields on PATCH.
export const clientSchema = z.object({ ...clientShape, status: clientShape.status.default('active') }).refine(
  (c) => !!(c.company || c.first_name || c.last_name),
  { message: 'Indiquez au moins un nom ou une entreprise', path: ['last_name'] },
);
export const clientPatchSchema = z.object(clientShape).partial();

// Categories
const categoryShape = {
  name: reqText('Le nom', 60),
  color: color,
  is_web: z.boolean(),
  default_price: optCents,
};
export const categorySchema = z.object({ ...categoryShape, scope: z.enum(CATEGORY_SCOPES), is_web: z.boolean().default(false) });
export const categoryPatchSchema = z.object(categoryShape).partial().extend({
  position: z.number().optional(),
});

// Projects
export const projectWebSchema = z.object({
  domain: optText(253),
  registrar: optText(120),
  domain_purchase_date: optDate,
  domain_expiry_date: optDate,
  host: optText(120),
  site_url: optUrl,
  cms: optText(120),
  tech_notes: optText(20000),
});

const projectShape = {
  name: reqText('Le nom du projet', 160),
  client_id: z.string({ error: 'Choisissez un client' }).min(1, 'Choisissez un client').max(64),
  category_id: optId,
  description: optText(20000),
  price: optCents,
  start_date: optDate,
  due_date: optDate,
  delivered_date: optDate,
  status: z.enum(PROJECT_STATUSES),
  internal_notes: optText(20000),
  is_web: z.boolean(),
  web: projectWebSchema.optional(),
};
export const projectSchema = z.object({ ...projectShape, status: projectShape.status.default('todo'), is_web: projectShape.is_web.default(false) });
export const projectPatchSchema = z.object(projectShape).partial().extend({ position: z.number().optional() });

// Invoices & payments
export const invoiceItemSchema = z.object({
  description: reqText('La désignation', 500),
  quantity: z.number({ error: 'Quantité invalide' }).min(0, 'Quantité invalide').max(1_000_000),
  unit_price: z.number({ error: 'Prix invalide' }).int().min(-1_000_000_000).max(1_000_000_000),
  vat_rate: z.number().min(0).max(100),
});

export const invoiceSchema = z.object({
  client_id: z.string({ error: 'Choisissez un client' }).min(1, 'Choisissez un client').max(64),
  project_id: optId,
  subject: optText(200),
  issue_date: reqDate("La date d'émission"),
  due_date: optDate,
  payment_method: z.preprocess(blank, z.enum(PAYMENT_METHODS).nullable().optional()),
  notes: optText(5000),
  items: z.array(invoiceItemSchema).min(1, 'Ajoutez au moins une ligne').max(200),
});

export const quoteSchema = z.object({
  client_id: z.string({ error: 'Choisissez un client' }).min(1, 'Choisissez un client').max(64),
  project_id: optId,
  subject: optText(200),
  issue_date: reqDate('La date du devis'),
  valid_until: optDate,
  notes: optText(5000),
  items: z.array(invoiceItemSchema).min(1, 'Ajoutez au moins une ligne').max(200),
});
export const quoteStatusSchema = z.object({ status: z.enum(['draft', 'sent', 'accepted', 'declined']) });

// Time tracking
const minutesField = z.number({ error: 'Durée invalide' }).int().min(1, 'Durée invalide').max(24 * 60, '24 h maximum par saisie');
const timeShape = {
  project_id: z.string({ error: 'Choisissez un projet' }).min(1, 'Choisissez un projet').max(64),
  date: reqDate('La date'),
  minutes: minutesField,
  description: optText(500),
  billable: z.boolean(),
};
export const timeEntrySchema = z.object({ ...timeShape, billable: timeShape.billable.default(true) });
export const timeEntryPatchSchema = z.object(timeShape).partial();
export const timerStartSchema = z.object({ project_id: timeShape.project_id, description: optText(500) });
export const timeInvoiceSchema = z.object({
  project_id: timeShape.project_id,
  /** Hourly rate in cents (HT). */
  hourly_rate: z.number().int().min(0).max(100_000_00),
  /** One line per entry, or a single line with the total. */
  detail: z.enum(['entries', 'total']),
});

export const invoiceStatusSchema = z.object({
  status: z.enum(['sent', 'cancelled', 'draft']),
});

export const paymentSchema = z.object({
  amount: z.number({ error: 'Montant invalide' }).int().min(1, 'Montant invalide').max(10_000_000_000),
  date: reqDate('La date'),
  method: z.enum(PAYMENT_METHODS),
  reference: optText(120),
  note: optText(1000),
});

// Notes
export const noteBlockSchema = z.object({
  id: z.string().min(1).max(40),
  type: z.enum(NOTE_BLOCK_TYPES),
  text: z.string().max(20000),
  done: z.boolean().optional(),
});
export type NoteBlock = z.infer<typeof noteBlockSchema>;

const noteShape = {
  title: z.string().trim().max(200),
  content: z.array(noteBlockSchema).max(2000),
  category_id: optId,
  pinned: z.boolean(),
  client_id: optId,
  project_id: optId,
};
export const noteSchema = z.object({
  ...noteShape,
  title: noteShape.title.default(''),
  content: noteShape.content.default([]),
  pinned: noteShape.pinned.default(false),
});
export const notePatchSchema = z.object(noteShape).partial().extend({
  base_version: z.number().int().optional(),
});

// Sheets
export const sheetSchema = z.object({ name: reqText('Le nom', 80) });
export const sheetPatchSchema = z.object({
  name: reqText('Le nom', 80).optional(),
  row_count: z.number().int().min(1).max(5000).optional(),
  col_count: z.number().int().min(1).max(200).optional(),
  col_widths: z.record(z.string(), z.number().int().min(30).max(800)).optional(),
  header_row: z.boolean().optional(),
  position: z.number().optional(),
});
export const cellFormatSchema = z
  .object({
    b: z.boolean().optional(),
    i: z.boolean().optional(),
    a: z.enum(['l', 'c', 'r']).optional(),
    n: z.enum(['auto', 'number', 'currency', 'percent', 'date', 'text']).optional(),
    bg: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  })
  .strict();
export type CellFormat = z.infer<typeof cellFormatSchema>;
export const cellsSchema = z.object({
  cells: z
    .array(
      z.object({
        r: z.number().int().min(0).max(4999),
        c: z.number().int().min(0).max(199),
        v: z.string().max(10000).optional(),
        f: cellFormatSchema.nullable().optional(),
      }),
    )
    .min(1)
    .max(20000),
});
export const sheetStructureSchema = z.object({
  op: z.enum(['insert_row', 'delete_row', 'insert_col', 'delete_col']),
  index: z.number().int().min(0).max(4999),
  count: z.number().int().min(1).max(500).default(1),
});

// Drawings (Excalidraw scenes)
export const drawingSchema = z.object({ name: reqText('Le nom', 80) });
export const drawingPatchSchema = z.object({
  name: reqText('Le nom', 80).optional(),
  background: z.string().regex(/^(#[0-9a-fA-F]{3,8}|transparent)$/).optional(),
  position: z.number().optional(),
});
const drawingElementSchema = z.looseObject({
  id: z.string().min(1).max(64),
  version: z.number().int().min(1),
  versionNonce: z.number().int(),
  isDeleted: z.boolean().optional(),
});
const drawingFileSchema = z.object({
  id: z.string().min(1).max(128),
  mimeType: z.string().max(100).regex(/^image\//),
  dataURL: z.string().startsWith('data:image/').max(6_000_000),
  created: z.number().int(),
});
export const drawingSyncSchema = z.object({
  elements: z.array(drawingElementSchema).max(10000).default([]),
  files: z.array(drawingFileSchema).max(20).default([]),
});

// Calendar
const eventShape = {
  title: reqText('Le titre', 200),
  type: z.enum(EVENT_TYPES),
  date: reqDate('La date'),
  start_time: optTime,
  end_time: optTime,
  client_id: optId,
  project_id: optId,
  description: optText(5000),
  location: optText(300),
  done: z.boolean(),
  assignee_id: optId,
};
export const eventSchema = z.object({ ...eventShape, type: eventShape.type.default('meeting'), done: eventShape.done.default(false) });
export const eventPatchSchema = z.object(eventShape).partial();

// Chat
export const chatMessageSchema = z.object({ body: z.string().trim().min(1, 'Message vide').max(4000, '4000 caractères maximum') });
export const chatReadSchema = z.object({ at: z.string().datetime().optional() });

// Payment reminders
export const invoiceReminderSchema = z.object({ level: z.number().int().min(1).max(3), note: optText(2000) });

// Push notifications
export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().startsWith('https://').max(1000),
  keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(10).max(100) }),
});

// Documents
export const documentPatchSchema = z.object({
  name: reqText('Le nom', 200).optional(),
  kind: z.enum(DOCUMENT_KINDS).optional(),
  client_id: optId,
  project_id: optId,
  invoice_id: optId,
  description: optText(2000),
});

// Vault (client-side encrypted)
const b64 = z.string().regex(/^[A-Za-z0-9+/=_-]+$/).max(200_000);
export const vaultConfigSchema = z.object({
  salt: b64.max(200),
  iterations: z.number().int().min(100_000).max(10_000_000),
  verifier: b64,
});
const vaultEntryShape = {
  name: reqText('Le nom', 160),
  url: optUrl,
  description: optText(1000),
  category_id: optId,
  client_id: optId,
  project_id: optId,
  secret: b64,
};
export const vaultEntrySchema = z.object(vaultEntryShape);
export const vaultEntryPatchSchema = z.object(vaultEntryShape).partial();
export const vaultRekeySchema = vaultConfigSchema.extend({
  entries: z.array(z.object({ id: z.string().max(64), secret: b64 })).max(10000),
});
export const vaultAccessSchema = z.object({
  action: z.enum(['reveal', 'copy_password', 'copy_username']),
});

// Settings
export const studioSettingsSchema = z.object({
  name: reqText('Le nom du studio', 120),
  legal_name: optText(160),
  address: optText(300),
  postal_code: optText(20),
  city: optText(100),
  country: optText(80),
  email: optEmail,
  phone: optText(40),
  website: optUrl,
  siret: z.preprocess(
    (v) => (typeof v === 'string' ? (v.replace(/\s+/g, '') === '' ? null : v.replace(/\s+/g, '')) : v),
    z.string().regex(/^\d{14}$/, 'Le SIRET contient 14 chiffres').nullable().optional(),
  ),
  vat_number: optText(40),
  iban: optText(60),
  bic: optText(20),
});

export const invoicingSettingsSchema = z.object({
  prefix: z.string().trim().max(12).regex(/^[A-Za-z0-9-]*$/, 'Lettres, chiffres et tirets uniquement'),
  default_vat_rate: z.number().min(0).max(100),
  vat_exempt_mention: optText(300),
  payment_terms_days: z.number().int().min(0).max(365),
  late_penalty: optText(1000),
  footer: optText(1000),
  next_number: z.number().int().min(1).max(999999).optional(),
  /** Default hourly rate in cents (HT), used when billing tracked time. */
  hourly_rate: z.number().int().min(0).max(100_000_00).optional(),
  quote_prefix: z.string().trim().max(12).regex(/^[A-Za-z0-9-]*$/, 'Lettres, chiffres et tirets uniquement').optional(),
  quote_validity_days: z.number().int().min(1).max(365).optional(),
});

export type ClientInput = z.infer<typeof clientSchema>;
export type ProjectInput = z.infer<typeof projectSchema>;
export type InvoiceInput = z.infer<typeof invoiceSchema>;
export type QuoteInput = z.infer<typeof quoteSchema>;
export type EventInput = z.infer<typeof eventSchema>;
export type StudioSettings = z.infer<typeof studioSettingsSchema>;
export type InvoicingSettings = z.infer<typeof invoicingSettingsSchema>;

export const STICKY_COLORS = ['yellow', 'pink', 'blue', 'green', 'violet'] as const;
export type StickyColor = (typeof STICKY_COLORS)[number];
const stickyItem = z.object({
  id: z.string().min(1).max(40),
  text: z.string().trim().max(200, '200 caractères maximum'),
  done: z.boolean(),
});
const stickyShape = {
  title: z.string().trim().max(80, '80 caractères maximum'),
  color: z.enum(STICKY_COLORS),
  items: z.array(stickyItem).max(40, '40 tâches maximum'),
};
export const stickySchema = z.object({
  title: stickyShape.title.default(''),
  color: stickyShape.color.default('yellow'),
  items: stickyShape.items.default([]),
});
export const stickyPatchSchema = z.object(stickyShape).partial();
