// Cell reference helpers shared by the formula engine (browser) and structural edits (server).

export function colName(c: number): string {
  let s = '';
  let n = c + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function colIndex(name: string): number {
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function cellName(r: number, c: number): string {
  return `${colName(c)}${r + 1}`;
}

const REF_RE = /(\$?)([A-Za-z]{1,3})(\$?)(\d{1,5})(?![A-Za-z0-9_(])/g;

/**
 * Shifts references in a formula after inserting/deleting rows or columns.
 * References into a deleted band become #REF!. Strings in quotes are left untouched.
 */
export function shiftFormula(formula: string, axis: 'row' | 'col', index: number, delta: number): string {
  if (!formula.startsWith('=')) return formula;
  const parts = formula.split(/("(?:[^"]|"")*")/);
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return part; // quoted string literal
      return part.replace(REF_RE, (match, d1: string, col: string, d2: string, row: string, offset: number, whole: string) => {
        const prev = whole[offset - 1];
        if (prev && /[A-Za-z0-9_]/.test(prev)) return match; // part of a function name or identifier
        let r = Number(row) - 1;
        let c = colIndex(col);
        if (axis === 'row' && r >= index) {
          if (delta < 0 && r < index - delta) return '#REF!';
          r += delta;
        }
        if (axis === 'col' && c >= index) {
          if (delta < 0 && c < index - delta) return '#REF!';
          c += delta;
        }
        return `${d1}${colName(c)}${d2}${r + 1}`;
      });
    })
    .join('');
}
