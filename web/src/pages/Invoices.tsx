import { Download, FilePlus2, FileText } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { INVOICE_STATUS_LABEL } from '../../../shared/constants.ts';
import type { Invoice } from '../../../shared/types.ts';
import { Amount, DueDate, InvoiceStatusPill, PageHeader } from '../components/common.tsx';
import { useCreate } from '../components/create.tsx';
import { InvoiceCards } from '../components/mobile-lists.tsx';
import { PHONE, useMediaQuery } from '../lib/media.ts';
import { SortTh } from '../components/SortHeader.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, SkeletonRows, Tabs } from '../components/ui/display.tsx';
import { SearchInput } from '../components/ui/form.tsx';
import { dateShort, money } from '../lib/format.ts';
import { useInvoices } from '../lib/queries.ts';
import { downloadCSV, matches, useSort } from '../lib/table.ts';

type Filter = 'all' | 'draft' | 'open' | 'overdue' | 'paid' | 'cancelled';
const FILTERS: Record<Filter, (i: Invoice) => boolean> = {
  all: () => true,
  draft: (i) => i.status === 'draft',
  open: (i) => i.status === 'sent',
  overdue: (i) => i.display_status === 'overdue',
  paid: (i) => i.status === 'paid',
  cancelled: (i) => i.status === 'cancelled',
};

export default function Invoices() {
  const { data, isLoading } = useInvoices();
  const create = useCreate();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filter = (params.get('status') as Filter) ?? 'all';
  const [q, setQ] = useState('');
  const year = String(new Date().getFullYear());
  const phone = useMediaQuery(PHONE);

  const all = data ?? [];
  const rows = all.filter((i) => FILTERS[filter](i) && matches(q, i.number, i.client_name, i.subject, i.project_name));
  const { sorted, sort, toggle } = useSort(
    rows,
    {
      number: (i) => i.number ?? '~',
      client: (i) => i.client_name ?? '',
      issue: (i) => i.issue_date,
      due: (i) => i.due_date,
      total: (i) => i.total,
    },
    { key: 'issue', dir: 'desc' },
  );

  const issuedThisYear = all.filter((i) => (i.status === 'sent' || i.status === 'paid') && i.issue_date.startsWith(year));
  const invoicedYear = issuedThisYear.reduce((s, i) => s + i.subtotal, 0);
  const collectedYear = issuedThisYear.reduce((s, i) => s + i.paid_total, 0);
  const open = all.filter((i) => i.status === 'sent');
  const pending = open.reduce((s, i) => s + i.total - i.paid_total, 0);
  const overdue = all.filter((i) => i.display_status === 'overdue');
  const overdueAmount = overdue.reduce((s, i) => s + i.total - i.paid_total, 0);
  const count = (f: Filter) => all.filter(FILTERS[f]).length;

  const exportCsv = () =>
    downloadCSV(
      `factures-mi-design-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Numéro', 'Client', 'Objet', 'Émise le', 'Échéance', 'Statut', 'Total HT', 'TVA', 'Total TTC', 'Payé'],
      sorted.map((i) => [
        i.number ?? 'Brouillon',
        i.client_name,
        i.subject,
        i.issue_date,
        i.due_date,
        INVOICE_STATUS_LABEL[i.display_status],
        (i.subtotal / 100).toFixed(2).replace('.', ','),
        (i.vat_total / 100).toFixed(2).replace('.', ','),
        (i.total / 100).toFixed(2).replace('.', ','),
        (i.paid_total / 100).toFixed(2).replace('.', ','),
      ]),
    );

  return (
    <>
      <PageHeader
        title={
          <>
            <FileText aria-hidden /> Factures
          </>
        }
        actions={
          <>
            <Button variant="ghost" size="sm" icon={Download} onClick={exportCsv} disabled={!sorted.length} className="hide-sm">
              Exporter
            </Button>
            <Button variant="primary" size="sm" icon={FilePlus2} onClick={() => create.newInvoice()}>
              Nouvelle facture
            </Button>
          </>
        }
      />
      <div className="panel-scroll">
        <div className="inv-summary">
          <div className="stat-strip" style={{ ['--cols' as string]: 4 }}>
            <div className="stat">
              <span className="stat-label">Facturé en {year}</span>
              <span className="stat-value">{money(invoicedYear, { round: true })}</span>
              <span className="stat-sub">HT · {issuedThisYear.length} factures</span>
            </div>
            <div className="stat">
              <span className="stat-label">Encaissé en {year}</span>
              <span className="stat-value">{money(collectedYear, { round: true })}</span>
              <span className="stat-sub">sur les factures de l'année</span>
            </div>
            <button type="button" className="stat" style={{ textAlign: 'left' }} onClick={() => setParams({ status: 'open' })}>
              <span className="stat-label">En attente</span>
              <span className="stat-value">{money(pending, { round: true })}</span>
              <span className="stat-sub">{open.length} à encaisser</span>
            </button>
            <button type="button" className="stat" style={{ textAlign: 'left' }} onClick={() => setParams({ status: 'overdue' })}>
              <span className="stat-label">En retard</span>
              <span className={`stat-value ${overdueAmount ? 'bad-text' : ''}`}>{money(overdueAmount, { round: true })}</span>
              <span className="stat-sub">{overdue.length ? `${overdue.length} relance${overdue.length > 1 ? 's' : ''} à faire` : 'Tout est à jour'}</span>
            </button>
          </div>
        </div>
        <div className="toolbar" style={{ borderTop: '1px solid var(--line)', paddingTop: 0, paddingBottom: 0, gap: 16 }}>
          <Tabs
            value={filter}
            onChange={(f) => setParams(f === 'all' ? {} : { status: f })}
            className="toolbar-tabs"
            items={[
              { value: 'all', label: 'Toutes', count: count('all') },
              { value: 'draft', label: 'Brouillons', count: count('draft') },
              { value: 'open', label: 'À encaisser', count: count('open') },
              { value: 'overdue', label: 'En retard', count: count('overdue') },
              { value: 'paid', label: 'Payées', count: count('paid') },
              { value: 'cancelled', label: 'Annulées', count: count('cancelled') },
            ]}
          />
          <span className="spacer" />
          <SearchInput value={q} onChange={setQ} placeholder="Numéro, client, objet…" size="sm" className="toolbar-search" />
        </div>
        {isLoading && <SkeletonRows rows={8} />}
        {data && all.length === 0 && (
          <EmptyState
            icon={FileText}
            title="Aucune facture"
            text="Numérotation automatique et continue, TVA, acomptes et suivi des paiements."
            actions={
              <Button variant="primary" icon={FilePlus2} onClick={() => create.newInvoice()}>
                Créer une facture
              </Button>
            }
          />
        )}
        {data && all.length > 0 && sorted.length === 0 && <EmptyState compact icon={FileText} title="Aucune facture ne correspond" />}
        {sorted.length > 0 && phone && <InvoiceCards invoices={sorted} />}
        {sorted.length > 0 && !phone && (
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
                  <SortTh k="issue" sort={sort} onSort={toggle} className="hide-sm">
                    Émise
                  </SortTh>
                  <SortTh k="due" sort={sort} onSort={toggle} className="hide-md">
                    Échéance
                  </SortTh>
                  <th>Statut</th>
                  <SortTh k="total" sort={sort} onSort={toggle} className="num">
                    TTC
                  </SortTh>
                  <th className="num hide-sm">Reste</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((i) => {
                  const rest = i.status === 'sent' ? i.total - i.paid_total : 0;
                  return (
                    <tr key={i.id} className="clickable" onClick={() => navigate(`/invoices/${i.id}`)}>
                      <td className="mono medium">{i.number ?? <span className="subtle">Brouillon</span>}</td>
                      <td>
                        <div className="cell-main truncate" style={{ maxWidth: 240 }}>
                          {i.client_name}
                        </div>
                        {i.project_name && <div className="cell-sub truncate" style={{ maxWidth: 240 }}>{i.project_name}</div>}
                      </td>
                      <td className="hide-lg muted truncate" style={{ maxWidth: 260 }}>
                        {i.subject ?? <span className="faint">—</span>}
                      </td>
                      <td className="hide-sm muted small">{dateShort(i.issue_date)}</td>
                      <td className="hide-md small">{i.status === 'sent' ? <DueDate date={i.due_date} /> : <span className="subtle">{dateShort(i.due_date)}</span>}</td>
                      <td>
                        <InvoiceStatusPill status={i.display_status} />
                      </td>
                      <td className="num">
                        <Amount cents={i.total} muted={i.status === 'cancelled'} />
                      </td>
                      <td className="num hide-sm">{rest > 0 ? <Amount cents={rest} /> : <span className="faint">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
