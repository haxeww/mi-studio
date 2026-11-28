import { FilePlus2, FileSignature } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { Quote } from '../../../shared/types.ts';
import { Amount, PageHeader, QuoteStatusPill } from '../components/common.tsx';
import { SortTh } from '../components/SortHeader.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, SkeletonRows, Tabs } from '../components/ui/display.tsx';
import { SearchInput } from '../components/ui/form.tsx';
import { dateShort, money } from '../lib/format.ts';
import { PHONE, useMediaQuery } from '../lib/media.ts';
import { useQuotes } from '../lib/queries.ts';
import { matches, useSort } from '../lib/table.ts';

type Filter = 'all' | 'draft' | 'sent' | 'accepted' | 'declined';
const FILTERS: Record<Filter, (q: Quote) => boolean> = {
  all: () => true,
  draft: (q) => q.status === 'draft',
  sent: (q) => q.status === 'sent',
  accepted: (q) => q.status === 'accepted',
  declined: (q) => q.status === 'declined',
};

export default function Quotes() {
  const { data, isLoading } = useQuotes();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filter = (params.get('status') as Filter) ?? 'all';
  const [q, setQ] = useState('');
  const phone = useMediaQuery(PHONE);

  const all = data ?? [];
  const rows = all.filter((x) => FILTERS[filter](x) && matches(q, x.number, x.client_name, x.subject, x.project_name));
  const { sorted, sort, toggle } = useSort(
    rows,
    { number: (x) => x.number ?? '~', client: (x) => x.client_name ?? '', issue: (x) => x.issue_date, valid: (x) => x.valid_until, total: (x) => x.total },
    { key: 'issue', dir: 'desc' },
  );
  const count = (f: Filter) => all.filter(FILTERS[f]).length;

  const pending = all.filter((x) => x.status === 'sent');
  const decided = all.filter((x) => x.status === 'accepted' || x.status === 'declined');
  const accepted = all.filter((x) => x.status === 'accepted');
  const rate = decided.length ? Math.round((accepted.length / decided.length) * 100) : null;
  const toInvoice = accepted.filter((x) => !x.invoice_id);

  return (
    <>
      <PageHeader
        title={
          <>
            <FileSignature aria-hidden /> Devis
          </>
        }
        actions={
          <Button variant="primary" size="sm" icon={FilePlus2} onClick={() => navigate('/quotes/new')}>
            Nouveau devis
          </Button>
        }
      />
      <div className="panel-scroll">
        <div className="inv-summary">
          <div className="stat-strip" style={{ ['--cols' as string]: 3 }}>
            <button type="button" className="stat" style={{ textAlign: 'left' }} onClick={() => setParams({ status: 'sent' })}>
              <span className="stat-label">En attente de réponse</span>
              <span className="stat-value">{money(pending.reduce((s, x) => s + x.subtotal, 0), { round: true })}</span>
              <span className="stat-sub">HT · {pending.length} devis</span>
            </button>
            <button type="button" className="stat" style={{ textAlign: 'left' }} onClick={() => setParams({ status: 'accepted' })}>
              <span className="stat-label">Acceptés à facturer</span>
              <span className="stat-value">{money(toInvoice.reduce((s, x) => s + x.subtotal, 0), { round: true })}</span>
              <span className="stat-sub">{toInvoice.length ? `${toInvoice.length} à transformer en facture` : 'Tout est facturé'}</span>
            </button>
            <div className="stat">
              <span className="stat-label">Taux d’acceptation</span>
              <span className="stat-value">{rate === null ? '—' : `${rate} %`}</span>
              <span className="stat-sub">{decided.length ? `${accepted.length} sur ${decided.length} devis décidés` : 'Aucune réponse encore'}</span>
            </div>
          </div>
        </div>
        <div className="toolbar" style={{ borderTop: '1px solid var(--line)', paddingTop: 0, paddingBottom: 0, gap: 16 }}>
          <Tabs
            value={filter}
            onChange={(f) => setParams(f === 'all' ? {} : { status: f })}
            className="toolbar-tabs"
            items={[
              { value: 'all', label: 'Tous', count: count('all') },
              { value: 'draft', label: 'Brouillons', count: count('draft') },
              { value: 'sent', label: 'Envoyés', count: count('sent') },
              { value: 'accepted', label: 'Acceptés', count: count('accepted') },
              { value: 'declined', label: 'Refusés', count: count('declined') },
            ]}
          />
          <span className="spacer" />
          <SearchInput value={q} onChange={setQ} placeholder="Numéro, client, objet…" size="sm" className="toolbar-search" />
        </div>
        {isLoading && <SkeletonRows rows={6} />}
        {data && all.length === 0 && (
          <EmptyState
            icon={FileSignature}
            title="Aucun devis"
            text="Préparez un devis, envoyez-le, puis transformez-le en facture en un clic une fois accepté."
            actions={
              <Button variant="primary" icon={FilePlus2} onClick={() => navigate('/quotes/new')}>
                Créer un devis
              </Button>
            }
          />
        )}
        {data && all.length > 0 && sorted.length === 0 && <EmptyState compact icon={FileSignature} title="Aucun devis ne correspond" />}
        {sorted.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <SortTh k="number" sort={sort} onSort={toggle}>
                    Numéro
                  </SortTh>
                  <SortTh k="client" sort={sort} onSort={toggle}>
                    Client
                  </SortTh>
                  <th className="hide-lg">Objet</th>
                  {!phone && (
                    <SortTh k="valid" sort={sort} onSort={toggle} className="hide-md">
                      Valable jusqu’au
                    </SortTh>
                  )}
                  <th>Statut</th>
                  <SortTh k="total" sort={sort} onSort={toggle} className="num">
                    HT
                  </SortTh>
                </tr>
              </thead>
              <tbody>
                {sorted.map((x) => (
                  <tr key={x.id} className="clickable" onClick={() => navigate(`/quotes/${x.id}`)}>
                    <td className="mono medium">{x.number ?? <span className="subtle">Brouillon</span>}</td>
                    <td>
                      <div className="cell-main truncate" style={{ maxWidth: 240 }}>
                        {x.client_name}
                      </div>
                      {x.project_name && (
                        <div className="cell-sub truncate" style={{ maxWidth: 240 }}>
                          {x.project_name}
                        </div>
                      )}
                    </td>
                    <td className="hide-lg muted truncate" style={{ maxWidth: 260 }}>
                      {x.subject ?? <span className="faint">—</span>}
                    </td>
                    {!phone && <td className="hide-md small subtle">{x.valid_until ? dateShort(x.valid_until) : '—'}</td>}
                    <td>
                      <QuoteStatusPill status={x.display_status} />
                      {x.invoice_number && <div className="cell-sub mono">→ {x.invoice_number}</div>}
                    </td>
                    <td className="num">
                      <Amount cents={x.subtotal} muted={x.status === 'declined'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
