// Human-readable lines for the activity journal.
import { PAYMENT_METHOD_LABEL, type PaymentMethod } from '../../../shared/constants.ts';
import type { Activity } from '../../../shared/types.ts';
import { money } from './format.ts';

const NOUN: Record<string, string> = {
  client: 'le client',
  project: 'le projet',
  invoice: 'la facture',
  quote: 'le devis',
  time: 'du temps sur',
  note: 'la note',
  sheet: 'la feuille',
  drawing: 'le dessin',
  event: "l'événement",
  document: 'le document',
  vault: "l'accès",
  category: 'la catégorie',
  user: 'le compte',
  settings: '',
};

export const ENTITY_LABEL: Record<string, string> = {
  client: 'Clients',
  project: 'Projets',
  invoice: 'Factures',
  quote: 'Devis',
  time: 'Temps',
  note: 'Notes',
  sheet: 'Tableur',
  drawing: 'Dessins',
  event: 'Calendrier',
  document: 'Documents',
  vault: 'Coffre-fort',
  category: 'Catégories',
  user: 'Comptes',
  settings: 'Paramètres',
};

export function activityHref(a: Activity): string | null {
  if (a.action === 'deleted' || !a.entity_id) return null;
  switch (a.entity_type) {
    case 'client':
      return `/clients/${a.entity_id}`;
    case 'project':
      return `/projects/${a.entity_id}`;
    case 'invoice':
      return `/invoices/${a.entity_id}`;
    case 'quote':
      return `/quotes/${a.entity_id}`;
    case 'time':
      return a.project_id ? `/projects/${a.project_id}?tab=time` : '/time';
    case 'note':
      return `/notes/${a.entity_id}`;
    case 'sheet':
      return `/sheets/${a.entity_id}`;
    case 'drawing':
      return `/drawings/${a.entity_id}`;
    case 'event':
      return `/calendar?event=${a.entity_id}`;
    case 'document':
      return `/documents?doc=${a.entity_id}`;
    case 'vault':
      return `/vault?entry=${a.entity_id}`;
    default:
      return null;
  }
}

/** Returns the verb phrase, the quoted target and an optional trailing detail. */
export function describeActivity(a: Activity): { verb: string; target: string | null; detail: string | null } {
  const noun = NOUN[a.entity_type] ?? '';
  const m = (a.meta ?? {}) as Record<string, unknown>;
  const label = a.label;
  const amount = typeof m.amount === 'number' ? money(m.amount) : null;
  const method = typeof m.method === 'string' ? PAYMENT_METHOD_LABEL[m.method as PaymentMethod] : null;
  const duration = typeof m.duration === 'string' ? m.duration : null;

  if (a.entity_type === 'time') {
    const verb = { created: 'a ajouté', tracked: 'a enregistré', updated: 'a modifié', deleted: 'a supprimé' }[a.action] ?? 'a saisi';
    return { verb: `${verb} ${duration ?? 'du temps'} sur`, target: label, detail: null };
  }

  switch (a.action) {
    case 'created':
      if (a.entity_type === 'invoice') return { verb: 'a créé un brouillon de facture pour', target: label?.split(' · ')[1] ?? label, detail: null };
      if (a.entity_type === 'user') return { verb: 'a créé le compte de', target: label, detail: null };
      if (a.entity_type === 'invoice' && typeof m.from_quote === 'string') return { verb: 'a transformé en facture le devis', target: m.from_quote, detail: label?.split(' · ')[1] ?? null };
      if (a.entity_type === 'invoice' && typeof m.from_time === 'string') return { verb: 'a facturé le temps passé sur', target: label?.split(' · ')[1] ?? label, detail: m.from_time };
      if (a.entity_type === 'quote') return { verb: 'a créé un devis pour', target: label?.split(' · ')[1] ?? label, detail: null };
      return { verb: `a créé ${noun}`, target: label, detail: null };
    case 'updated':
      if (a.entity_type === 'settings') return { verb: 'a mis à jour', target: label, detail: null };
      return { verb: `a modifié ${noun}`, target: label, detail: null };
    case 'deleted':
      return { verb: `a supprimé ${noun}`, target: label, detail: null };
    case 'status':
      return { verb: `a changé le statut de ${noun}`, target: label, detail: typeof m.label === 'string' ? `→ ${m.label}` : null };
    case 'issued':
      return { verb: 'a émis la facture', target: label, detail: typeof m.total === 'number' ? money(m.total) : null };
    case 'sent':
      return { verb: 'a finalisé le devis', target: label, detail: typeof m.total === 'number' ? money(m.total) : null };
    case 'accepted':
      return { verb: 'a marqué comme accepté le devis', target: label, detail: null };
    case 'declined':
      return { verb: 'a marqué comme refusé le devis', target: label, detail: null };
    case 'converted':
      return { verb: 'a facturé le devis', target: label, detail: null };
    case 'payment':
      return { verb: 'a enregistré un paiement sur', target: label, detail: [amount, method].filter(Boolean).join(' · ') || null };
    case 'paid':
      return { verb: 'a soldé la facture', target: label, detail: [amount, method].filter(Boolean).join(' · ') || null };
    case 'reminded':
      return { verb: 'a relancé', target: label, detail: typeof m.level === 'number' ? (['', 'rappel courtois', 'relance ferme', 'dernier rappel'][m.level] ?? null) : null };
    case 'payment_deleted':
      return { verb: 'a supprimé un paiement de', target: label, detail: amount };
    case 'pinned':
      return { verb: 'a épinglé la note', target: label, detail: null };
    case 'unpinned':
      return { verb: 'a désépinglé la note', target: label, detail: null };
    case 'renamed':
      return { verb: 'a renommé la feuille', target: label, detail: typeof m.from === 'string' ? `(anciennement ${m.from})` : null };
    case 'uploaded':
      return { verb: 'a ajouté le document', target: label, detail: null };
    case 'completed':
      return { verb: 'a terminé', target: label, detail: null };
    case 'reopened':
      return { verb: 'a rouvert', target: label, detail: null };
    case 'login':
      return { verb: "s'est connecté·e", target: null, detail: null };
    case 'setup':
      return { verb: "a initialisé l'application", target: null, detail: null };
    case 'password_changed':
      return { verb: 'a changé son mot de passe', target: null, detail: null };
    case 'password_reset':
      return { verb: 'a réinitialisé le mot de passe de', target: label, detail: null };
    case 'deactivated':
      return { verb: 'a désactivé le compte de', target: label, detail: null };
    case 'vault_setup':
      return { verb: 'a initialisé le coffre-fort', target: null, detail: null };
    case 'vault_rekey':
      return { verb: 'a changé la phrase secrète du coffre-fort', target: null, detail: null };
    case 'vault_reset':
      return { verb: 'a réinitialisé le coffre-fort', target: null, detail: null };
    case 'vault_reveal':
      return { verb: 'a affiché le mot de passe de', target: label, detail: null };
    case 'vault_copy_password':
      return { verb: 'a copié le mot de passe de', target: label, detail: null };
    case 'vault_copy_username':
      return { verb: "a copié l'identifiant de", target: label, detail: null };
    case 'backup':
      return { verb: 'a créé une sauvegarde', target: null, detail: label };
    case 'backup_download':
      return { verb: 'a téléchargé la sauvegarde', target: label, detail: null };
    default:
      return { verb: `${a.action} ${noun}`.trim(), target: label, detail: null };
  }
}
