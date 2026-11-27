import type { FormEvent } from 'react';
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS, type PaymentMethod } from '../../../../shared/constants.ts';
import { todayISO } from '../../../../shared/invoice.ts';
import { paymentSchema } from '../../../../shared/schemas.ts';
import type { Invoice } from '../../../../shared/types.ts';
import { http } from '../../lib/api.ts';
import { money } from '../../lib/format.ts';
import { useAction } from '../../lib/queries.ts';
import { useForm } from '../../lib/use-form.ts';
import { Button } from '../ui/button.tsx';
import { Field, Input, MoneyInput, Select } from '../ui/form.tsx';
import { Dialog } from '../ui/overlay.tsx';

export function PaymentDialog({ open, onClose, invoice }: { open: boolean; onClose: () => void; invoice: Invoice }) {
  const remaining = invoice.total - invoice.paid_total;
  const f = useForm<{ amount: number | null; date: string; method: PaymentMethod; reference: string; note: string }>({
    amount: remaining,
    date: todayISO(),
    method: invoice.payment_method ?? 'transfer',
    reference: '',
    note: '',
  });
  const save = useAction((data: unknown) => http.post<Invoice>(`/invoices/${invoice.id}/payments`, data), {
    success: (inv) => (inv.status === 'paid' ? 'Facture soldée' : 'Paiement enregistré'),
    onSuccess: onClose,
    onError: f.applyServerErrors,
    silentFieldErrors: true,
  });
  const v = f.values;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const data = f.validate(paymentSchema);
    if (data) save.mutate(data);
  };
  return (
    <Dialog open={open} onClose={onClose} size="sm" title="Enregistrer un paiement" description={`${invoice.number} · reste à payer ${money(remaining)}`}>
      <form onSubmit={submit}>
        <div className="dialog-body">
          <div className="form-section">
            <div className="form-grid">
              <Field label="Montant reçu" error={f.errors.amount} htmlFor="pay-amount">
                <MoneyInput id="pay-amount" value={v.amount} onChange={(c) => f.set('amount', c)} invalid={!!f.errors.amount} />
              </Field>
              <Field label="Date" error={f.errors.date} htmlFor="pay-date">
                <Input id="pay-date" type="date" value={v.date} onChange={(x) => f.set('date', x)} />
              </Field>
            </div>
            <Field label="Moyen de paiement" htmlFor="pay-method">
              <Select id="pay-method" value={v.method} onChange={(m) => f.set('method', m)} options={PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABEL[m] }))} />
            </Field>
            <Field label="Référence" optional htmlFor="pay-ref" hint="Numéro de virement, de chèque…">
              <Input id="pay-ref" value={v.reference} onChange={(x) => f.set('reference', x)} />
            </Field>
          </div>
        </div>
        <div className="dialog-foot">
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button variant="primary" type="submit" loading={save.isPending}>
            Enregistrer
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
