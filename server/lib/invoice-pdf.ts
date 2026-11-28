// The invoice as a real PDF file, generated on the server: same content and order as the
// on-screen document (InvoiceDocument.tsx), so it can be downloaded or shared from a phone.
import { PAYMENT_METHOD_LABEL } from '../../shared/constants.ts';
import { computeTotals, lineHT } from '../../shared/invoice.ts';
import type { InvoicingSettings, StudioSettings } from '../../shared/schemas.ts';
import type { ClientSnapshot, Invoice } from '../../shared/types.ts';
import { A4, buildPdf, hex, Page, textWidth, wrap, type FontName, type RGB } from './pdf.ts';

const INK = hex('#1c1640');
const MUTE = hex('#6b6785');
const LINE = hex('#e7e4ef');
const SOFT = hex('#f6f5fa');
const ACCENT = hex('#6a4cff');
const FAINT = hex('#b3b0c3');

const M = 50; // page margin
const W = A4.w - M * 2;
const BOTTOM = A4.h - 46; // last usable y before the page footer

const money = (cents: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(cents / 100);
const qty = (v: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 }).format(v);
const pct = (v: number) => `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(v)} %`;
const longDate = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));

// Table columns (x positions, right edges for numbers)
const COL = {
  desc: M + 10,
  descW: W - 300,
  qty: M + W - 238,
  price: M + W - 158,
  vat: M + W - 92,
  total: M + W - 10,
};

export type PdfKind = 'invoice' | 'quote';

/** Quotes reuse the invoice layout: due_date carries the validity date, no payments. */
export function invoicePdf(inv: Invoice, client: ClientSnapshot, studio: StudioSettings, invoicing: InvoicingSettings, kind: PdfKind = 'invoice'): Buffer {
  const quote = kind === 'quote';
  const noun = quote ? 'Devis' : 'Facture';
  const items = inv.items ?? [];
  const totals = computeTotals(items);
  const pages: Page[] = [];
  let page = new Page();
  pages.push(page);
  let y = M;

  const txt = (s: string | null | undefined, x: number, top: number, size = 9.5, font: FontName = 'regular', color: RGB = INK, align: 'left' | 'right' | 'center' = 'left', spacing = 0) =>
    s ? page.text(s, x, top, { size, font, color, align, spacing }) : undefined;
  const label = (s: string, x: number, top: number, align: 'left' | 'right' = 'left') => txt(s.toUpperCase(), x, top, 7, 'bold', MUTE, align, 0.7);

  const stamp = (p: Page) => {
    if (inv.status === 'draft') p.watermark('BROUILLON', hex('#f0edff'));
    if (inv.status === 'cancelled') p.watermark(quote ? 'REFUSÉ' : 'ANNULÉE', hex('#fbe7e8'));
  };
  stamp(page);

  // Header: studio (left) · invoice number and dates (right)
  const brand = studio.name || 'MI Design';
  txt(brand, M, y, 20, 'bold', INK);
  txt('.', M + textWidth(brand, 'bold', 20), y, 20, 'bold', ACCENT);
  let ly = y + 30;
  const studioLines = [
    studio.legal_name,
    studio.address,
    [studio.postal_code, studio.city].filter(Boolean).join(' '),
    studio.country && studio.country !== 'France' ? studio.country : null,
    studio.email,
    studio.phone,
  ].filter((l): l is string => !!l);
  for (const l of studioLines) {
    txt(l, M, ly, 8.5, 'regular', MUTE);
    ly += 12;
  }

  const right = M + W;
  txt(noun.toUpperCase(), right, y + 2, 8.5, 'bold', ACCENT, 'right', 1.6);
  txt(inv.number ?? 'Numéro attribué à l’émission', right, y + 16, inv.number ? 15 : 10, 'bold', inv.number ? INK : MUTE, 'right');
  const dateRows: [string, string][] = [
    ["Date d'émission", longDate(inv.issue_date)],
    [quote ? "Valable jusqu'au" : 'Échéance', inv.due_date ? longDate(inv.due_date) : '—'],
  ];
  let dy = y + 40;
  for (const [k, v] of dateRows) {
    txt(v, right, dy, 8.5, 'bold', INK, 'right');
    txt(k, right - 96, dy, 8.5, 'regular', MUTE, 'right');
    dy += 13;
  }
  y = Math.max(ly, dy) + 12;
  page.line(M, y, right, y, LINE);
  y += 20;

  // Parties
  const half = W / 2 - 12;
  label('Facturé à', M, y);
  let cy = y + 13;
  txt(client.name, M, cy, 11, 'bold', INK);
  cy += 15;
  const clientLines = [
    client.contact,
    client.address,
    [client.postal_code, client.city].filter(Boolean).join(' '),
    client.country && client.country !== 'France' ? client.country : null,
    client.email,
    client.siret ? `SIRET ${client.siret}` : null,
  ].filter((l): l is string => !!l);
  for (const l of clientLines) {
    for (const w of wrap(l, 'regular', 9, half)) {
      txt(w, M, cy, 9, 'regular', INK);
      cy += 12.5;
    }
  }
  let sy = y;
  if (inv.subject) {
    const sx = M + W / 2 + 12;
    label('Objet', sx, y);
    sy = y + 13;
    for (const w of wrap(inv.subject, 'bold', 9.5, half)) {
      txt(w, sx, sy, 9.5, 'bold', INK);
      sy += 13;
    }
  }
  y = Math.max(cy, sy) + 18;

  // Lines
  const tableHead = () => {
    page.rect(M, y, W, 22, SOFT, 5);
    label('Désignation', COL.desc, y + 8);
    label('Qté', COL.qty, y + 8, 'right');
    label('Prix unit. HT', COL.price, y + 8, 'right');
    label('TVA', COL.vat, y + 8, 'right');
    label('Total HT', COL.total, y + 8, 'right');
    y += 30;
  };
  const newPage = () => {
    page = new Page();
    pages.push(page);
    stamp(page);
    y = M;
    txt(`${brand} · ${noun} ${inv.number ?? '(brouillon)'} · suite`, M, y, 8.5, 'regular', MUTE);
    y += 22;
  };
  tableHead();
  if (!items.length) {
    txt('Aucune ligne', COL.desc, y, 9.5, 'regular', FAINT);
    y += 22;
  }
  for (const it of items) {
    const lines = wrap(it.description || '—', 'regular', 9.5, COL.descW);
    const h = Math.max(1, lines.length) * 13 + 12;
    if (y + h > BOTTOM) {
      newPage();
      tableHead();
    }
    lines.forEach((l, i) => txt(l, COL.desc, y + i * 13, 9.5, 'regular', INK));
    txt(qty(it.quantity), COL.qty, y, 9.5, 'regular', INK, 'right');
    txt(money(it.unit_price), COL.price, y, 9.5, 'regular', INK, 'right');
    txt(pct(it.vat_rate), COL.vat, y, 9.5, 'regular', MUTE, 'right');
    txt(money(lineHT(it)), COL.total, y, 9.5, 'bold', INK, 'right');
    y += h;
    page.line(M, y - 6, right, y - 6, LINE, 0.6);
  }

  // Totals
  const rows: { k: string; v: string; strong?: boolean; grand?: boolean }[] = [{ k: 'Total HT', v: money(totals.subtotal) }];
  const vatLines = totals.vat_lines.filter((l) => l.rate > 0);
  if (vatLines.length) vatLines.forEach((l) => rows.push({ k: `TVA ${pct(l.rate)}`, v: money(l.amount) }));
  else rows.push({ k: 'TVA', v: money(0) });
  rows.push({ k: 'Total TTC', v: money(totals.total), grand: true });
  if (!quote && inv.paid_total > 0) {
    rows.push({ k: 'Déjà réglé', v: `− ${money(inv.paid_total)}` });
    rows.push({ k: 'Reste à payer', v: money(Math.max(0, totals.total - inv.paid_total)), strong: true });
  }
  const totalsH = rows.length * 17 + 16;
  if (y + totalsH > BOTTOM) newPage();
  y += 8;
  const tx = M + W - 230;
  for (const r of rows) {
    if (r.grand) {
      page.line(tx, y - 2, right, y - 2, INK, 1.2);
      y += 6;
      txt(r.k, tx, y, 11.5, 'bold', INK);
      txt(r.v, right, y, 11.5, 'bold', INK, 'right');
      y += 21;
    } else {
      txt(r.k, tx, y, 9.5, r.strong ? 'bold' : 'regular', r.strong ? INK : MUTE);
      txt(r.v, right, y, 9.5, r.strong ? 'bold' : 'regular', INK, 'right');
      y += 16;
    }
  }

  // Footer: mentions, payment, legal
  const blocks: { h: number; draw: (top: number) => void }[] = [];
  const para = (text: string, size: number, font: FontName, color: RGB, gapAfter = 8, align: 'left' | 'center' = 'left') => {
    const lines = wrap(text, font, size, W);
    const lh = size * 1.45;
    blocks.push({
      h: lines.length * lh + gapAfter,
      draw: (top) => lines.forEach((l, i) => txt(l, align === 'center' ? M + W / 2 : M, top + i * lh, size, font, color, align)),
    });
  };
  if (totals.vat_total === 0 && invoicing.vat_exempt_mention) para(invoicing.vat_exempt_mention, 8.5, 'bold', INK);
  if (inv.notes) para(inv.notes, 8.5, 'regular', MUTE);

  if (quote) {
    // Acceptance box: date, signature and the handwritten "bon pour accord".
    const boxH = 78;
    blocks.push({
      h: boxH + 10,
      draw: (top) => {
        page.rect(M, top, W, boxH, SOFT, 6);
        label('Bon pour accord', M + 14, top + 11);
        txt('Date, signature et mention « Bon pour accord »', M + 14, top + 24, 8.5, 'regular', MUTE);
        label('Validité', M + W / 2 + 6, top + 11);
        txt(inv.due_date ? `Offre valable jusqu'au ${longDate(inv.due_date)}` : 'Offre valable 30 jours', M + W / 2 + 6, top + 24, 9, 'regular', INK);
      },
    });
  }
  // Payment box
  const method = inv.payment_method ? PAYMENT_METHOD_LABEL[inv.payment_method] : 'Virement bancaire';
  const payText = `${method}${inv.due_date ? ` avant le ${longDate(inv.due_date)}` : ''}`;
  const bank = [studio.iban ? `IBAN ${studio.iban}` : null, studio.bic ? `BIC ${studio.bic}` : null].filter((l): l is string => !!l);
  const payLines = wrap(payText, 'regular', 9, W / 2 - 30);
  const boxH = 22 + Math.max(payLines.length, bank.length) * 12.5 + 12;
  if (!quote) blocks.push({
    h: boxH + 10,
    draw: (top) => {
      page.rect(M, top, W, boxH, SOFT, 6);
      label('Règlement', M + 14, top + 11);
      payLines.forEach((l, i) => txt(l, M + 14, top + 24 + i * 12.5, 9, 'regular', INK));
      if (bank.length) {
        label('Coordonnées bancaires', M + W / 2 + 6, top + 11);
        bank.forEach((l, i) => txt(l, M + W / 2 + 6, top + 24 + i * 12.5, 9, 'regular', INK));
      }
    },
  });
  if (!quote && invoicing.late_penalty) para(invoicing.late_penalty, 7, 'regular', MUTE, 8);
  const legal = [studio.legal_name ?? studio.name, studio.siret ? `SIRET ${studio.siret}` : null, studio.vat_number ? `TVA ${studio.vat_number}` : null, studio.website]
    .filter(Boolean)
    .join(' · ');
  if (legal) {
    const lines = wrap(legal, 'regular', 7, W);
    blocks.push({
      h: 10 + lines.length * 10 + 6,
      draw: (top) => {
        page.line(M, top, right, top, LINE, 0.6);
        lines.forEach((l, i) => txt(l, M + W / 2, top + 8 + i * 10, 7, 'regular', MUTE, 'center'));
      },
    });
  }
  if (invoicing.footer) para(invoicing.footer, 9, 'bold', ACCENT, 0, 'center');

  // Like the paper version, the footer sits at the bottom of the last page.
  const footH = blocks.reduce((s, b) => s + b.h, 0);
  if (y + 24 + footH > BOTTOM + 20) newPage();
  let fy = Math.max(y + 24, BOTTOM + 20 - footH);
  for (const b of blocks) {
    b.draw(fy);
    fy += b.h;
  }

  if (pages.length > 1) {
    pages.forEach((p, i) => p.text(`Page ${i + 1} / ${pages.length}`, M + W, A4.h - 28, { size: 7.5, color: MUTE, align: 'right' }));
  }

  return buildPdf(pages, {
    title: `${noun} ${inv.number ?? 'brouillon'} · ${client.name}`,
    author: studio.legal_name ?? studio.name,
  });
}

export function invoiceFileName(inv: Pick<Invoice, 'number' | 'issue_date'>, clientName: string, kind: PdfKind = 'invoice') {
  const noun = kind === 'quote' ? 'Devis' : 'Facture';
  const safe = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return inv.number ? `${noun}-${safe(inv.number)}-${safe(clientName).slice(0, 40)}.pdf` : `Brouillon-${noun.toLowerCase()}-${safe(clientName).slice(0, 40)}.pdf`;
}
