// An invoice or a quote as a printable A4 document. Used by the editor preview, the detail pages and print view.
import { PAYMENT_METHOD_LABEL, type PaymentMethod } from '../../../shared/constants.ts';
import { computeTotals, lineHT } from '../../../shared/invoice.ts';
import type { InvoicingSettings, StudioSettings } from '../../../shared/schemas.ts';
import type { ClientSnapshot } from '../../../shared/types.ts';
import { date, money } from '../lib/format.ts';

export interface InvoiceDocData {
  number: string | null;
  status: string;
  subject: string | null;
  issue_date: string;
  due_date: string | null;
  payment_method: PaymentMethod | null;
  notes: string | null;
  items: { description: string; quantity: number; unit_price: number; vat_rate: number }[];
  paid_total: number;
}

const qty = (n: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 }).format(n);
const pct = (n: number) => `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(n)} %`;

export function InvoiceDocument({
  data,
  client,
  studio,
  invoicing,
  previewNumber,
  kind = 'invoice',
}: {
  data: InvoiceDocData;
  client: ClientSnapshot | null;
  studio: StudioSettings;
  invoicing: InvoicingSettings;
  previewNumber?: string;
  kind?: 'invoice' | 'quote';
}) {
  const quote = kind === 'quote';
  const totals = computeTotals(data.items);
  const remaining = totals.total - data.paid_total;
  const isDraft = data.status === 'draft';
  const studioAddress = [studio.address, [studio.postal_code, studio.city].filter(Boolean).join(' '), studio.country !== 'France' ? studio.country : null].filter(Boolean);

  return (
    <article className="invoice-doc" aria-label={quote ? 'Aperçu du devis' : 'Aperçu de la facture'}>
      {isDraft && <div className="invoice-watermark">Brouillon</div>}
      {data.status === 'cancelled' && <div className="invoice-watermark bad">Annulée</div>}
      {quote && data.status === 'declined' && <div className="invoice-watermark bad">Refusé</div>}
      <header className="inv-head">
        <div>
          <div className="inv-brand">
            {studio.name}
            <span>.</span>
          </div>
          <div className="inv-studio">
            {studio.legal_name && <div>{studio.legal_name}</div>}
            {studioAddress.map((l) => (
              <div key={l}>{l}</div>
            ))}
            {studio.email && <div>{studio.email}</div>}
            {studio.phone && <div>{studio.phone}</div>}
          </div>
        </div>
        <div className="inv-title-block">
          <div className="inv-title">{quote ? 'Devis' : 'Facture'}</div>
          <div className="inv-number">{data.number ?? previewNumber ?? (quote ? 'Numéro attribué à la finalisation' : 'Numéro attribué à l’émission')}</div>
          <dl className="inv-dates">
            <dt>{quote ? 'Date' : "Date d'émission"}</dt>
            <dd>{date(data.issue_date, 'd MMMM yyyy')}</dd>
            <dt>{quote ? 'Valable jusqu’au' : 'Échéance'}</dt>
            <dd>{data.due_date ? date(data.due_date, 'd MMMM yyyy') : '—'}</dd>
          </dl>
        </div>
      </header>

      <section className="inv-parties">
        <div>
          <div className="inv-label">{quote ? 'Client' : 'Facturé à'}</div>
          {client ? (
            <div className="inv-client">
              <div className="strong">{client.name}</div>
              {client.contact && <div>{client.contact}</div>}
              {client.address && <div className="pre">{client.address}</div>}
              {(client.postal_code || client.city) && <div>{[client.postal_code, client.city].filter(Boolean).join(' ')}</div>}
              {client.country && client.country !== 'France' && <div>{client.country}</div>}
              {client.email && <div>{client.email}</div>}
              {client.siret && <div>SIRET {client.siret}</div>}
            </div>
          ) : (
            <div className="inv-client faint">Choisissez un client</div>
          )}
        </div>
        {data.subject && (
          <div>
            <div className="inv-label">Objet</div>
            <div className="inv-subject pre">{data.subject}</div>
          </div>
        )}
      </section>

      <table className="inv-table">
        <thead>
          <tr>
            <th>Désignation</th>
            <th className="r">Qté</th>
            <th className="r">Prix unit. HT</th>
            <th className="r">TVA</th>
            <th className="r">Total HT</th>
          </tr>
        </thead>
        <tbody>
          {data.items.length === 0 && (
            <tr>
              <td colSpan={5} className="faint">
                Aucune ligne
              </td>
            </tr>
          )}
          {data.items.map((it, i) => (
            <tr key={i}>
              <td className="pre">{it.description || <span className="faint">Désignation</span>}</td>
              <td className="r">{qty(it.quantity)}</td>
              <td className="r">{money(it.unit_price)}</td>
              <td className="r">{pct(it.vat_rate)}</td>
              <td className="r">{money(lineHT(it))}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="inv-totals">
        <dl>
          <dt>Total HT</dt>
          <dd>{money(totals.subtotal)}</dd>
          {totals.vat_lines
            .filter((l) => l.rate > 0)
            .map((l) => (
              <div key={l.rate} style={{ display: 'contents' }}>
                <dt>TVA {pct(l.rate)}</dt>
                <dd>{money(l.amount)}</dd>
              </div>
            ))}
          {totals.vat_total === 0 && (
            <>
              <dt>TVA</dt>
              <dd>{money(0)}</dd>
            </>
          )}
          <dt className="grand">Total TTC</dt>
          <dd className="grand">{money(totals.total)}</dd>
          {!quote && data.paid_total > 0 && (
            <>
              <dt>Déjà réglé</dt>
              <dd>− {money(data.paid_total)}</dd>
              <dt className="strong">Reste à payer</dt>
              <dd className="strong">{money(Math.max(0, remaining))}</dd>
            </>
          )}
        </dl>
      </section>

      <footer className="inv-foot">
        {totals.vat_total === 0 && invoicing.vat_exempt_mention && <p className="strong">{invoicing.vat_exempt_mention}</p>}
        {data.notes && <p className="pre">{data.notes}</p>}
        {quote ? (
          <div className="inv-pay">
            <div>
              <div className="inv-label">Bon pour accord</div>
              <div className="faint">Date, signature et mention « Bon pour accord »</div>
              <div className="inv-sign" />
            </div>
          </div>
        ) : (
        <div className="inv-pay">
          <div>
            <div className="inv-label">Règlement</div>
            <div>
              {data.payment_method ? PAYMENT_METHOD_LABEL[data.payment_method] : 'Virement bancaire'}
              {data.due_date ? ` avant le ${date(data.due_date, 'd MMMM yyyy')}` : ''}
            </div>
          </div>
          {(studio.iban || studio.bic) && (
            <div>
              <div className="inv-label">Coordonnées bancaires</div>
              {studio.iban && <div className="mono">IBAN {studio.iban}</div>}
              {studio.bic && <div className="mono">BIC {studio.bic}</div>}
            </div>
          )}
        </div>
        )}
        {!quote && invoicing.late_penalty && <p className="inv-legal">{invoicing.late_penalty}</p>}
        <div className="inv-legal-line">
          {[studio.legal_name ?? studio.name, studio.siret ? `SIRET ${studio.siret}` : null, studio.vat_number ? `TVA ${studio.vat_number}` : null, studio.website]
            .filter(Boolean)
            .join(' · ')}
        </div>
        {invoicing.footer && <p className="inv-thanks">{invoicing.footer}</p>}
      </footer>
    </article>
  );
}

export function snapshotFromClient(c: {
  company: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  country: string | null;
  siret: string | null;
}): ClientSnapshot {
  const contact = [c.first_name, c.last_name].filter(Boolean).join(' ') || null;
  return {
    name: c.company || contact || 'Client',
    company: c.company,
    contact: c.company ? contact : null,
    email: c.email,
    address: c.address,
    postal_code: c.postal_code,
    city: c.city,
    country: c.country,
    siret: c.siret,
  };
}
