// Invoice math, shared by the editor preview and the API (amounts in cents).

export interface ItemLike {
  quantity: number;
  unit_price: number; // cents, HT
  vat_rate: number; // percent, e.g. 20
}

export interface VatLine {
  rate: number;
  base: number;
  amount: number;
}

export interface Totals {
  subtotal: number;
  vat_total: number;
  total: number;
  vat_lines: VatLine[];
}

export function lineHT(item: ItemLike): number {
  return Math.round((Number(item.quantity) || 0) * (Number(item.unit_price) || 0));
}

/** VAT is computed per rate on the summed base (French practice), not per line. */
export function computeTotals(items: ItemLike[]): Totals {
  const byRate = new Map<number, number>();
  let subtotal = 0;
  for (const it of items) {
    const ht = lineHT(it);
    subtotal += ht;
    const rate = Number(it.vat_rate) || 0;
    byRate.set(rate, (byRate.get(rate) ?? 0) + ht);
  }
  const vat_lines: VatLine[] = [...byRate.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([rate, base]) => ({ rate, base, amount: Math.round((base * rate) / 100) }));
  const vat_total = vat_lines.reduce((s, l) => s + l.amount, 0);
  return { subtotal, vat_total, total: subtotal + vat_total, vat_lines };
}

export function isOverdue(inv: { status: string; due_date: string | null; total: number; paid_total: number }, today: string): boolean {
  return inv.status === 'sent' && !!inv.due_date && inv.due_date < today && inv.paid_total < inv.total;
}

export function displayStatus(
  inv: { status: string; due_date: string | null; total: number; paid_total: number },
  today: string,
): 'draft' | 'sent' | 'paid' | 'cancelled' | 'overdue' {
  if (isOverdue(inv, today)) return 'overdue';
  return inv.status as 'draft' | 'sent' | 'paid' | 'cancelled';
}

export function todayISO(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return todayISO(dt);
}
