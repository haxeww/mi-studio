// Shared enums and labels, used by both the API and the interface.

export const PROJECT_STATUSES = ['todo', 'in_progress', 'waiting', 'done', 'cancelled'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  todo: 'À faire',
  in_progress: 'En cours',
  waiting: 'En attente',
  done: 'Terminé',
  cancelled: 'Annulé',
};
export const OPEN_PROJECT_STATUSES: ProjectStatus[] = ['todo', 'in_progress', 'waiting'];

export const INVOICE_STATUSES = ['draft', 'sent', 'paid', 'cancelled'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
/** Display status: "overdue" is derived (sent + past due date + not fully paid). */
export type InvoiceDisplayStatus = InvoiceStatus | 'overdue';
export const INVOICE_STATUS_LABEL: Record<InvoiceDisplayStatus, string> = {
  draft: 'Brouillon',
  sent: 'Envoyée',
  paid: 'Payée',
  overdue: 'En retard',
  cancelled: 'Annulée',
};

export const QUOTE_STATUSES = ['draft', 'sent', 'accepted', 'declined'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];
/** "expired" is derived: sent, past its validity date, not decided. */
export type QuoteDisplayStatus = QuoteStatus | 'expired';
export const QUOTE_STATUS_LABEL: Record<QuoteDisplayStatus, string> = {
  draft: 'Brouillon',
  sent: 'Envoyé',
  accepted: 'Accepté',
  declined: 'Refusé',
  expired: 'Expiré',
};

export const PAYMENT_METHODS = ['transfer', 'card', 'cash', 'check', 'paypal', 'wero', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  transfer: 'Virement',
  card: 'Carte bancaire',
  cash: 'Espèces',
  check: 'Chèque',
  paypal: 'PayPal',
  wero: 'Wero / Lydia',
  other: 'Autre',
};

export const CLIENT_STATUSES = ['lead', 'active', 'inactive'] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];
export const CLIENT_STATUS_LABEL: Record<ClientStatus, string> = {
  lead: 'Prospect',
  active: 'Actif',
  inactive: 'Inactif',
};

export const DOCUMENT_KINDS = ['quote', 'invoice', 'contract', 'client_file', 'creative', 'admin', 'other'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const DOCUMENT_KIND_LABEL: Record<DocumentKind, string> = {
  quote: 'Devis',
  invoice: 'Facture',
  contract: 'Contrat',
  client_file: 'Fichier client',
  creative: 'Création graphique',
  admin: 'Administratif',
  other: 'Autre',
};

export const EVENT_TYPES = ['meeting', 'task', 'reminder', 'other'] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export const EVENT_TYPE_LABEL: Record<EventType, string> = {
  meeting: 'Rendez-vous',
  task: 'Tâche',
  reminder: 'Rappel',
  other: 'Autre',
};

export const CATEGORY_SCOPES = ['project', 'note', 'vault'] as const;
export type CategoryScope = (typeof CATEGORY_SCOPES)[number];

export const USER_ROLES = ['owner', 'member'] as const;
export type UserRole = (typeof USER_ROLES)[number];
export const USER_ROLE_LABEL: Record<UserRole, string> = {
  owner: 'Administrateur',
  member: 'Membre',
};

/** Muted, distinguishable swatches for categories and avatars. */
export const SWATCHES = [
  '#6a4cff', '#0f9468', '#e0602c', '#2a78d6', '#d55181', '#b7791f', '#0e8fa3', '#7a6f9b', '#c2410c', '#4f7a28',
];

export const NOTE_BLOCK_TYPES = ['p', 'h', 'todo', 'bullet'] as const;
export type NoteBlockType = (typeof NOTE_BLOCK_TYPES)[number];

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
export const VAULT_KDF_ITERATIONS = 600_000;
