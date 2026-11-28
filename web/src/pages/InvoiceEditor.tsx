import { GripVertical, Plus, Save, Send, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS, type PaymentMethod } from '../../../shared/constants.ts';
import { addDaysISO, computeTotals, lineHT, todayISO } from '../../../shared/invoice.ts';
import { invoiceSchema, quoteSchema } from '../../../shared/schemas.ts';
import type { Invoice, Quote } from '../../../shared/types.ts';
import { ClientPicker, Crumbs, PageHeader, ProjectPicker } from '../components/common.tsx';
import { useCreate } from '../components/create.tsx';
import { FitToWidth } from '../components/FitToWidth.tsx';
import { InvoiceDocument, snapshotFromClient } from '../components/InvoiceDocument.tsx';
import { Button } from '../components/ui/button.tsx';
import { Callout, DetailSkeleton } from '../components/ui/display.tsx';
import { Field, Input, MoneyInput, Select, Textarea } from '../components/ui/form.tsx';
import { Menu } from '../components/ui/overlay.tsx';
import { http } from '../lib/api.ts';
import { money } from '../lib/format.ts';
import { useAction, useCategories, useClients, useInvoice, useNextInvoiceNumber, useProjects, useQuote, useSettings } from '../lib/queries.ts';
import { useForm } from '../lib/use-form.ts';

interface Line {
  key: string;
  description: string;
  quantity: string;
  unit_price: number | null;
  vat_rate: number;
}
type Values = {
  client_id: string | null;
  project_id: string | null;
  subject: string;
  issue_date: string;
  due_date: string;
  payment_method: PaymentMethod | '';
  notes: string;
  items: Line[];
};

const VAT_RATES = [0, 5.5, 10, 20];
const k = () => Math.random().toString(36).slice(2, 9);
const qtyOf = (s: string) => {
  const n = Number(String(s).replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

export type DocKind = 'invoice' | 'quote';

/** Editor for invoices and quotes: same lines and totals, different dates and actions. */
export default function InvoiceEditor({ kind = 'invoice' }: { kind?: DocKind }) {
  const { id } = useParams();
  const editing = !!id;
  const quote = kind === 'quote';
  const inv = useInvoice(quote ? undefined : id);
  const q = useQuote(quote ? id : undefined);
  const detail = quote ? q.data?.quote : inv.data?.invoice;
  const isLoading = quote ? q.isLoading : inv.isLoading;
  const { data: settings } = useSettings();
  if ((editing && (isLoading || !detail)) || !settings) {
    return (
      <>
        <PageHeader title={<Crumbs items={[quote ? { label: 'Devis', to: '/quotes' } : { label: 'Factures', to: '/invoices' }, { label: '…' }]} />} />
        <div className="panel-scroll">
          <div className="page">
            <DetailSkeleton />
          </div>
        </div>
      </>
    );
  }
  const doc = detail ? (quote ? { ...(detail as Quote), due_date: (detail as Quote).valid_until, payment_method: null, paid_total: 0 } : (detail as Invoice)) : null;
  return <Editor key={id ?? 'new'} kind={kind} invoice={doc as Invoice | null} settings={settings} />;
}

function Editor({ kind, invoice, settings }: { kind: DocKind; invoice: Invoice | null; settings: NonNullable<ReturnType<typeof useSettings>['data']> }) {
  const quote = kind === 'quote';
  const base = quote ? '/quotes' : '/invoices';
  const navigate = useNavigate();
  const create = useCreate();
  const [params] = useSearchParams();
  const { data: clients } = useClients();
  const { data: projects } = useProjects();
  const { data: categories } = useCategories('project');
  const defaultVat = settings.invoicing.default_vat_rate;
  const terms = quote ? (settings.invoicing.quote_validity_days ?? 30) : settings.invoicing.payment_terms_days;
  const today = todayISO();
  const year = Number((invoice?.issue_date ?? today).slice(0, 4));
  const { data: next } = useNextInvoiceNumber(year);
  const [formError, setFormError] = useState<string | null>(null);

  const f = useForm<Values>(
    invoice
      ? {
          client_id: invoice.client_id,
          project_id: invoice.project_id,
          subject: invoice.subject ?? '',
          issue_date: invoice.issue_date,
          due_date: invoice.due_date ?? '',
          payment_method: invoice.payment_method ?? '',
          notes: invoice.notes ?? '',
          items: (invoice.items ?? []).map((it) => ({ key: k(), description: it.description, quantity: String(it.quantity).replace('.', ','), unit_price: it.unit_price, vat_rate: it.vat_rate })),
        }
      : {
          client_id: params.get('client'),
          project_id: params.get('project'),
          subject: '',
          issue_date: today,
          due_date: addDaysISO(today, terms),
          payment_method: quote ? '' : 'transfer',
          notes: '',
          items: [],
        },
  );
  const v = f.values;

  // Prefill from the project (name + agreed price) the first time it is chosen on a new invoice.
  const prefilled = useRef(false);
  useEffect(() => {
    if (invoice || prefilled.current || !v.project_id || !projects) return;
    const p = projects.find((x) => x.id === v.project_id);
    if (!p) return;
    prefilled.current = true;
    f.patch({
      client_id: p.client_id,
      subject: v.subject || p.name,
      items: v.items.length ? v.items : [{ key: k(), description: [p.category_name, p.name].filter((x, i, a) => x && a.indexOf(x) === i).join(' — '), quantity: '1', unit_price: p.price ?? 0, vat_rate: defaultVat }],
    });
  }, [v.project_id, projects]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!invoice && v.items.length === 0 && !v.project_id) f.set('items', [{ key: k(), description: '', quantity: '1', unit_price: null, vat_rate: defaultVat }]);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const client = clients?.find((c) => c.id === v.client_id) ?? null;
  const docItems = v.items.map((it) => ({ description: it.description, quantity: qtyOf(it.quantity), unit_price: it.unit_price ?? 0, vat_rate: it.vat_rate }));
  const totals = useMemo(() => computeTotals(docItems), [JSON.stringify(docItems)]); // eslint-disable-line react-hooks/exhaustive-deps

  const setLine = (key: string, patch: Partial<Line>) => f.set('items', v.items.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addLine = (l?: Partial<Line>) => f.set('items', [...v.items, { key: k(), description: '', quantity: '1', unit_price: null, vat_rate: defaultVat, ...l }]);
  const removeLine = (key: string) => f.set('items', v.items.filter((l) => l.key !== key));
  const [dragKey, setDragKey] = useState<string | null>(null);
  const moveLine = (from: string, to: string) => {
    if (from === to) return;
    const arr = [...v.items];
    const a = arr.findIndex((x) => x.key === from);
    const b = arr.findIndex((x) => x.key === to);
    const [m] = arr.splice(a, 1);
    arr.splice(b, 0, m);
    f.set('items', arr);
  };

  const save = useAction(
    async ({ data, issue }: { data: unknown; issue: boolean }) => {
      if (quote) {
        const saved = invoice ? await http.patch<Quote>(`/quotes/${invoice.id}`, data) : await http.post<Quote>('/quotes', data);
        return issue && saved.status === 'draft' ? http.post<Quote>(`/quotes/${saved.id}/send`) : saved;
      }
      if (invoice) {
        const saved = await http.patch<Invoice>(`/invoices/${invoice.id}`, data);
        if (issue && saved.status === 'draft') return http.post<Invoice>(`/invoices/${invoice.id}/issue`);
        return saved;
      }
      return http.post<Invoice>('/invoices', { ...(data as object), issue });
    },
    {
      success: (doc, vars) =>
        vars.issue ? (quote ? `Devis ${doc.number} finalisé` : `Facture ${doc.number} émise`) : invoice ? (quote ? 'Devis enregistré' : 'Facture enregistrée') : 'Brouillon enregistré',
      onSuccess: (doc) => navigate(`${base}/${doc.id}`),
      onError: (e) => {
        f.applyServerErrors(e);
        setFormError(e.message);
      },
      silentFieldErrors: true,
    },
  );

  const submit = (issue: boolean) => {
    const payload = {
      ...v,
      payment_method: v.payment_method || null,
      items: v.items.map(({ description, quantity, unit_price, vat_rate }) => ({ description, quantity: qtyOf(quantity), unit_price: unit_price ?? 0, vat_rate })),
    };
    const { due_date, payment_method, ...rest } = payload;
    const data = quote ? f.validate(quoteSchema, { ...rest, valid_until: due_date || null }) : f.validate(invoiceSchema, { ...rest, due_date, payment_method });
    if (!data) {
      setFormError('Vérifiez les champs signalés');
      return;
    }
    setFormError(null);
    save.mutate({ data, issue });
  };

  const isDraft = !invoice || invoice.status === 'draft';
  const itemErr = (i: number, field: string) => f.errors[`items.${i}.${field}`];

  return (
    <>
      <PageHeader
        title={
          <Crumbs
            items={[
              quote ? { label: 'Devis', to: '/quotes' } : { label: 'Factures', to: '/invoices' },
              { label: invoice ? (invoice.number ?? 'Brouillon') : quote ? 'Nouveau devis' : 'Nouvelle facture' },
            ]}
          />
        }
        actions={
          <>
            <Link to={invoice ? `${base}/${invoice.id}` : base} className="btn btn-ghost btn-sm hide-sm">
              Annuler
            </Link>
            {isDraft ? (
              <>
                <Button
                  size="sm"
                  icon={Save}
                  title="Enregistrer le brouillon"
                  aria-label="Enregistrer le brouillon"
                  loading={save.isPending && !save.variables?.issue}
                  onClick={() => submit(false)}
                >
                  Enregistrer le brouillon
                </Button>
                <Button size="sm" variant="primary" icon={Send} loading={save.isPending && !!save.variables?.issue} onClick={() => submit(true)} title={quote ? 'Attribue un numéro au devis, prêt à envoyer' : undefined}>
                  {quote ? 'Finaliser' : 'Émettre'}
                </Button>
              </>
            ) : (
              <Button size="sm" variant="primary" loading={save.isPending} onClick={() => submit(false)}>
                Enregistrer
              </Button>
            )}
          </>
        }
      />
      <div className="panel-scroll">
        <div className="invoice-editor">
          <div className="ie-form">
            {invoice && invoice.status === 'sent' && !quote && (
              <Callout tone="warn">
                Cette facture a déjà été émise ({invoice.number}). Modifiez-la uniquement pour corriger une erreur avant envoi au client.
              </Callout>
            )}
            {formError && <Callout tone="bad">{Object.values(f.errors)[0] ?? formError}</Callout>}

            <section className="form-section">
              <div className="form-grid">
                <Field label="Client" error={f.errors.client_id} htmlFor="inv-client">
                  <ClientPicker
                    id="inv-client"
                    value={v.client_id}
                    invalid={!!f.errors.client_id}
                    onChange={(cid) => {
                      const p = projects?.find((x) => x.id === v.project_id);
                      f.patch({ client_id: cid, project_id: p && p.client_id === cid ? v.project_id : null });
                    }}
                    onCreate={(q) => create.newClient({ company: q || null }, { navigate: false })}
                  />
                </Field>
                <Field label="Projet" optional htmlFor="inv-project" error={f.errors.project_id}>
                  <ProjectPicker id="inv-project" value={v.project_id} clientId={v.client_id} onChange={(pid) => f.set('project_id', pid)} />
                </Field>
                <Field label="Objet" optional className="span-2" htmlFor="inv-subject">
                  <Textarea id="inv-subject" value={v.subject} onChange={(x) => f.set('subject', x)} rows={1} autoGrow placeholder="Création de l'identité visuelle" />
                </Field>
              </div>
              <div className="form-grid cols-3">
                <Field label={quote ? 'Date du devis' : "Date d'émission"} error={f.errors.issue_date} htmlFor="inv-date">
                  <Input
                    id="inv-date"
                    type="date"
                    value={v.issue_date}
                    onChange={(x) => f.patch({ issue_date: x, due_date: x && (!v.due_date || v.due_date === addDaysISO(v.issue_date, terms)) ? addDaysISO(x, terms) : v.due_date })}
                  />
                </Field>
                <Field label={quote ? 'Valable jusqu’au' : 'Échéance'} error={f.errors.due_date ?? f.errors.valid_until} htmlFor="inv-due" hint={`${terms} jours par défaut`}>
                  <Input id="inv-due" type="date" value={v.due_date} onChange={(x) => f.set('due_date', x)} />
                </Field>
                {!quote && (
                  <Field label="Moyen de paiement" htmlFor="inv-method">
                    <Select
                      id="inv-method"
                      value={v.payment_method}
                      onChange={(m) => f.set('payment_method', m)}
                      placeholder="Non précisé"
                      options={PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABEL[m] }))}
                    />
                  </Field>
                )}
              </div>
            </section>

            <section className="form-section">
              <div className="row between">
                <div className="form-section-title">Prestations</div>
                <Menu
                  align="end"
                  width={300}
                  trigger={(p) => (
                    <Button {...p} size="sm" variant="ghost" icon={Sparkles}>
                      Depuis le catalogue
                    </Button>
                  )}
                  items={categories
                    .filter((c) => c.default_price !== null)
                    .map((c) => ({
                      label: c.name,
                      hint: money(c.default_price!, { round: true }),
                      onSelect: () => {
                        const empty = v.items.find((l) => !l.description && !l.unit_price);
                        if (empty) setLine(empty.key, { description: c.name, unit_price: c.default_price });
                        else addLine({ description: c.name, unit_price: c.default_price });
                      },
                    }))}
                />
              </div>
              <div className="lines">
                <div className="line line-head" aria-hidden>
                  <span />
                  <span>Désignation</span>
                  <span className="r">Qté</span>
                  <span className="r">Prix unit. HT</span>
                  <span className="r">TVA</span>
                  <span className="r">Total HT</span>
                  <span />
                </div>
                {v.items.map((l, i) => (
                  <div
                    key={l.key}
                    className={`line ${dragKey === l.key ? 'is-dragging' : ''}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragKey) moveLine(dragKey, l.key);
                    }}
                  >
                    <span
                      className="line-grip"
                      draggable
                      onDragStart={(e) => {
                        setDragKey(l.key);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragEnd={() => setDragKey(null)}
                      aria-label="Réordonner"
                      title="Glisser pour réordonner"
                    >
                      <GripVertical aria-hidden />
                    </span>
                    <div className="line-desc">
                      <Textarea
                        value={l.description}
                        onChange={(x) => setLine(l.key, { description: x })}
                        rows={1}
                        autoGrow
                        className="line-input"
                        placeholder="Désignation de la prestation"
                        invalid={!!itemErr(i, 'description')}
                        aria-label={`Désignation ligne ${i + 1}`}
                      />
                    </div>
                    <input
                      className="input line-input num r"
                      inputMode="decimal"
                      value={l.quantity}
                      onChange={(e) => setLine(l.key, { quantity: e.target.value.replace(/[^\d,.]/g, '') })}
                      aria-label={`Quantité ligne ${i + 1}`}
                    />
                    <MoneyInput value={l.unit_price} onChange={(c) => setLine(l.key, { unit_price: c })} allowNegative invalid={!!itemErr(i, 'unit_price')} aria-label={`Prix ligne ${i + 1}`} />
                    <select className="select line-input" value={l.vat_rate} onChange={(e) => setLine(l.key, { vat_rate: Number(e.target.value) })} aria-label={`TVA ligne ${i + 1}`}>
                      {[...new Set([...VAT_RATES, l.vat_rate])].map((r) => (
                        <option key={r} value={r}>
                          {String(r).replace('.', ',')} %
                        </option>
                      ))}
                    </select>
                    <span className="line-total num">{money(lineHT({ quantity: qtyOf(l.quantity), unit_price: l.unit_price ?? 0, vat_rate: l.vat_rate }))}</span>
                    <button type="button" className="icon-btn sm" aria-label={`Supprimer la ligne ${i + 1}`} onClick={() => removeLine(l.key)} disabled={v.items.length === 1}>
                      <Trash2 aria-hidden />
                    </button>
                  </div>
                ))}
                {f.errors.items && <div className="field-error">{f.errors.items}</div>}
                <button type="button" className="line-add" onClick={() => addLine()}>
                  <Plus aria-hidden /> Ajouter une ligne
                </button>
              </div>
              <div className="ie-totals">
                <div>
                  <span>Total HT</span>
                  <span className="num">{money(totals.subtotal)}</span>
                </div>
                {totals.vat_lines
                  .filter((x) => x.rate > 0)
                  .map((x) => (
                    <div key={x.rate}>
                      <span>TVA {String(x.rate).replace('.', ',')} %</span>
                      <span className="num">{money(x.amount)}</span>
                    </div>
                  ))}
                <div className="grand">
                  <span>Total TTC</span>
                  <span className="num">{money(totals.total)}</span>
                </div>
              </div>
            </section>

            <section className="form-section">
              <Field label="Mentions / conditions particulières" optional htmlFor="inv-notes" hint={quote ? 'Affiché sur le devis, sous les totaux.' : 'Affiché sur la facture, sous les totaux.'}>
                <Textarea
                  id="inv-notes"
                  value={v.notes}
                  onChange={(x) => f.set('notes', x)}
                  rows={3}
                  placeholder={quote ? 'Délais de réalisation, acompte de 30 % à la commande, cession des droits…' : 'Acompte de 30 % versé le…, conditions de cession des droits…'}
                />
              </Field>
            </section>
          </div>

          <div className="ie-preview">
            <div className="ie-preview-label">
              Aperçu{isDraft ? (quote ? ' · le numéro sera attribué à la finalisation' : next ? ` · le numéro ${next.number} sera attribué à l'émission` : '') : ''}
            </div>
            <FitToWidth className="paper-scale" max={0.85}>
              <InvoiceDocument
                data={{
                  number: invoice?.number ?? null,
                  status: invoice?.status ?? 'draft',
                  subject: v.subject || null,
                  issue_date: v.issue_date || today,
                  due_date: v.due_date || null,
                  payment_method: v.payment_method || null,
                  notes: v.notes || null,
                  items: docItems,
                  paid_total: invoice?.paid_total ?? 0,
                }}
                client={client ? snapshotFromClient(client) : null}
                studio={settings.studio}
                invoicing={settings.invoicing}
                previewNumber={quote ? undefined : next?.number}
                kind={kind}
              />
            </FitToWidth>
          </div>
        </div>
      </div>
    </>
  );
}
