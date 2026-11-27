// Small spreadsheet formula engine: tokenizer → Pratt-style parser → evaluator with cycle detection.
// Accepts English and French function names, ";" or "," as argument separators, "," as decimal in FR style.
import { colIndex } from '../../../shared/formula-refs.ts';

export interface FErr {
  error: string;
}
export type Val = number | string | boolean | null | FErr;
type Range = { range: Val[][] };
type Arg = Val | Range;

export const isErr = (v: unknown): v is FErr => typeof v === 'object' && v !== null && 'error' in v;
const err = (code: string): FErr => ({ error: code });
const isRange = (v: unknown): v is Range => typeof v === 'object' && v !== null && 'range' in v;

// Literals
export type Kind = 'empty' | 'number' | 'percent' | 'currency' | 'date' | 'bool' | 'text';

const EPOCH = Date.UTC(1899, 11, 30);
export const toSerial = (y: number, m: number, d: number) => (Date.UTC(y, m - 1, d) - EPOCH) / 86400000;
export function fromSerial(s: number): Date {
  return new Date(EPOCH + Math.round(s * 86400000));
}

const NUM_RE = /^[-+]?(?:\d{1,3}(?:[\s  ]\d{3})+|\d+)(?:[.,]\d+)?$/;

export function parseNumber(raw: string): number | null {
  const s = raw.trim();
  if (!NUM_RE.test(s)) return null;
  const n = Number(s.replace(/[\s  ]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export function parseLiteral(raw: string): { value: Val; kind: Kind } {
  const s = raw.trim();
  if (s === '') return { value: null, kind: 'empty' };
  if (s.startsWith("'")) return { value: s.slice(1), kind: 'text' };
  const n = parseNumber(s);
  if (n !== null) return { value: n, kind: 'number' };
  const pct = s.match(/^(.+?)\s*%$/);
  if (pct) {
    const p = parseNumber(pct[1]);
    if (p !== null) return { value: p / 100, kind: 'percent' };
  }
  const cur = s.match(/^(?:€\s*(.+)|(.+?)\s*€)$/);
  if (cur) {
    const p = parseNumber(cur[1] ?? cur[2]);
    if (p !== null) return { value: p, kind: 'currency' };
  }
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return { value: toSerial(+m[3], +m[2], +m[1]), kind: 'date' };
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return { value: toSerial(+m[1], +m[2], +m[3]), kind: 'date' };
  const lower = s.toLowerCase();
  if (lower === 'vrai' || lower === 'true') return { value: true, kind: 'bool' };
  if (lower === 'faux' || lower === 'false') return { value: false, kind: 'bool' };
  return { value: s, kind: 'text' };
}

// Tokenizer
type Tok =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'ref'; r: number; c: number }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string }
  | { t: '(' | ')' | ',' | ':' }
  | { t: 'err'; v: string };

function tokenize(src: string, fr: boolean): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(src[i + 1] ?? ''))) {
      const re = fr ? /^\d+(?:[.,]\d+)?(?:[eE][-+]?\d+)?/ : /^\d*\.?\d+(?:[eE][-+]?\d+)?/;
      const m = src.slice(i).match(re)!;
      out.push({ t: 'num', v: Number(m[0].replace(',', '.')) });
      i += m[0].length;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let s = '';
      while (j < src.length) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            s += '"';
            j += 2;
            continue;
          }
          break;
        }
        s += src[j++];
      }
      if (j >= src.length) throw new Error('Guillemet non fermé');
      out.push({ t: 'str', v: s });
      i = j + 1;
      continue;
    }
    if (src.startsWith('#REF!', i)) {
      out.push({ t: 'err', v: '#REF!' });
      i += 5;
      continue;
    }
    if (/[A-Za-z_$À-ſ]/.test(ch)) {
      const m = src.slice(i).match(/^[A-Za-z_$À-ſ][A-Za-z0-9_.$À-ſ]*/)!;
      const word = m[0];
      const ref = word.match(/^\$?([A-Za-z]{1,3})\$?(\d{1,5})$/);
      if (ref && src[i + word.length] !== '(') out.push({ t: 'ref', r: Number(ref[2]) - 1, c: colIndex(ref[1]) });
      else out.push({ t: 'id', v: word });
      i += word.length;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>') {
      out.push({ t: 'op', v: two });
      i += 2;
      continue;
    }
    if ('+-*/^&=<>%'.includes(ch)) {
      out.push({ t: 'op', v: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')' || ch === ':') {
      out.push({ t: ch });
      i++;
      continue;
    }
    if (ch === ';' || (ch === ',' && !fr)) {
      out.push({ t: ',' });
      i++;
      continue;
    }
    throw new Error(`Caractère inattendu « ${ch} »`);
  }
  return out;
}

// Parser
export type Node =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'bool'; v: boolean }
  | { k: 'err'; v: string }
  | { k: 'ref'; r: number; c: number }
  | { k: 'range'; r1: number; c1: number; r2: number; c2: number }
  | { k: 'fn'; name: string; args: Node[] }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'neg'; a: Node }
  | { k: 'pct'; a: Node };

const PREC: Record<string, number> = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };

function parse(tokens: Tok[]): Node {
  let p = 0;
  const peek = () => tokens[p];
  const next = () => tokens[p++];
  const expect = (t: Tok['t']) => {
    const tok = next();
    if (!tok || tok.t !== t) throw new Error('Formule incomplète');
    return tok;
  };

  const primary = (): Node => {
    const tok = next();
    if (!tok) throw new Error('Formule incomplète');
    switch (tok.t) {
      case 'num':
        return { k: 'num', v: tok.v };
      case 'str':
        return { k: 'str', v: tok.v };
      case 'err':
        return { k: 'err', v: tok.v };
      case 'ref': {
        if (peek()?.t === ':') {
          next();
          const end = next();
          if (!end || end.t !== 'ref') throw new Error('Plage invalide');
          return { k: 'range', r1: Math.min(tok.r, end.r), c1: Math.min(tok.c, end.c), r2: Math.max(tok.r, end.r), c2: Math.max(tok.c, end.c) };
        }
        return { k: 'ref', r: tok.r, c: tok.c };
      }
      case 'id': {
        const up = tok.v.toUpperCase();
        if (peek()?.t === '(') {
          next();
          const args: Node[] = [];
          if (peek()?.t !== ')') {
            args.push(expr(0));
            while (peek()?.t === ',') {
              next();
              args.push(expr(0));
            }
          }
          expect(')');
          return { k: 'fn', name: up, args };
        }
        if (up === 'VRAI' || up === 'TRUE') return { k: 'bool', v: true };
        if (up === 'FAUX' || up === 'FALSE') return { k: 'bool', v: false };
        return { k: 'err', v: '#NOM?' };
      }
      case '(': {
        const e = expr(0);
        expect(')');
        return e;
      }
      case 'op':
        if (tok.v === '-') return { k: 'neg', a: unary() };
        if (tok.v === '+') return unary();
        throw new Error(`Opérateur inattendu « ${tok.v} »`);
      default:
        throw new Error('Formule invalide');
    }
  };
  const unary = (): Node => {
    let n = primary();
    while (peek()?.t === 'op' && (peek() as { v: string }).v === '%') {
      next();
      n = { k: 'pct', a: n };
    }
    return n;
  };
  const expr = (min: number): Node => {
    let left = unary();
    for (;;) {
      const tok = peek();
      if (!tok || tok.t !== 'op' || tok.v === '%') break;
      const prec = PREC[tok.v];
      if (prec === undefined || prec < min) break;
      next();
      const right = expr(tok.v === '^' ? prec : prec + 1);
      left = { k: 'bin', op: tok.v, a: left, b: right };
    }
    return left;
  };
  const root = expr(0);
  if (p < tokens.length) throw new Error('Formule invalide');
  return root;
}

const astCache = new Map<string, Node | Error>();
export function compile(formula: string): Node | Error {
  const hit = astCache.get(formula);
  if (hit) return hit;
  // "," is a decimal separator in French style (";" between arguments). Guess the style, then fall back to the other one.
  const src = formula.slice(1);
  const frFirst = src.includes(';') || !src.includes('(');
  let res: Node | Error;
  try {
    res = parse(tokenize(src, frFirst));
  } catch (e) {
    try {
      res = parse(tokenize(src, !frFirst));
    } catch {
      res = e as Error;
    }
  }
  if (astCache.size > 5000) astCache.clear();
  astCache.set(formula, res);
  return res;
}

// Coercion helpers
function toNum(v: Val): number | FErr {
  if (isErr(v)) return v;
  if (v === null) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const lit = parseLiteral(v);
  if (typeof lit.value === 'number') return lit.value;
  return err('#VALEUR!');
}
function toStr(v: Val): string {
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'VRAI' : 'FAUX';
  if (typeof v === 'number') return String(Math.round(v * 1e10) / 1e10).replace('.', ',');
  if (isErr(v)) return v.error;
  return v;
}
function toBool(v: Val): boolean | FErr {
  if (isErr(v)) return v;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (v === null) return false;
  const l = v.toLowerCase();
  if (l === 'vrai' || l === 'true') return true;
  if (l === 'faux' || l === 'false') return false;
  return err('#VALEUR!');
}
function flat(args: Arg[]): Val[] {
  const out: Val[] = [];
  for (const a of args) {
    if (isRange(a)) for (const row of a.range) out.push(...row);
    else out.push(a);
  }
  return out;
}
const numbersIn = (args: Arg[]) => {
  const out: number[] = [];
  for (const a of args) {
    if (isRange(a)) {
      for (const row of a.range) for (const v of row) if (typeof v === 'number') out.push(v);
    } else {
      const n = toNum(a);
      if (typeof n === 'number') out.push(n);
    }
  }
  return out;
};
const firstErr = (vals: Val[]) => vals.find(isErr);

function criterion(crit: Val): (v: Val) => boolean {
  if (typeof crit === 'number') return (v) => v === crit;
  const s = toStr(crit);
  const m = s.match(/^(<=|>=|<>|<|>|=)?(.*)$/)!;
  const op = m[1] ?? '=';
  const rhsN = parseNumber(m[2]);
  const rhs = rhsN ?? m[2].toLowerCase();
  return (v) => {
    if (typeof rhs === 'number') {
      const n = typeof v === 'number' ? v : typeof v === 'string' ? parseNumber(v) : null;
      if (n === null) return op === '<>';
      return op === '=' ? n === rhs : op === '<>' ? n !== rhs : op === '<' ? n < rhs : op === '>' ? n > rhs : op === '<=' ? n <= rhs : n >= rhs;
    }
    const sv = toStr(v).toLowerCase();
    const pattern = rhs.includes('*') || rhs.includes('?') ? new RegExp(`^${rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`) : null;
    const eq = pattern ? pattern.test(sv) : sv === rhs;
    return op === '<>' ? !eq : op === '=' ? eq : false;
  };
}

const round = (x: number, d: number, mode: 'n' | 'up' | 'down') => {
  const f = Math.pow(10, d);
  const v = x * f;
  const r = mode === 'n' ? Math.round(v + Math.sign(v) * 1e-9) : mode === 'up' ? Math.sign(v) * Math.ceil(Math.abs(v) - 1e-9) : Math.sign(v) * Math.floor(Math.abs(v) + 1e-9);
  return r / f;
};

const ALIASES: Record<string, string> = {
  SOMME: 'SUM',
  MOYENNE: 'AVERAGE',
  NB: 'COUNT',
  NBVAL: 'COUNTA',
  ARRONDI: 'ROUND',
  'ARRONDI.SUP': 'ROUNDUP',
  'ARRONDI.INF': 'ROUNDDOWN',
  SI: 'IF',
  SIERREUR: 'IFERROR',
  ET: 'AND',
  OU: 'OR',
  NON: 'NOT',
  CONCATENER: 'CONCAT',
  CONCATENATE: 'CONCAT',
  NBCAR: 'LEN',
  MAJUSCULE: 'UPPER',
  MINUSCULE: 'LOWER',
  SUPPRESPACE: 'TRIM',
  AUJOURDHUI: 'TODAY',
  MAINTENANT: 'NOW',
  ANNEE: 'YEAR',
  MOIS: 'MONTH',
  JOUR: 'DAY',
  PRODUIT: 'PRODUCT',
  MEDIANE: 'MEDIAN',
  'SOMME.SI': 'SUMIF',
  'NB.SI': 'COUNTIF',
  'MOYENNE.SI': 'AVERAGEIF',
  PUISSANCE: 'POWER',
  RACINE: 'SQRT',
  ENT: 'INT',
  JOURS: 'DAYS',
};

export const DATE_FUNCTIONS = new Set(['TODAY', 'NOW', 'DATE']);
export function canonicalFn(name: string) {
  const plain = name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase();
  return ALIASES[plain] ?? plain;
}

export const FUNCTION_LIST = [
  'SOMME', 'MOYENNE', 'MIN', 'MAX', 'NB', 'NBVAL', 'ARRONDI', 'SI', 'SIERREUR', 'ET', 'OU', 'NON', 'SOMME.SI', 'NB.SI', 'MOYENNE.SI',
  'CONCATENER', 'NBCAR', 'MAJUSCULE', 'MINUSCULE', 'AUJOURDHUI', 'DATE', 'ANNEE', 'MOIS', 'JOUR', 'JOURS', 'PRODUIT', 'MEDIANE', 'ABS', 'RACINE', 'PUISSANCE', 'MOD', 'ENT',
];

// Evaluator
export function createEvaluator(getRaw: (r: number, c: number) => string) {
  const cache = new Map<number, Val>();
  const visiting = new Set<number>();
  const key = (r: number, c: number) => r * 1000 + c;

  function cell(r: number, c: number): Val {
    if (r < 0 || c < 0) return err('#REF!');
    const k = key(r, c);
    const hit = cache.get(k);
    if (hit !== undefined) return hit;
    if (visiting.has(k)) return err('#CYCLE!');
    const raw = getRaw(r, c);
    let v: Val;
    if (raw.startsWith('=') && raw.length > 1) {
      visiting.add(k);
      const ast = compile(raw);
      v = ast instanceof Error ? err('#ERREUR!') : scalar(evalNode(ast));
      visiting.delete(k);
    } else {
      v = parseLiteral(raw).value;
    }
    cache.set(k, v);
    return v;
  }

  function scalar(a: Arg): Val {
    if (isRange(a)) return a.range.length === 1 && a.range[0].length === 1 ? a.range[0][0] : err('#VALEUR!');
    return a;
  }

  function evalNode(n: Node): Arg {
    switch (n.k) {
      case 'num':
        return n.v;
      case 'str':
        return n.v;
      case 'bool':
        return n.v;
      case 'err':
        return err(n.v);
      case 'ref':
        return cell(n.r, n.c);
      case 'range': {
        if ((n.r2 - n.r1 + 1) * (n.c2 - n.c1 + 1) > 200_000) return err('#PLAGE!');
        const rows: Val[][] = [];
        for (let r = n.r1; r <= n.r2; r++) {
          const row: Val[] = [];
          for (let c = n.c1; c <= n.c2; c++) row.push(cell(r, c));
          rows.push(row);
        }
        return { range: rows };
      }
      case 'neg': {
        const v = toNum(scalar(evalNode(n.a)));
        return isErr(v) ? v : -v;
      }
      case 'pct': {
        const v = toNum(scalar(evalNode(n.a)));
        return isErr(v) ? v : v / 100;
      }
      case 'bin': {
        const a = scalar(evalNode(n.a));
        const b = scalar(evalNode(n.b));
        if (n.op === '&') {
          if (isErr(a)) return a;
          if (isErr(b)) return b;
          return toStr(a) + toStr(b);
        }
        if (['=', '<>', '<', '>', '<=', '>='].includes(n.op)) {
          if (isErr(a)) return a;
          if (isErr(b)) return b;
          const na = typeof a === 'number' ? a : typeof a === 'string' ? parseNumber(a) : a === null ? 0 : null;
          const nb = typeof b === 'number' ? b : typeof b === 'string' ? parseNumber(b) : b === null ? 0 : null;
          let cmp: number;
          if (na !== null && nb !== null && typeof a !== 'boolean' && typeof b !== 'boolean') cmp = na - nb;
          else cmp = toStr(a).localeCompare(toStr(b), 'fr', { sensitivity: 'base' });
          switch (n.op) {
            case '=':
              return cmp === 0;
            case '<>':
              return cmp !== 0;
            case '<':
              return cmp < 0;
            case '>':
              return cmp > 0;
            case '<=':
              return cmp <= 0;
            default:
              return cmp >= 0;
          }
        }
        const x = toNum(a);
        const y = toNum(b);
        if (isErr(x)) return x;
        if (isErr(y)) return y;
        switch (n.op) {
          case '+':
            return x + y;
          case '-':
            return x - y;
          case '*':
            return x * y;
          case '/':
            return y === 0 ? err('#DIV/0!') : x / y;
          case '^':
            return Math.pow(x, y);
        }
        return err('#VALEUR!');
      }
      case 'fn':
        return callFn(canonicalFn(n.name), n.args);
    }
  }

  function callFn(name: string, nodes: Node[]): Arg {
    // Lazy functions first.
    if (name === 'IF') {
      const cond = toBool(scalar(evalNode(nodes[0] ?? { k: 'bool', v: false })));
      if (isErr(cond)) return cond;
      const branch = cond ? nodes[1] : nodes[2];
      return branch ? scalar(evalNode(branch)) : cond ? true : false;
    }
    if (name === 'IFERROR') {
      const v = scalar(evalNode(nodes[0] ?? { k: 'str', v: '' }));
      return isErr(v) ? scalar(evalNode(nodes[1] ?? { k: 'str', v: '' })) : v;
    }
    const args = nodes.map(evalNode);
    const vals = flat(args);
    const e = name === 'COUNT' || name === 'COUNTA' ? undefined : firstErr(vals);
    const num = (i: number) => toNum(scalar(args[i] ?? null));
    switch (name) {
      case 'SUM':
        return e ?? numbersIn(args).reduce((s, x) => s + x, 0);
      case 'AVERAGE': {
        if (e) return e;
        const xs = numbersIn(args);
        return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : err('#DIV/0!');
      }
      case 'MIN': {
        if (e) return e;
        const xs = numbersIn(args);
        return xs.length ? Math.min(...xs) : 0;
      }
      case 'MAX': {
        if (e) return e;
        const xs = numbersIn(args);
        return xs.length ? Math.max(...xs) : 0;
      }
      case 'MEDIAN': {
        if (e) return e;
        const xs = numbersIn(args).sort((a, b) => a - b);
        if (!xs.length) return err('#NOMBRE!');
        const m = Math.floor(xs.length / 2);
        return xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2;
      }
      case 'PRODUCT':
        return e ?? numbersIn(args).reduce((s, x) => s * x, 1);
      case 'COUNT':
        return vals.filter((v) => typeof v === 'number').length;
      case 'COUNTA':
        return vals.filter((v) => v !== null && v !== '').length;
      case 'ROUND':
      case 'ROUNDUP':
      case 'ROUNDDOWN': {
        const x = num(0);
        const d = nodes[1] ? num(1) : 0;
        if (isErr(x)) return x;
        if (isErr(d)) return d;
        return round(x, Math.trunc(d), name === 'ROUND' ? 'n' : name === 'ROUNDUP' ? 'up' : 'down');
      }
      case 'ABS': {
        const x = num(0);
        return isErr(x) ? x : Math.abs(x);
      }
      case 'INT': {
        const x = num(0);
        return isErr(x) ? x : Math.floor(x);
      }
      case 'SQRT': {
        const x = num(0);
        return isErr(x) ? x : x < 0 ? err('#NOMBRE!') : Math.sqrt(x);
      }
      case 'POWER': {
        const x = num(0);
        const y = num(1);
        return isErr(x) ? x : isErr(y) ? y : Math.pow(x, y);
      }
      case 'MOD': {
        const x = num(0);
        const y = num(1);
        if (isErr(x)) return x;
        if (isErr(y)) return y;
        return y === 0 ? err('#DIV/0!') : x - y * Math.floor(x / y);
      }
      case 'PI':
        return Math.PI;
      case 'AND':
      case 'OR': {
        if (e) return e;
        const bs = vals.filter((v) => v !== null).map(toBool);
        const be = bs.find(isErr);
        if (be) return be;
        return name === 'AND' ? bs.every(Boolean) : bs.some(Boolean);
      }
      case 'NOT': {
        const b = toBool(scalar(args[0] ?? null));
        return isErr(b) ? b : !b;
      }
      case 'CONCAT':
        return e ?? vals.map(toStr).join('');
      case 'LEN':
        return e ?? toStr(scalar(args[0] ?? null)).length;
      case 'UPPER':
        return e ?? toStr(scalar(args[0] ?? null)).toUpperCase();
      case 'LOWER':
        return e ?? toStr(scalar(args[0] ?? null)).toLowerCase();
      case 'TRIM':
        return e ?? toStr(scalar(args[0] ?? null)).trim().replace(/\s+/g, ' ');
      case 'TODAY': {
        const d = new Date();
        return toSerial(d.getFullYear(), d.getMonth() + 1, d.getDate());
      }
      case 'NOW': {
        const d = new Date();
        return toSerial(d.getFullYear(), d.getMonth() + 1, d.getDate()) + (d.getHours() * 3600 + d.getMinutes() * 60) / 86400;
      }
      case 'DATE': {
        const y = num(0);
        const m = num(1);
        const d = num(2);
        if (isErr(y)) return y;
        if (isErr(m)) return m;
        if (isErr(d)) return d;
        return toSerial(y, m, d);
      }
      case 'YEAR':
      case 'MONTH':
      case 'DAY': {
        const s = num(0);
        if (isErr(s)) return s;
        const dt = fromSerial(s);
        return name === 'YEAR' ? dt.getUTCFullYear() : name === 'MONTH' ? dt.getUTCMonth() + 1 : dt.getUTCDate();
      }
      case 'DAYS': {
        const a = num(0);
        const b = num(1);
        return isErr(a) ? a : isErr(b) ? b : Math.round(a - b);
      }
      case 'SUMIF':
      case 'COUNTIF':
      case 'AVERAGEIF': {
        const range = args[0];
        if (!isRange(range)) return err('#VALEUR!');
        const test = criterion(scalar(args[1] ?? null));
        const target = name !== 'COUNTIF' && isRange(args[2]) ? (args[2] as Range).range : range.range;
        let sum = 0;
        let count = 0;
        range.range.forEach((row, i) =>
          row.forEach((v, j) => {
            if (!test(v)) return;
            count++;
            const t = target[i]?.[j];
            if (typeof t === 'number') sum += t;
          }),
        );
        if (name === 'COUNTIF') return count;
        if (name === 'SUMIF') return sum;
        return count ? sum / count : err('#DIV/0!');
      }
      default:
        return err('#NOM?');
    }
  }

  return { value: cell };
}
