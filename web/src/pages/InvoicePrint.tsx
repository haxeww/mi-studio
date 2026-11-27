import { ArrowLeft, Printer } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { InvoiceDocument, snapshotFromClient } from '../components/InvoiceDocument.tsx';
import { useInvoice, useSettings } from '../lib/queries.ts';

/** Bare page for printing / "Save as PDF" from the browser. */
export default function InvoicePrint() {
  const { id } = useParams();
  const { data } = useInvoice(id);
  const { data: settings } = useSettings();
  const ready = !!data && !!settings;

  useEffect(() => {
    if (!ready) return;
    const inv = data!.invoice;
    document.title = `${inv.number ?? 'Brouillon'} — ${settings!.studio.name}`;
    const t = setTimeout(() => window.print(), 450);
    return () => clearTimeout(t);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready) return <div className="splash"><span className="spinner" /></div>;
  const inv = data.invoice;
  return (
    <div className="print-page">
      <div className="print-bar">
        <Link to={`/invoices/${inv.id}`} className="btn btn-ghost btn-sm">
          <ArrowLeft aria-hidden /> Retour
        </Link>
        <span className="subtle small">Choisissez « Enregistrer au format PDF » comme imprimante pour obtenir le fichier.</span>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
          <Printer aria-hidden /> Imprimer
        </button>
      </div>
      <InvoiceDocument
        data={{ ...inv, items: inv.items ?? [] }}
        client={inv.client_snapshot ?? snapshotFromClient(data.client)}
        studio={settings.studio}
        invoicing={settings.invoicing}
      />
    </div>
  );
}
