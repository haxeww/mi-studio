// Payment reminder e-mail, drafted from the invoice. The studio sends it from its own mailbox;
// the app records that it went out.
import { Copy, Mail } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { Invoice } from '../../../shared/types.ts';
import { http } from '../lib/api.ts';
import { date, money } from '../lib/format.ts';
import { useAction, useSettings } from '../lib/queries.ts';
import { Button } from './ui/button.tsx';
import { Segmented } from './ui/display.tsx';
import { Field, Input, Textarea } from './ui/form.tsx';
import { Dialog } from './ui/overlay.tsx';

export const LEVEL_LABEL: Record<number, string> = { 1: 'Rappel courtois', 2: 'Relance ferme', 3: 'Dernier rappel' };

function draft(level: number, o: { invoice: Invoice; daysLate: number; studio: string; penalty: string | null; iban: string | null; contact: string | null }) {
  const inv = o.invoice;
  const rest = money(inv.total - inv.paid_total);
  const ref = `facture ${inv.number} du ${date(inv.issue_date, 'd MMMM yyyy')}`;
  const due = inv.due_date ? date(inv.due_date, 'd MMMM yyyy') : '';
  const hello = o.contact ? `Bonjour ${o.contact},` : 'Bonjour,';
  const pay = o.iban ? `\n\nPour rappel, le règlement peut se faire par virement sur le compte suivant : ${o.iban}.` : '';
  const sign = `\n\nBien cordialement,\n${o.studio}`;
  if (level === 1) {
    return {
      subject: `Rappel : ${ref}`,
      body: `${hello}\n\nSauf erreur de notre part, la ${ref}, d'un montant de ${rest}, arrivée à échéance le ${due}, n'a pas encore été réglée.\n\nIl s'agit peut-être d'un simple oubli : pourriez-vous vérifier de votre côté ? Si le paiement a été effectué entre-temps, merci de ne pas tenir compte de ce message.${pay}${sign}`,
    };
  }
  if (level === 2) {
    return {
      subject: `Relance : ${ref} en attente de règlement`,
      body: `${hello}\n\nMalgré notre précédent rappel, la ${ref} reste impayée à ce jour, soit ${o.daysLate} jours après son échéance du ${due}. Le montant restant dû est de ${rest}.\n\nNous vous remercions de bien vouloir procéder au règlement dans les plus brefs délais, ou de nous indiquer la date à laquelle il interviendra.${pay}${sign}`,
    };
  }
  return {
    subject: `Dernier rappel avant mise en demeure : ${ref}`,
    body: `${hello}\n\nNous n'avons toujours pas reçu le règlement de la ${ref}, échue depuis le ${due} (${o.daysLate} jours de retard). Le montant restant dû est de ${rest}.\n\nSans règlement sous 8 jours, nous serons contraints d'engager une procédure de recouvrement.${o.penalty ? `\n\nNous vous rappelons les conditions figurant sur la facture : ${o.penalty}` : ''}${pay}${sign}`,
  };
}

export function DunningDialog({
  invoice,
  clientEmail,
  daysLate,
  previous,
  onClose,
}: {
  invoice: Invoice;
  clientEmail: string | null;
  daysLate: number;
  previous: number;
  onClose: () => void;
}) {
  const { data: settings } = useSettings();
  const [level, setLevel] = useState(Math.min(3, previous + 1));
  const contact = invoice.client_snapshot?.contact ?? null;
  const base = useMemo(
    () =>
      draft(level, {
        invoice,
        daysLate,
        studio: settings?.studio.legal_name ?? settings?.studio.name ?? 'MI Design',
        penalty: settings?.invoicing.late_penalty ?? null,
        iban: settings?.studio.iban ?? null,
        contact,
      }),
    [level, invoice, daysLate, settings, contact],
  );
  const [edited, setEdited] = useState<{ level: number; subject: string; body: string } | null>(null);
  const text = edited && edited.level === level ? edited : { level, ...base };
  const [to, setTo] = useState(clientEmail ?? '');
  const mark = useAction(() => http.post(`/invoices/${invoice.id}/reminders`, { level }), { success: 'Relance enregistrée', onSuccess: onClose });

  const mailto = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(text.subject)}&body=${encodeURIComponent(text.body)}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${text.subject}\n\n${text.body}`);
      toast.success('E-mail copié');
    } catch {
      toast.error('Copie impossible sur ce navigateur');
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={`Relancer ${invoice.client_name} · ${invoice.number}`}
      description={`${money(invoice.total - invoice.paid_total)} restant dû · ${daysLate} jour${daysLate > 1 ? 's' : ''} de retard${previous ? ` · ${previous} relance${previous > 1 ? 's' : ''} déjà envoyée${previous > 1 ? 's' : ''}` : ''}`}
      footer={
        <>
          <Button variant="ghost" className="left" icon={Copy} onClick={copy}>
            Copier
          </Button>
          <a className="btn btn-secondary" href={mailto}>
            <Mail aria-hidden /> <span className="btn-label">Ouvrir dans ma messagerie</span>
          </a>
          <Button variant="primary" loading={mark.isPending} onClick={() => mark.mutate(undefined)}>
            Marquer comme relancée
          </Button>
        </>
      }
    >
      <div className="dialog-body col gap-4">
        <Segmented value={String(level)} onChange={(v) => setLevel(Number(v))} label="Ton de la relance" items={[1, 2, 3].map((l) => ({ value: String(l), label: LEVEL_LABEL[l] }))} />
        <Field label="Destinataire" htmlFor="dun-to" hint={clientEmail ? undefined : "Pas d'e-mail sur la fiche client"}>
          <Input id="dun-to" type="email" value={to} onChange={setTo} placeholder="client@exemple.fr" />
        </Field>
        <Field label="Objet" htmlFor="dun-subject">
          <Input id="dun-subject" value={text.subject} onChange={(v) => setEdited({ ...text, subject: v })} />
        </Field>
        <Field label="Message" htmlFor="dun-body">
          <Textarea id="dun-body" value={text.body} onChange={(v) => setEdited({ ...text, body: v })} rows={12} />
        </Field>
        <p className="tiny subtle">Envoyez l'e-mail depuis votre messagerie, puis cliquez sur « Marquer comme relancée » : la relance apparaît dans l'historique de la facture.</p>
      </div>
    </Dialog>
  );
}
