import { CheckCircle2, MailWarning } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { OverdueInvoice } from '../../../shared/types.ts';
import { Amount, PageHeader } from '../components/common.tsx';
import { DunningDialog, LEVEL_LABEL } from '../components/DunningDialog.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, SkeletonRows } from '../components/ui/display.tsx';
import { dateShort, money, relative } from '../lib/format.ts';
import { useOverdue } from '../lib/queries.ts';

export default function PaymentReminders() {
  const { data, isLoading } = useOverdue();
  const [open, setOpen] = useState<OverdueInvoice | null>(null);
  const total = (data ?? []).reduce((s, o) => s + o.invoice.total - o.invoice.paid_total, 0);

  return (
    <>
      <PageHeader
        title={
          <>
            <MailWarning aria-hidden /> Relances
            {data && data.length > 0 && <span className="subtle" style={{ fontWeight: 500 }}>{data.length}</span>}
          </>
        }
      />
      <div className="panel-scroll">
        <div className="page narrow">
          {data && data.length > 0 && (
            <p className="page-lede mb-4">
              {money(total)} en retard sur {data.length} facture{data.length > 1 ? 's' : ''}. Chaque relance propose un e-mail prêt à envoyer, plus ferme à chaque niveau.
            </p>
          )}
          {isLoading && <SkeletonRows rows={4} />}
          {data && data.length === 0 && <EmptyState icon={CheckCircle2} title="Aucune facture en retard" text="Les factures envoyées et non payées après leur échéance apparaîtront ici." />}
          {data && data.length > 0 && (
            <div className="card">
              <div className="list">
                {data.map((o) => {
                  const last = o.reminders.at(-1);
                  return (
                    <div key={o.invoice.id} className="list-item">
                      <div className="grow" style={{ minWidth: 0 }}>
                        <Link to={`/invoices/${o.invoice.id}`} className="medium hover-underline truncate" style={{ display: 'block' }}>
                          {o.invoice.client_name} <span className="mono subtle small">· {o.invoice.number}</span>
                        </Link>
                        <div className="small subtle truncate">
                          <span className="bad-text medium">{o.days_late} j de retard</span> · échue le {dateShort(o.invoice.due_date)}
                          {last ? ` · ${LEVEL_LABEL[last.level].toLowerCase()} ${relative(last.sent_at)}` : ' · jamais relancée'}
                        </div>
                      </div>
                      <Amount cents={o.invoice.total - o.invoice.paid_total} className="medium" />
                      <Button size="sm" variant={o.reminders.length >= 3 ? 'secondary' : 'primary'} onClick={() => setOpen(o)}>
                        Relancer
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
      {open && <DunningDialog invoice={open.invoice} clientEmail={open.client_email} daysLate={open.days_late} previous={open.reminders.length} onClose={() => setOpen(null)} />}
    </>
  );
}
