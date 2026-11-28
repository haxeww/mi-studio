import {
  Ban,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  FileDown,
  FileText,
  MailWarning,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Printer,
  RotateCcw,
  Send,
  Share2,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { canShareFiles, isStandalone, saveFile } from '../lib/pwa.ts';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS } from '../../../shared/constants.ts';
import { todayISO } from '../../../shared/invoice.ts';
import type { Invoice } from '../../../shared/types.ts';
import { ActivityFeed, Amount, Crumbs, DueDate, InvoiceStatusPill, PageHeader, UserName } from '../components/common.tsx';
import { DocumentRows, UploadDialog } from '../components/documents.tsx';
import { DunningDialog, LEVEL_LABEL } from '../components/DunningDialog.tsx';
import { PaymentDialog } from '../components/forms/PaymentForm.tsx';
import { FitToWidth } from '../components/FitToWidth.tsx';
import { InvoiceDocument, snapshotFromClient } from '../components/InvoiceDocument.tsx';
import { usePresenceLabel } from '../components/layout/AppShell.tsx';
import { Button } from '../components/ui/button.tsx';
import { DetailSkeleton, EmptyState, Meter } from '../components/ui/display.tsx';
import { Menu, useConfirm } from '../components/ui/overlay.tsx';
import { http } from '../lib/api.ts';
import { clientName, date, dateShort, daysUntil, money, relative } from '../lib/format.ts';
import { useAction, useInvoice, useSettings } from '../lib/queries.ts';

export default function InvoiceView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { data, isLoading, error } = useInvoice(id);
  const { data: settings } = useSettings();
  const [paying, setPaying] = useState(false);
  const [attach, setAttach] = useState(false);
  const [dunning, setDunning] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const shareable = useMemo(() => canShareFiles(), []);

  const pdf = async (mode: 'download' | 'share') => {
    if (!data) return;
    const inv = data.invoice;
    const client = inv.client_snapshot?.name ?? clientName(data.client);
    const safe = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    const name = inv.number ? `Facture-${safe(inv.number)}-${safe(client).slice(0, 40)}.pdf` : `Brouillon-facture-${safe(client).slice(0, 40)}.pdf`;
    setPdfBusy(true);
    try {
      const res = await saveFile(`/api/invoices/${inv.id}/pdf`, name, { share: mode === 'share', title: `Facture ${inv.number ?? ''} · ${client}`.trim() });
      if (res === 'downloaded' && mode === 'download') toast.success('PDF téléchargé');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPdfBusy(false);
    }
  };
  usePresenceLabel(data ? `Facture · ${data.invoice.number ?? 'brouillon'}` : null);

  const issue = useAction(() => http.post<Invoice>(`/invoices/${id}/issue`), { success: (i) => `Facture ${i.number} émise` });
  const setStatus = useAction((status: 'sent' | 'cancelled') => http.post<Invoice>(`/invoices/${id}/status`, { status }), {
    success: (i) => (i.status === 'cancelled' ? 'Facture annulée' : 'Facture réactivée'),
  });
  const markPaid = useAction((method: string) => http.post<Invoice>(`/invoices/${id}/mark-paid`, { method, date: todayISO() }), { success: 'Facture marquée comme payée' });
  const duplicate = useAction(() => http.post<Invoice>(`/invoices/${id}/duplicate`), {
    success: 'Facture dupliquée en brouillon',
    onSuccess: (i) => navigate(`/invoices/${i.id}/edit`),
  });
  const remove = useAction(() => http.del(`/invoices/${id}`), { success: 'Brouillon supprimé', onSuccess: () => navigate('/invoices') });
  const removePayment = useAction((pid: string) => http.del(`/invoices/${id}/payments/${pid}`), { success: 'Paiement supprimé' });

  if (error) {
    return (
      <>
        <PageHeader title={<Crumbs items={[{ label: 'Factures', to: '/invoices' }, { label: 'Introuvable' }]} />} />
        <EmptyState icon={FileText} title="Facture introuvable" actions={<Link to="/invoices" className="btn btn-secondary">Retour aux factures</Link>} />
      </>
    );
  }

  const inv = data?.invoice;
  const remaining = inv ? inv.total - inv.paid_total : 0;
  const editable = inv && (inv.status === 'draft' || inv.status === 'sent');

  return (
    <>
      <PageHeader
        title={
          <Crumbs
            items={[
              { label: 'Factures', to: '/invoices' },
              { label: inv ? <span className="mono">{inv.number ?? 'Brouillon'}</span> : '…' },
            ]}
          />
        }
        actions={
          inv && (
            <>
              <span className="hide-sm">
                <InvoiceStatusPill status={inv.display_status} />
              </span>
              {inv.status === 'draft' && (
                <>
                  <Link to={`/invoices/${inv.id}/edit`} className="btn btn-secondary btn-sm">
                    <Pencil aria-hidden /> <span className="btn-label">Modifier</span>
                  </Link>
                  <Button size="sm" variant="primary" icon={Send} loading={issue.isPending} onClick={() => issue.mutate(undefined)}>
                    Émettre
                  </Button>
                </>
              )}
              {inv.display_status === 'overdue' && (
                <Button size="sm" icon={MailWarning} onClick={() => setDunning(true)}>
                  Relancer
                </Button>
              )}
              {inv.status === 'sent' && (
                <Button size="sm" variant="primary" icon={CreditCard} onClick={() => setPaying(true)}>
                  Paiement
                </Button>
              )}
              <Menu
                align="end"
                width={250}
                trigger={(p) => (
                  <button type="button" className="btn btn-secondary btn-sm" title="PDF, partage, impression" {...p}>
                    {pdfBusy ? <span className="spinner" aria-hidden /> : <FileDown aria-hidden />} <span className="btn-label">PDF</span>
                  </button>
                )}
                items={[
                  { label: 'Télécharger le PDF', icon: Download, onSelect: () => pdf('download') },
                  shareable && { label: 'Envoyer… (Mail, WhatsApp, Fichiers)', icon: Share2, onSelect: () => pdf('share') },
                  'sep',
                  {
                    label: 'Imprimer',
                    icon: Printer,
                    onSelect: () => {
                      // Installed app: stay in the same window (a new one would not be signed in).
                      if (isStandalone()) navigate(`/invoices/${inv.id}/print`);
                      else window.open(`/invoices/${inv.id}/print`, '_blank', 'noopener');
                    },
                  },
                ]}
              />
              <Menu
                align="end"
                width={250}
                trigger={(p) => (
                  <button type="button" className="icon-btn" aria-label="Plus d'actions" {...p}>
                    <MoreHorizontal aria-hidden />
                  </button>
                )}
                items={[
                  inv.status === 'sent' && { section: 'Marquer comme payée' },
                  ...(inv.status === 'sent'
                    ? PAYMENT_METHODS.slice(0, 4).map((m) => ({ label: `Soldée par ${PAYMENT_METHOD_LABEL[m].toLowerCase()}`, icon: CheckCircle2, onSelect: () => markPaid.mutate(m) }))
                    : []),
                  inv.status === 'sent' && 'sep',
                  inv.status === 'sent' && { label: 'Modifier', icon: Pencil, onSelect: () => navigate(`/invoices/${inv.id}/edit`) },
                  { label: 'Joindre un PDF', icon: Paperclip, onSelect: () => setAttach(true) },
                  { label: 'Dupliquer', icon: Copy, onSelect: () => duplicate.mutate(undefined) },
                  inv.status === 'cancelled' && { label: 'Réactiver', icon: RotateCcw, onSelect: () => setStatus.mutate('sent') },
                  (inv.status === 'sent' || inv.status === 'paid') && 'sep',
                  (inv.status === 'sent' || inv.status === 'paid') && {
                    label: 'Annuler la facture',
                    icon: Ban,
                    danger: true,
                    onSelect: async () => {
                      if (
                        await confirm({
                          title: `Annuler ${inv.number} ?`,
                          message: "La facture est conservée avec son numéro (obligation légale) mais n'est plus comptée dans le chiffre d'affaires. Pour une facture déjà payée, émettez plutôt un avoir.",
                          confirmLabel: 'Annuler la facture',
                          danger: true,
                        })
                      )
                        setStatus.mutate('cancelled');
                    },
                  },
                  inv.status === 'draft' && 'sep',
                  inv.status === 'draft' && {
                    label: 'Supprimer le brouillon',
                    icon: Trash2,
                    danger: true,
                    onSelect: async () => {
                      if (await confirm({ title: 'Supprimer ce brouillon ?', confirmLabel: 'Supprimer', danger: true })) remove.mutate(undefined);
                    },
                  },
                ]}
              />
            </>
          )
        }
      />
      <div className="panel-scroll">
        <div className="page">
          {isLoading || !data || !inv || !settings ? (
            <DetailSkeleton />
          ) : (
            <div className="split wide-side inv-split">
              <div className="paper-wrap">
                <FitToWidth>
                  <InvoiceDocument
                    data={{ ...inv, items: inv.items ?? [] }}
                    client={inv.client_snapshot ?? snapshotFromClient(data.client)}
                    studio={settings.studio}
                    invoicing={settings.invoicing}
                  />
                </FitToWidth>
              </div>
              <aside className="col gap-3">
                <div className="side-card">
                  <div className="side-card-head">
                    Règlement
                    <InvoiceStatusPill status={inv.display_status} />
                  </div>
                  <div className="pay-summary">
                    <div className="pay-total">
                      <Amount cents={inv.total} />
                      <span className="subtle small">TTC</span>
                    </div>
                    {inv.status !== 'draft' && inv.status !== 'cancelled' && (
                      <>
                        <Meter value={inv.total ? inv.paid_total / inv.total : 0} tone={inv.status === 'paid' ? 'ok' : undefined} />
                        <div className="row between small">
                          <span className="muted">Payé {money(inv.paid_total)}</span>
                          <span className={remaining > 0 ? 'medium' : 'ok-text medium'}>{remaining > 0 ? `Reste ${money(remaining)}` : 'Soldée'}</span>
                        </div>
                      </>
                    )}
                    {inv.status === 'draft' && (
                      <p className="small muted">
                        Brouillon : le numéro est attribué à l'émission, dans la suite continue de l'année {inv.issue_date.slice(0, 4)}.
                      </p>
                    )}
                    {inv.status === 'sent' && (
                      <Button variant="secondary" block icon={CreditCard} onClick={() => setPaying(true)}>
                        Enregistrer un paiement
                      </Button>
                    )}
                  </div>
                  <dl className="props">
                    <dt>Client</dt>
                    <dd>
                      <Link to={`/clients/${data.client.id}`} className="link">
                        {clientName(data.client)}
                      </Link>
                    </dd>
                    {data.project && (
                      <>
                        <dt>Projet</dt>
                        <dd>
                          <Link to={`/projects/${data.project.id}`} className="link">
                            {data.project.name}
                          </Link>
                        </dd>
                      </>
                    )}
                    <dt>Émise le</dt>
                    <dd>{date(inv.issue_date)}</dd>
                    <dt>Échéance</dt>
                    <dd>{inv.due_date ? <span className="row gap-2">{date(inv.due_date)} {inv.status === 'sent' && daysUntil(inv.due_date) <= 7 && <DueDate date={inv.due_date} />}</span> : '—'}</dd>
                    <dt>Paiement</dt>
                    <dd className={inv.payment_method ? '' : 'empty'}>{inv.payment_method ? PAYMENT_METHOD_LABEL[inv.payment_method] : 'Non précisé'}</dd>
                    <dt>Créée</dt>
                    <dd>
                      {relative(inv.created_at)} par <UserName userId={inv.created_by} />
                    </dd>
                  </dl>
                </div>

                {(data.reminders.length > 0 || inv.display_status === 'overdue') && (
                  <div className="side-card">
                    <div className="side-card-head">
                      Relances
                      {inv.display_status === 'overdue' && (
                        <button type="button" className="icon-btn sm" aria-label="Relancer" title="Relancer" onClick={() => setDunning(true)}>
                          <MailWarning aria-hidden />
                        </button>
                      )}
                    </div>
                    {data.reminders.length ? (
                      <ul className="payments">
                        {data.reminders.map((r) => (
                          <li key={r.id}>
                            <span className="pay-dot" style={{ background: 'var(--warn)', boxShadow: '0 0 0 3px var(--warn-soft)' }} aria-hidden />
                            <div className="grow" style={{ minWidth: 0 }}>
                              <div className="row between">
                                <span className="medium">{LEVEL_LABEL[r.level]}</span>
                                <span className="subtle small">{dateShort(r.sent_at)}</span>
                              </div>
                              <div className="subtle small truncate">
                                <UserName userId={r.created_by} />
                                {r.note ? ` · ${r.note}` : ''}
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="subtle small" style={{ padding: '4px 0 6px' }}>
                        En retard depuis le {dateShort(inv.due_date)}, pas encore relancée.
                      </div>
                    )}
                  </div>
                )}

                <div className="side-card">
                  <div className="side-card-head">Historique des paiements</div>
                  {inv.payments?.length ? (
                    <ul className="payments">
                      {inv.payments.map((p) => (
                        <li key={p.id}>
                          <span className="pay-dot" aria-hidden />
                          <div className="grow" style={{ minWidth: 0 }}>
                            <div className="row between">
                              <span className="medium num">{money(p.amount)}</span>
                              <span className="subtle small">{dateShort(p.date)}</span>
                            </div>
                            <div className="subtle small truncate">
                              {PAYMENT_METHOD_LABEL[p.method]}
                              {p.reference ? ` · ${p.reference}` : ''}
                              {p.note ? ` · ${p.note}` : ''} · <UserName userId={p.created_by} />
                            </div>
                          </div>
                          <button
                            type="button"
                            className="icon-btn sm"
                            aria-label="Supprimer ce paiement"
                            title="Supprimer"
                            onClick={async () => {
                              if (await confirm({ title: 'Supprimer ce paiement ?', message: `${money(p.amount)} du ${date(p.date)}. Le statut de la facture sera recalculé.`, confirmLabel: 'Supprimer', danger: true }))
                                removePayment.mutate(p.id);
                            }}
                          >
                            <Trash2 aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="subtle small" style={{ padding: '4px 0 6px' }}>
                      Aucun paiement enregistré.
                    </div>
                  )}
                </div>

                <div className="side-card">
                  <div className="side-card-head">
                    Pièces jointes
                    <button type="button" className="icon-btn sm" aria-label="Joindre un fichier" title="Joindre un PDF" onClick={() => setAttach(true)}>
                      <Paperclip aria-hidden />
                    </button>
                  </div>
                  {data.documents.length ? (
                    <div style={{ margin: '0 -16px' }}>
                      <DocumentRows docs={data.documents} />
                    </div>
                  ) : (
                    <div className="subtle small" style={{ padding: '4px 0 6px' }}>
                      Joignez la facture signée, un bon de commande…
                    </div>
                  )}
                </div>

                <div className="side-card">
                  <div className="side-card-head">Historique</div>
                  <ActivityFeed items={data.activity} dense />
                </div>
                {editable && inv.status === 'sent' && (
                  <p className="tiny subtle" style={{ padding: '0 4px' }}>
                    Une facture émise ne peut pas être supprimée : la numérotation doit rester continue. Annulez-la si nécessaire.
                  </p>
                )}
              </aside>
            </div>
          )}
        </div>
      </div>
      {dunning && inv && data && (
        <DunningDialog
          invoice={inv}
          clientEmail={inv.client_snapshot?.email ?? data.client.email}
          daysLate={Math.max(1, -daysUntil(inv.due_date!))}
          previous={data.reminders.length}
          onClose={() => setDunning(false)}
        />
      )}
      {paying && inv && <PaymentDialog open onClose={() => setPaying(false)} invoice={inv} />}
      {attach && inv && <UploadDialog open onClose={() => setAttach(false)} defaults={{ kind: 'invoice', client_id: inv.client_id, project_id: inv.project_id, invoice_id: inv.id }} />}
    </>
  );
}
