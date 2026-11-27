import { BarChart3, Download } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PAYMENT_METHOD_LABEL } from '../../../shared/constants.ts';
import { addDaysISO, todayISO } from '../../../shared/invoice.ts';
import { BarList, ColumnChart, Legend } from '../components/charts.tsx';
import { Amount, DueDate, InvoiceStatusPill, PageHeader } from '../components/common.tsx';
import { Button } from '../components/ui/button.tsx';
import { Segmented, Skeleton } from '../components/ui/display.tsx';
import { Input } from '../components/ui/form.tsx';
import { dateShort, monthLabel, money } from '../lib/format.ts';
import { useFinance } from '../lib/queries.ts';
import { downloadCSV } from '../lib/table.ts';

type Period = 'year' | '12m' | 'last' | 'all' | 'custom';

function rangeFor(p: Period, custom: { from: string; to: string }): { from: string; to: string } {
  const today = todayISO();
  const y = Number(today.slice(0, 4));
  switch (p) {
    case 'year':
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    case '12m': {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - 11);
      return { from: todayISO(d), to: today };
    }
    case 'last':
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    case 'all':
      return { from: '2015-01-01', to: addDaysISO(today, 366) };
    default:
      return custom;
  }
}

export default function Finance() {
  const navigate = useNavigate();
  const [period, setPeriod] = useState<Period>('year');
  const [custom, setCustom] = useState({ from: `${new Date().getFullYear()}-01-01`, to: todayISO() });
  const { from, to } = rangeFor(period, custom);
  const { data, isFetching } = useFinance(from, to);

  // "All time" starts at the first month with activity to avoid a long flat axis.
  const series = (() => {
    if (!data) return [];
    if (period !== 'all') return data.series;
    const first = data.series.findIndex((p) => p.invoiced || p.collected);
    const last = data.series.length - 1 - [...data.series].reverse().findIndex((p) => p.invoiced || p.collected);
    return first === -1 ? data.series.slice(-12) : data.series.slice(first, last + 1);
  })();

  const exportCsv = () =>
    data &&
    downloadCSV(
      `finances-${from}-${to}.csv`,
      ['Mois', 'Facturé HT (€)', 'Encaissé (€)'],
      data.series.map((p) => [p.month, (p.invoiced / 100).toFixed(2).replace('.', ','), (p.collected / 100).toFixed(2).replace('.', ',')]),
    );

  return (
    <>
      <PageHeader
        title={
          <>
            <BarChart3 aria-hidden /> Finances
          </>
        }
        actions={
          <Button size="sm" variant="ghost" icon={Download} onClick={exportCsv} disabled={!data}>
            <span className="hide-sm">Exporter</span>
          </Button>
        }
      />
      <div className="toolbar">
        <Segmented
          value={period}
          onChange={setPeriod}
          label="Période"
          items={[
            { value: 'year', label: String(new Date().getFullYear()) },
            { value: '12m', label: '12 mois' },
            { value: 'last', label: String(new Date().getFullYear() - 1) },
            { value: 'all', label: 'Tout' },
            { value: 'custom', label: 'Personnalisée' },
          ]}
        />
        {period === 'custom' && (
          <div className="row gap-2">
            <Input type="date" value={custom.from} onChange={(v) => v && setCustom((c) => ({ ...c, from: v }))} inputSize="sm" aria-label="Du" />
            <span className="subtle">→</span>
            <Input type="date" value={custom.to} onChange={(v) => v && setCustom((c) => ({ ...c, to: v }))} inputSize="sm" aria-label="Au" />
          </div>
        )}
        <span className="spacer" />
        {isFetching && <span className="spinner" style={{ width: 14, height: 14, color: 'var(--fg-3)' }} aria-label="Mise à jour" />}
      </div>
      <div className="panel-scroll">
        <div className="page">
          <div className="stat-strip" style={{ ['--cols' as string]: 5 }}>
            <div className="stat">
              <span className="stat-label">Chiffre d'affaires HT</span>
              <span className="stat-value">{data ? money(data.invoiced_ht, { round: true }) : <Skeleton w={90} h={22} />}</span>
              <span className="stat-sub">{data ? `${data.invoice_count} factures · ${money(data.invoiced_ttc, { round: true })} TTC` : ' '}</span>
            </div>
            <div className="stat">
              <span className="stat-label">Encaissé</span>
              <span className="stat-value">{data ? money(data.collected, { round: true }) : <Skeleton w={90} h={22} />}</span>
              <span className="stat-sub">paiements reçus sur la période</span>
            </div>
            <div className="stat">
              <span className="stat-label">Reste à percevoir</span>
              <span className="stat-value">{data ? money(data.outstanding, { round: true }) : <Skeleton w={90} h={22} />}</span>
              <span className="stat-sub">toutes factures ouvertes</span>
            </div>
            <div className="stat">
              <span className="stat-label">En retard</span>
              <span className={`stat-value ${data?.overdue ? 'bad-text' : ''}`}>{data ? money(data.overdue, { round: true }) : <Skeleton w={90} h={22} />}</span>
              <span className="stat-sub">{data ? `${data.overdue_count} facture${data.overdue_count > 1 ? 's' : ''}` : ' '}</span>
            </div>
            <div className="stat">
              <span className="stat-label">Panier moyen</span>
              <span className="stat-value">{data ? money(data.average_invoice, { round: true }) : <Skeleton w={90} h={22} />}</span>
              <span className="stat-sub">HT par facture</span>
            </div>
          </div>

          <section className="card mt-4">
            <div className="card-head">
              <div>
                <div className="card-title">Revenus par mois</div>
                <div className="card-sub">Facturé HT à la date d'émission · encaissé TTC à la date de paiement</div>
              </div>
              <div className="actions">
                <Legend
                  series={[
                    { key: 'i', label: 'Facturé HT', color: 'var(--series-1)' },
                    { key: 'c', label: 'Encaissé', color: 'var(--series-2)' },
                  ]}
                />
              </div>
            </div>
            <div className="card-body">
              {data ? (
                <ColumnChart
                  labels={series.map((p) => (series.length > 14 ? monthLabel(p.month).slice(0, 1).toUpperCase() + p.month.slice(2, 4) : monthLabel(p.month)))}
                  tooltipTitle={(i) => monthLabel(series[i].month, true)}
                  series={[
                    { key: 'invoiced', label: 'Facturé HT', color: 'var(--series-1)', values: series.map((p) => p.invoiced) },
                    { key: 'collected', label: 'Encaissé', color: 'var(--series-2)', values: series.map((p) => p.collected) },
                  ]}
                />
              ) : (
                <Skeleton h={260} />
              )}
            </div>
          </section>

          <div className="grid-3 mt-4">
            <section className="card">
              <div className="card-head">
                <div className="card-title">Par prestation</div>
              </div>
              <div className="card-body">
                <BarList rows={(data?.by_category ?? []).map((c) => ({ key: c.id ?? 'none', label: c.name, value: c.amount, swatch: c.color }))} />
              </div>
            </section>
            <section className="card">
              <div className="card-head">
                <div className="card-title">Meilleurs clients</div>
              </div>
              <div className="card-body">
                <BarList
                  rows={(data?.by_client ?? []).map((c) => ({
                    key: c.id,
                    label: c.name,
                    value: c.amount,
                    sub: `${c.count} facture${c.count > 1 ? 's' : ''}`,
                    href: `/clients/${c.id}`,
                  }))}
                />
              </div>
            </section>
            <section className="card">
              <div className="card-head">
                <div className="card-title">Moyens de paiement</div>
              </div>
              <div className="card-body">
                <BarList color="var(--series-2)" rows={(data?.by_method ?? []).map((m) => ({ key: m.method, label: PAYMENT_METHOD_LABEL[m.method], value: m.amount }))} />
              </div>
            </section>
          </div>

          <div className="grid-2 mt-4">
            <section className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">À encaisser</div>
                  <div className="card-sub">Factures envoyées non soldées</div>
                </div>
              </div>
              <div className="card-body flush">
                {data && data.outstanding_invoices.length === 0 && <div className="subtle small" style={{ padding: '10px 16px 18px' }}>Rien à relancer, tout est encaissé.</div>}
                {data && data.outstanding_invoices.length > 0 && (
                  <div className="table-wrap">
                    <table className="table inset compact">
                      <tbody>
                        {data.outstanding_invoices.map((i) => (
                          <tr key={i.id} className="clickable" onClick={() => navigate(`/invoices/${i.id}`)}>
                            <td>
                              <div className="cell-main mono">{i.number}</div>
                              <div className="cell-sub truncate" style={{ maxWidth: 200 }}>
                                {i.client_name}
                              </div>
                            </td>
                            <td className="small">
                              <DueDate date={i.due_date} />
                            </td>
                            <td className="hide-sm">
                              <InvoiceStatusPill status={i.display_status} />
                            </td>
                            <td className="num">
                              <Amount cents={i.total - i.paid_total} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
            <section className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">Encaissements de la période</div>
                  <div className="card-sub">{data ? `${data.payments.length} paiement${data.payments.length > 1 ? 's' : ''}` : ' '}</div>
                </div>
              </div>
              <div className="card-body flush" style={{ maxHeight: 380, overflowY: 'auto' }}>
                {data && data.payments.length === 0 && <div className="subtle small" style={{ padding: '10px 16px 18px' }}>Aucun paiement sur cette période.</div>}
                <div className="list">
                  {data?.payments.map((p) => (
                    <button key={p.id} type="button" className="list-item" onClick={() => navigate(`/invoices/${p.invoice_id}`)}>
                      <span className="mono subtle small" style={{ width: 70 }}>
                        {dateShort(p.date)}
                      </span>
                      <span className="grow truncate small">
                        <span className="medium">{p.client_name}</span>
                        <span className="subtle">
                          {' '}
                          · {p.invoice_number} · {PAYMENT_METHOD_LABEL[p.method]}
                        </span>
                      </span>
                      <Amount cents={p.amount} className="small medium" />
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </>
  );
}
