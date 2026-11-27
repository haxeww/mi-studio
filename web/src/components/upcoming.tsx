import { CalendarClock, CheckSquare, Globe, Package, Receipt } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { CalendarItem } from '../../../shared/types.ts';
import { daysUntil, dueLabel, money } from '../lib/format.ts';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';

export const KIND_META = {
  event: { icon: CalendarClock, color: 'var(--accent)', soft: 'var(--accent-soft)', label: 'Rendez-vous' },
  project_due: { icon: Package, color: 'var(--info)', soft: 'var(--info-soft)', label: 'Livraison' },
  invoice_due: { icon: Receipt, color: 'var(--warn)', soft: 'var(--warn-soft)', label: 'Échéance facture' },
  domain_expiry: { icon: Globe, color: 'var(--ok)', soft: 'var(--ok-soft)', label: 'Nom de domaine' },
} as const;

export function itemMeta(it: CalendarItem) {
  if (it.kind === 'event' && (it.event_type === 'task' || it.event_type === 'reminder')) {
    return { ...KIND_META.event, icon: CheckSquare };
  }
  return KIND_META[it.kind];
}

export function UpcomingList({ items, empty = 'Rien à l’horizon. Profitez-en pour prospecter.' }: { items: CalendarItem[]; empty?: string }) {
  if (!items.length) return <div className="subtle small" style={{ padding: '14px 16px 18px' }}>{empty}</div>;
  return (
    <ul className="upcoming">
      {items.map((it) => {
        const meta = itemMeta(it);
        const Icon = meta.icon;
        const due = dueLabel(it.date);
        const late = daysUntil(it.date) < 0;
        return (
          <li key={it.key}>
            <Link to={it.href} className="upcoming-item">
              <span className="upcoming-date" aria-hidden>
                <span className="d">{format(parseISO(it.date), 'd')}</span>
                <span className="m">{format(parseISO(it.date), 'MMM', { locale: fr }).replace('.', '')}</span>
              </span>
              <span className="upcoming-icon" style={{ color: meta.color, background: meta.soft }}>
                <Icon aria-hidden />
              </span>
              <span className="grow" style={{ minWidth: 0 }}>
                <span className="upcoming-title truncate">{it.title}</span>
                <span className="upcoming-sub truncate">
                  {[it.time, it.subtitle, it.amount ? money(it.amount) : null].filter(Boolean).join(' · ') || meta.label}
                </span>
              </span>
              <span className={`upcoming-due ${late ? 'bad-text' : due.tone === 'warn' ? 'warn-text' : 'subtle'}`}>{late ? due.text : due.tone === 'muted' ? '' : due.text}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
