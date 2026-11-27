import type { CellFormat } from '../../../shared/schemas.ts';
import { compile, DATE_FUNCTIONS, canonicalFn, fromSerial, isErr, parseLiteral, type Kind, type Val } from './formula.ts';

const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 10, useGrouping: false });
const nf2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const pct = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 2 });

function fmtDate(serial: number) {
  const d = fromSerial(serial);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

function formulaKind(raw: string): Kind | null {
  const ast = compile(raw);
  if (ast instanceof Error) return null;
  if (ast.k === 'fn' && DATE_FUNCTIONS.has(canonicalFn(ast.name))) return 'date';
  return null;
}

export interface CellDisplay {
  text: string;
  align: 'l' | 'c' | 'r';
  error: boolean;
}

export function displayCell(raw: string, val: Val, f: CellFormat | null | undefined): CellDisplay {
  if (raw === '') return { text: '', align: 'l', error: false };
  if (isErr(val)) return { text: val.error, align: f?.a ?? 'l', error: true };
  const isFormula = raw.startsWith('=');
  const kind: Kind = isFormula ? (formulaKind(raw) ?? (typeof val === 'number' ? 'number' : typeof val === 'boolean' ? 'bool' : 'text')) : parseLiteral(raw).kind;
  const n = f?.n ?? 'auto';
  let text: string;
  if (n === 'text') text = raw;
  else if (typeof val === 'number') {
    const effective = n === 'auto' ? kind : n;
    switch (effective) {
      case 'currency':
        text = eur.format(val);
        break;
      case 'percent':
        text = pct.format(val);
        break;
      case 'date':
        text = fmtDate(val);
        break;
      case 'number':
        text = n === 'number' ? nf2.format(val) : nf.format(Math.round(val * 1e10) / 1e10);
        break;
      default:
        text = nf.format(Math.round(val * 1e10) / 1e10);
    }
  } else if (typeof val === 'boolean') text = val ? 'VRAI' : 'FAUX';
  else text = val === null ? '' : String(val);
  const defaultAlign = typeof val === 'number' ? 'r' : typeof val === 'boolean' ? 'c' : 'l';
  return { text, align: f?.a ?? defaultAlign, error: false };
}

/** Sort key: numbers first (ascending), then text, empties last. */
export function sortKey(val: Val): [number, number | string] {
  if (val === null || val === '') return [2, ''];
  if (typeof val === 'number') return [0, val];
  if (typeof val === 'boolean') return [0, val ? 1 : 0];
  if (isErr(val)) return [1, val.error];
  return [1, val.toLowerCase()];
}
