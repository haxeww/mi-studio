// Phone versions of the main tables: one tappable card per row, the key facts on two lines.
import { Link } from 'react-router-dom';
import type { Client, Invoice, Project } from '../../../shared/types.ts';
import { clientContact, clientName, dateShort } from '../lib/format.ts';
import { Amount, ClientMark, ClientStatusPill, DueDate, InvoiceStatusPill, ProjectStatusIcon } from './common.tsx';

export function ClientCards({ clients }: { clients: Client[] }) {
  return (
    <ul className="m-list">
      {clients.map((c) => (
        <li key={c.id}>
          <Link to={`/clients/${c.id}`} className="m-card">
            <ClientMark client={c} size="sm" />
            <span className="m-main">
              <span className="m-title">{clientName(c)}</span>
              <span className="m-sub">{[clientContact(c), c.city].filter(Boolean).join(' · ') || c.email || c.phone || '—'}</span>
            </span>
            <span className="m-side">
              {c.invoiced_total ? <Amount cents={c.invoiced_total} className="medium" /> : <span className="faint small">—</span>}
              {c.status !== 'active' ? <ClientStatusPill status={c.status} /> : <span className="m-meta">{c.project_count ? `${c.project_count} projet${c.project_count > 1 ? 's' : ''}` : 'Aucun projet'}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function InvoiceCards({ invoices, showClient = true }: { invoices: Invoice[]; showClient?: boolean }) {
  return (
    <ul className="m-list">
      {invoices.map((i) => {
        const rest = i.status === 'sent' ? i.total - i.paid_total : 0;
        return (
          <li key={i.id}>
            <Link to={`/invoices/${i.id}`} className="m-card">
              <span className="m-main">
                <span className="m-title">{showClient ? i.client_name : (i.subject ?? i.project_name ?? 'Facture')}</span>
                <span className="m-sub">
                  <span className="mono">{i.number ?? 'Brouillon'}</span>
                  {' · '}
                  {i.status === 'sent' ? <DueDate date={i.due_date} /> : dateShort(i.issue_date)}
                </span>
              </span>
              <span className="m-side">
                <Amount cents={i.total} className="medium" muted={i.status === 'cancelled'} />
                {rest > 0 && rest < i.total ? <span className="m-meta">reste {Math.round(rest / 100).toLocaleString('fr-FR')} €</span> : <InvoiceStatusPill status={i.display_status} />}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function ProjectCards({ projects, showClient = true }: { projects: Project[]; showClient?: boolean }) {
  return (
    <ul className="m-list">
      {projects.map((p) => (
        <li key={p.id}>
          <Link to={`/projects/${p.id}`} className="m-card">
            <span className="m-icon">
              <ProjectStatusIcon status={p.status} size={16} />
            </span>
            <span className="m-main">
              <span className="m-title">{p.name}</span>
              <span className="m-sub">{[showClient ? p.client_name : null, p.category_name, !showClient ? p.web?.domain : null].filter(Boolean).join(' · ') || '—'}</span>
            </span>
            <span className="m-side">
              {p.price !== null ? <Amount cents={p.price} className="medium" /> : <span className="faint small">—</span>}
              <span className="m-meta">
                {p.status === 'done' ? `Livré ${dateShort(p.delivered_date)}` : p.status === 'cancelled' ? 'Annulé' : <DueDate date={p.due_date} />}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
