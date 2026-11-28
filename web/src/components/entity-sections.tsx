// Sections reused by the client and project hubs.
import { ExternalLink, Globe, KeyRound, NotebookPen, Plus } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import type { CalEvent, Invoice, NoteSummary, Project, Quote, VaultEntry } from '../../../shared/types.ts';
import { date, dateShort, daysUntil, domainOf, externalUrl, money, relative } from '../lib/format.ts';
import { useCategories } from '../lib/queries.ts';
import { Amount, CategoryTag, DueDate, InvoiceStatusPill, ProjectStatusLabel, QuoteStatusPill, UserAvatar } from './common.tsx';
import { Button } from './ui/button.tsx';
import { EmptyState, Pill } from './ui/display.tsx';
import { EVENT_TYPE_LABEL } from '../../../shared/constants.ts';
import { PHONE, useMediaQuery } from '../lib/media.ts';
import { InvoiceCards, ProjectCards } from './mobile-lists.tsx';

export function ProjectsTable({ projects, showClient }: { projects: Project[]; showClient?: boolean }) {
  const navigate = useNavigate();
  const phone = useMediaQuery(PHONE);
  if (phone) return <ProjectCards projects={projects} showClient={!!showClient} />;
  return (
    <div className="table-wrap">
      <table className="table inset">
        <thead>
          <tr>
            <th>Projet</th>
            <th className="hide-sm">Statut</th>
            <th className="hide-md">Prestation</th>
            <th className="hide-sm">Livraison</th>
            <th className="num">Prix</th>
          </tr>
        </thead>
        <tbody>
          {projects.map((p) => (
            <tr key={p.id} className="clickable" onClick={() => navigate(`/projects/${p.id}`)}>
              <td>
                <div className="cell-main truncate">{p.name}</div>
                <div className="cell-sub truncate">
                  {showClient ? p.client_name : p.web?.domain ?? (p.start_date ? `Démarré le ${dateShort(p.start_date)}` : 'Non démarré')}
                </div>
              </td>
              <td className="hide-sm">
                <ProjectStatusLabel status={p.status} />
              </td>
              <td className="hide-md">
                <CategoryTag category={p.category_name ? { name: p.category_name, color: p.category_color ?? 'var(--fg-3)' } : null} />
              </td>
              <td className="hide-sm small">
                {p.status === 'done' ? <span className="subtle">{dateShort(p.delivered_date)}</span> : <DueDate date={p.due_date} done={p.status === 'cancelled'} />}
              </td>
              <td className="num">{p.price !== null ? <Amount cents={p.price} /> : <span className="faint">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function InvoicesTable({ invoices, showClient }: { invoices: Invoice[]; showClient?: boolean }) {
  const navigate = useNavigate();
  const phone = useMediaQuery(PHONE);
  if (phone) return <InvoiceCards invoices={invoices} showClient={!!showClient} />;
  return (
    <div className="table-wrap">
      <table className="table inset">
        <thead>
          <tr>
            <th>Facture</th>
            <th className="hide-sm">Émise</th>
            <th className="hide-md">Échéance</th>
            <th>Statut</th>
            <th className="num">Montant TTC</th>
          </tr>
        </thead>
        <tbody>
          {invoices.map((i) => (
            <tr key={i.id} className="clickable" onClick={() => navigate(`/invoices/${i.id}`)}>
              <td>
                <div className="cell-main mono">{i.number ?? 'Brouillon'}</div>
                <div className="cell-sub truncate" style={{ maxWidth: 260 }}>
                  {showClient ? i.client_name : i.subject ?? i.project_name ?? '—'}
                </div>
              </td>
              <td className="hide-sm muted small">{dateShort(i.issue_date)}</td>
              <td className="hide-md small">
                {i.status === 'sent' ? <DueDate date={i.due_date} /> : <span className="subtle">{dateShort(i.due_date)}</span>}
              </td>
              <td>
                <InvoiceStatusPill status={i.display_status} />
              </td>
              <td className="num">
                <Amount cents={i.total} />
                {i.status === 'sent' && i.paid_total > 0 && <div className="cell-sub">payé {money(i.paid_total)}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function WebProjectsList({ projects }: { projects: Project[] }) {
  const web = projects.filter((p) => p.is_web);
  if (!web.length) {
    return <EmptyState compact icon={Globe} title="Aucun site suivi" text="Les projets web de ce client (domaine, hébergeur, expiration) apparaîtront ici." />;
  }
  return (
    <div className="web-grid">
      {web.map((p) => {
        const w = p.web;
        const exp = w?.domain_expiry_date ? daysUntil(w.domain_expiry_date) : null;
        return (
          <div key={p.id} className="web-card">
            <div className="row between start">
              <div style={{ minWidth: 0 }}>
                <Link to={`/projects/${p.id}?tab=web`} className="medium hover-underline truncate" style={{ display: 'block' }}>
                  {w?.domain ?? domainOf(w?.site_url) ?? p.name}
                </Link>
                <div className="subtle small truncate">{p.name}</div>
              </div>
              {w?.site_url && (
                <a href={externalUrl(w.site_url)} target="_blank" rel="noopener noreferrer" className="icon-btn" aria-label="Ouvrir le site" title="Ouvrir le site">
                  <ExternalLink aria-hidden />
                </a>
              )}
            </div>
            <dl className="props mt-2" style={{ gridTemplateColumns: 'auto 1fr' }}>
              <dt>Registrar</dt>
              <dd className={w?.registrar ? '' : 'empty'}>{w?.registrar ?? '—'}</dd>
              <dt>Hébergeur</dt>
              <dd className={w?.host ? '' : 'empty'}>{w?.host ?? '—'}</dd>
              <dt>Expiration</dt>
              <dd>
                {w?.domain_expiry_date ? (
                  <span className="row gap-2">
                    {date(w.domain_expiry_date)}
                    {exp !== null && exp <= 45 && (
                      <Pill tone={exp < 0 ? 'bad' : 'warn'}>{exp < 0 ? 'Expiré' : `J-${exp}`}</Pill>
                    )}
                  </span>
                ) : (
                  <span className="faint">—</span>
                )}
              </dd>
            </dl>
          </div>
        );
      })}
    </div>
  );
}

export function NotesList({ notes, onCreate }: { notes: NoteSummary[]; onCreate?: () => void }) {
  if (!notes.length) {
    return (
      <EmptyState
        compact
        icon={NotebookPen}
        title="Aucune note liée"
        text="Comptes rendus, idées, checklists : rattachez vos notes pour les retrouver ici."
        actions={
          onCreate && (
            <Button size="sm" icon={Plus} onClick={onCreate}>
              Nouvelle note
            </Button>
          )
        }
      />
    );
  }
  return (
    <div className="list">
      {notes.map((n) => (
        <Link key={n.id} to={`/notes/${n.id}`} className="list-item">
          <NotebookPen size={16} className="subtle shrink-0" aria-hidden />
          <span className="grow" style={{ minWidth: 0 }}>
            <div className="truncate medium" style={{ fontSize: 13.5 }}>
              {n.title || 'Sans titre'}
            </div>
            <div className="truncate subtle small">{n.excerpt || 'Note vide'}</div>
          </span>
          {n.todo_total > 0 && (
            <span className="subtle small num shrink-0">
              {n.todo_done}/{n.todo_total}
            </span>
          )}
          <UserAvatar userId={n.updated_by} size="xs" />
          <span className="subtle small shrink-0 hide-sm">{relative(n.updated_at)}</span>
        </Link>
      ))}
    </div>
  );
}

export function VaultMetaList({ entries, newHref }: { entries: Omit<VaultEntry, 'secret'>[]; newHref: string }) {
  const { data: cats } = useCategories('vault');
  if (!entries.length) {
    return (
      <EmptyState
        compact
        icon={KeyRound}
        title="Aucun accès enregistré"
        text="Identifiants d'hébergement, de CMS ou de registrar, chiffrés de bout en bout dans le coffre-fort."
        actions={
          <Link to={newHref} className="btn btn-secondary btn-sm">
            <Plus aria-hidden /> Ajouter un accès
          </Link>
        }
      />
    );
  }
  return (
    <div className="list">
      {entries.map((v) => {
        const cat = cats.find((c) => c.id === v.category_id);
        return (
          <Link key={v.id} to={`/vault?entry=${v.id}`} className="list-item">
            <span className="vault-glyph sm" aria-hidden>
              <KeyRound />
            </span>
            <span className="grow" style={{ minWidth: 0 }}>
              <div className="truncate medium" style={{ fontSize: 13.5 }}>
                {v.name}
              </div>
              <div className="truncate subtle small">{domainOf(v.url) ?? v.description ?? 'Identifiants chiffrés'}</div>
            </span>
            {cat && <CategoryTag category={cat} />}
          </Link>
        );
      })}
    </div>
  );
}

export function EventsList({ events }: { events: CalEvent[] }) {
  if (!events.length) return <div className="subtle small" style={{ padding: '8px 0' }}>Aucun rendez-vous.</div>;
  return (
    <ul className="mini-events">
      {events.slice(0, 6).map((e) => (
        <li key={e.id}>
          <Link to={`/calendar?event=${e.id}`} className="row gap-2 hover-underline">
            <span className="mono subtle small" style={{ width: 64 }}>
              {dateShort(e.date)}
            </span>
            <span className="truncate small">{e.title}</span>
            <span className="subtle tiny shrink-0">{EVENT_TYPE_LABEL[e.type]}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function QuotesTable({ quotes }: { quotes: Quote[] }) {
  const navigate = useNavigate();
  return (
    <div className="table-wrap">
      <table className="table inset">
        <thead>
          <tr>
            <th>Devis</th>
            <th className="hide-sm">Date</th>
            <th>Statut</th>
            <th className="num">Montant HT</th>
          </tr>
        </thead>
        <tbody>
          {quotes.map((q) => (
            <tr key={q.id} className="clickable" onClick={() => navigate(`/quotes/${q.id}`)}>
              <td>
                <div className="cell-main mono">{q.number ?? 'Brouillon'}</div>
                <div className="cell-sub truncate" style={{ maxWidth: 260 }}>
                  {q.subject ?? q.project_name ?? '—'}
                </div>
              </td>
              <td className="hide-sm muted small">{dateShort(q.issue_date)}</td>
              <td>
                <QuoteStatusPill status={q.display_status} />
              </td>
              <td className="num">
                <Amount cents={q.subtotal} muted={q.status === 'declined'} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
