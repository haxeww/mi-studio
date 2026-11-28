import { CheckCircle2, Copy, Download, FileDown, FileSignature, FileText, MoreHorizontal, Pencil, RotateCcw, Send, Share2, Trash2, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import type { Quote } from '../../../shared/types.ts';
import { ActivityFeed, Amount, Crumbs, PageHeader, QuoteStatusPill, UserName } from '../components/common.tsx';
import { FitToWidth } from '../components/FitToWidth.tsx';
import { InvoiceDocument, snapshotFromClient } from '../components/InvoiceDocument.tsx';
import { usePresenceLabel } from '../components/layout/AppShell.tsx';
import { Button } from '../components/ui/button.tsx';
import { DetailSkeleton, EmptyState } from '../components/ui/display.tsx';
import { Menu, useConfirm } from '../components/ui/overlay.tsx';
import { http } from '../lib/api.ts';
import { clientName, date, money, relative } from '../lib/format.ts';
import { canShareFiles, saveFile } from '../lib/pwa.ts';
import { useAction, useQuote, useSettings } from '../lib/queries.ts';

export default function QuoteView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { data, isLoading, error } = useQuote(id);
  const { data: settings } = useSettings();
  const [pdfBusy, setPdfBusy] = useState(false);
  const shareable = useMemo(() => canShareFiles(), []);
  usePresenceLabel(data ? `Devis · ${data.quote.number ?? 'brouillon'}` : null);

  const pdf = async (mode: 'download' | 'share') => {
    if (!data) return;
    const q = data.quote;
    const client = q.client_snapshot?.name ?? clientName(data.client);
    const safe = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    const name = q.number ? `Devis-${safe(q.number)}-${safe(client).slice(0, 40)}.pdf` : `Brouillon-devis-${safe(client).slice(0, 40)}.pdf`;
    setPdfBusy(true);
    try {
      const res = await saveFile(`/api/quotes/${q.id}/pdf`, name, { share: mode === 'share', title: `Devis ${q.number ?? ''} · ${client}`.trim() });
      if (res === 'downloaded' && mode === 'download') toast.success('PDF téléchargé');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPdfBusy(false);
    }
  };

  const send = useAction(() => http.post<Quote>(`/quotes/${id}/send`), { success: (q) => `Devis ${q.number} finalisé` });
  const setStatus = useAction((status: 'sent' | 'accepted' | 'declined') => http.post<Quote>(`/quotes/${id}/status`, { status }), {
    success: (q) => (q.status === 'accepted' ? 'Devis accepté' : q.status === 'declined' ? 'Devis refusé' : 'Devis remis en attente'),
  });
  const convert = useAction(() => http.post<{ quote: Quote; invoice_id: string }>(`/quotes/${id}/convert`), {
    success: 'Facture brouillon créée depuis le devis',
    onSuccess: (r) => navigate(`/invoices/${r.invoice_id}/edit`),
  });
  const duplicate = useAction(() => http.post<Quote>(`/quotes/${id}/duplicate`), {
    success: 'Devis dupliqué en brouillon',
    onSuccess: (q) => navigate(`/quotes/${q.id}/edit`),
  });
  const remove = useAction(() => http.del(`/quotes/${id}`), { success: 'Brouillon supprimé', onSuccess: () => navigate('/quotes') });

  if (error) {
    return (
      <>
        <PageHeader title={<Crumbs items={[{ label: 'Devis', to: '/quotes' }, { label: 'Introuvable' }]} />} />
        <EmptyState icon={FileSignature} title="Devis introuvable" actions={<Link to="/quotes" className="btn btn-secondary">Retour aux devis</Link>} />
      </>
    );
  }

  const q = data?.quote;
  const open = q && (q.status === 'draft' || q.status === 'sent');

  return (
    <>
      <PageHeader
        title={<Crumbs items={[{ label: 'Devis', to: '/quotes' }, { label: q ? <span className="mono">{q.number ?? 'Brouillon'}</span> : '…' }]} />}
        actions={
          q && (
            <>
              <span className="hide-sm">
                <QuoteStatusPill status={q.display_status} />
              </span>
              {open && (
                <Link to={`/quotes/${q.id}/edit`} className="btn btn-secondary btn-sm">
                  <Pencil aria-hidden /> <span className="btn-label">Modifier</span>
                </Link>
              )}
              {q.status === 'draft' && (
                <Button size="sm" variant="primary" icon={Send} loading={send.isPending} onClick={() => send.mutate(undefined)} title="Numérote le devis et le marque comme envoyé">
                  Finaliser
                </Button>
              )}
              {q.status !== 'draft' && q.status !== 'declined' && !q.invoice_id && (
                <Button size="sm" variant="primary" icon={FileText} loading={convert.isPending} onClick={() => convert.mutate(undefined)}>
                  Facturer
                </Button>
              )}
              <Menu
                align="end"
                width={250}
                trigger={(p) => (
                  <button type="button" className="btn btn-secondary btn-sm" title="PDF, partage" {...p}>
                    {pdfBusy ? <span className="spinner" aria-hidden /> : <FileDown aria-hidden />} <span className="btn-label">PDF</span>
                  </button>
                )}
                items={[
                  { label: 'Télécharger le PDF', icon: Download, onSelect: () => pdf('download') },
                  shareable && { label: 'Envoyer… (Mail, WhatsApp, Fichiers)', icon: Share2, onSelect: () => pdf('share') },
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
                  q.status === 'sent' && { label: 'Marquer comme accepté', icon: CheckCircle2, onSelect: () => setStatus.mutate('accepted') },
                  q.status === 'sent' && { label: 'Marquer comme refusé', icon: XCircle, onSelect: () => setStatus.mutate('declined') },
                  (q.status === 'declined' || (q.status === 'accepted' && !q.invoice_id)) && { label: 'Remettre en attente', icon: RotateCcw, onSelect: () => setStatus.mutate('sent') },
                  q.status !== 'draft' && 'sep',
                  { label: 'Dupliquer', icon: Copy, onSelect: () => duplicate.mutate(undefined) },
                  q.status === 'draft' && 'sep',
                  q.status === 'draft' && {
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
          {isLoading || !data || !q || !settings ? (
            <DetailSkeleton />
          ) : (
            <div className="split wide-side inv-split">
              <div className="paper-wrap">
                <FitToWidth>
                  <InvoiceDocument
                    kind="quote"
                    data={{ ...q, due_date: q.valid_until, payment_method: null, paid_total: 0, items: q.items ?? [] }}
                    client={q.client_snapshot ?? snapshotFromClient(data.client)}
                    studio={settings.studio}
                    invoicing={settings.invoicing}
                  />
                </FitToWidth>
              </div>
              <aside className="col gap-3">
                <div className="side-card">
                  <div className="side-card-head">
                    Devis
                    <QuoteStatusPill status={q.display_status} />
                  </div>
                  <div className="pay-summary">
                    <div className="pay-total">
                      <Amount cents={q.subtotal} />
                      <span className="subtle small">HT · {money(q.total)} TTC</span>
                    </div>
                    {q.status === 'draft' && <p className="small muted">Brouillon : le numéro est attribué quand vous finalisez le devis.</p>}
                    {q.display_status === 'expired' && <p className="small muted">La date de validité est passée. Vous pouvez encore le marquer comme accepté, ou le dupliquer avec une nouvelle date.</p>}
                    {q.status === 'sent' && (
                      <div className="row gap-2">
                        <Button variant="secondary" icon={CheckCircle2} onClick={() => setStatus.mutate('accepted')} className="grow">
                          Accepté
                        </Button>
                        <Button variant="ghost" icon={XCircle} onClick={() => setStatus.mutate('declined')} className="grow">
                          Refusé
                        </Button>
                      </div>
                    )}
                    {q.invoice_id && (
                      <Link to={`/invoices/${q.invoice_id}`} className="btn btn-secondary btn-block">
                        <FileText aria-hidden /> Voir la facture {q.invoice_number ?? ''}
                      </Link>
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
                    <dt>Date</dt>
                    <dd>{date(q.issue_date)}</dd>
                    <dt>Validité</dt>
                    <dd>{q.valid_until ? date(q.valid_until) : '—'}</dd>
                    {q.sent_at && (
                      <>
                        <dt>Envoyé</dt>
                        <dd>{relative(q.sent_at)}</dd>
                      </>
                    )}
                    {q.decided_at && (
                      <>
                        <dt>{q.status === 'declined' ? 'Refusé' : 'Accepté'}</dt>
                        <dd>{relative(q.decided_at)}</dd>
                      </>
                    )}
                    <dt>Créé</dt>
                    <dd>
                      {relative(q.created_at)} par <UserName userId={q.created_by} />
                    </dd>
                  </dl>
                </div>
                <div className="side-card">
                  <div className="side-card-head">Historique</div>
                  <ActivityFeed items={data.activity} dense />
                </div>
              </aside>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
