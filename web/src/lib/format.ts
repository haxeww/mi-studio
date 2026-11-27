import { differenceInCalendarDays, format, formatDistanceToNowStrict, isToday, isTomorrow, isYesterday, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';

const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const eur0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const compactEur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', notation: 'compact', maximumFractionDigits: 1 });
const int = new Intl.NumberFormat('fr-FR');
/** Intl uses a narrow no-break space (U+202F) for thousands; it nearly vanishes in Inter, so use a regular one. */
const sp = (s: string) => s.replace(/\u202f/g, '\u00a0');

/** Cents → "1 299,00 €" */
export function money(cents: number | null | undefined, opts: { round?: boolean } = {}): string {
  if (cents === null || cents === undefined) return '—';
  const v = cents / 100;
  if (opts.round || (Number.isInteger(v) && Math.abs(v) >= 1000)) return sp(eur0.format(v));
  return sp(eur.format(v));
}
export function moneyCompact(cents: number): string {
  return sp(Math.abs(cents) < 1_000_000 ? eur0.format(cents / 100) : compactEur.format(cents / 100));
}
export function moneyParts(cents: number): { int: string; dec: string } {
  const s = sp(eur.format(cents / 100));
  const m = s.match(/^(.*?)(,\d{2})\s*€$/);
  return m ? { int: m[1], dec: m[2] } : { int: s, dec: '' };
}
export function number(n: number): string {
  return sp(int.format(n));
}

/** "1 299,5" / "1299.50" / "1 299 €" → cents (null if empty/invalid) */
export function parseMoney(input: string): number | null {
  const s = input.replace(/[\s  €]/g, '').replace(',', '.');
  if (!s) return null;
  if (!/^-?\d*(\.\d{0,2})?$/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) ? Math.round(v * 100) : null;
}
export function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '';
  const v = cents / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace('.', ',');
}

const d = (iso: string) => parseISO(iso);

export function date(iso: string | null | undefined, pattern = 'd MMM yyyy'): string {
  if (!iso) return '—';
  return format(d(iso), pattern, { locale: fr });
}
export function dateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = d(iso);
  return format(dt, dt.getFullYear() === new Date().getFullYear() ? 'd MMM' : 'd MMM yyyy', { locale: fr });
}
export function dateLong(iso: string): string {
  return format(d(iso), 'EEEE d MMMM yyyy', { locale: fr });
}
export function dateTime(iso: string): string {
  return format(d(iso), "d MMM yyyy 'à' HH:mm", { locale: fr });
}
export function monthLabel(ym: string, long = false): string {
  return format(parseISO(`${ym}-01`), long ? 'MMMM yyyy' : 'MMM', { locale: fr }).replace('.', '');
}

/** "à l'instant", "il y a 5 min", "hier à 14:02", "12 nov." */
export function relative(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = d(iso);
  const diff = Date.now() - dt.getTime();
  if (diff < 45_000) return "à l'instant";
  if (diff < 3600_000) return `il y a ${Math.max(1, Math.round(diff / 60_000))} min`;
  if (isToday(dt)) return `aujourd'hui à ${format(dt, 'HH:mm')}`;
  if (isYesterday(dt)) return `hier à ${format(dt, 'HH:mm')}`;
  if (diff < 6 * 86400_000) return format(dt, "EEEE 'à' HH:mm", { locale: fr });
  return dateShort(iso);
}
export function distance(iso: string): string {
  return formatDistanceToNowStrict(d(iso), { locale: fr, addSuffix: true });
}

/** Relative day label for due dates: "Aujourd'hui", "Demain", "Dans 3 j", "En retard de 2 j" */
export function dueLabel(iso: string | null): { text: string; tone: 'bad' | 'warn' | 'muted' | 'ok' } {
  if (!iso) return { text: '—', tone: 'muted' };
  const days = differenceInCalendarDays(d(iso), new Date());
  if (days < 0) return { text: `${-days} j de retard`, tone: 'bad' };
  if (days === 0) return { text: "Aujourd'hui", tone: 'warn' };
  if (isTomorrow(d(iso))) return { text: 'Demain', tone: 'warn' };
  if (days <= 7) return { text: `Dans ${days} j`, tone: 'warn' };
  return { text: dateShort(iso), tone: 'muted' };
}
export function daysUntil(iso: string): number {
  return differenceInCalendarDays(d(iso), new Date());
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0).replace('.', ',')} Ko`;
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
}

export function initials(name: string | null | undefined): string {
  if (!name) return '?';
  const parts = name
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function clientName(c: { company?: string | null; first_name?: string | null; last_name?: string | null } | null | undefined): string {
  if (!c) return '—';
  const person = [c.first_name, c.last_name].filter(Boolean).join(' ');
  return c.company || person || 'Client sans nom';
}
export function clientContact(c: { company?: string | null; first_name?: string | null; last_name?: string | null }): string | null {
  const person = [c.first_name, c.last_name].filter(Boolean).join(' ');
  return c.company && person ? person : null;
}

export function plural(n: number, one: string, many?: string): string {
  return `${number(n)} ${n > 1 ? (many ?? `${one}s`) : one}`;
}

/** Stable pastel from a string — used for client monograms. */
export function hueOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}
export function markStyle(seed: string): Record<string, string> {
  return { '--mark-h': String(hueOf(seed)) };
}

export function domainOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url.includes('://') ? url : `https://${url}`).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
export function externalUrl(url: string): string {
  return url.includes('://') ? url : `https://${url}`;
}
