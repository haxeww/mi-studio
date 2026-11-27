import { useMemo, useState } from 'react';

export type SortDir = 'asc' | 'desc';

/** Client-side sorting with a stable, locale-aware comparator. */
export function useSort<T, K extends string>(
  rows: T[] | undefined,
  accessors: Record<K, (r: T) => string | number | null>,
  initial: { key: NoInfer<K>; dir: SortDir },
) {
  const [sort, setSort] = useState(initial);
  const sorted = useMemo(() => {
    if (!rows) return [];
    const acc = accessors[sort.key];
    const coll = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });
    return [...rows].sort((a, b) => {
      const va = acc(a);
      const vb = acc(b);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : coll.compare(String(va), String(vb));
      return sort.dir === 'asc' ? c : -c;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  const toggle = (key: K) =>
    setSort((s) => {
      if (s.key === key) return { key, dir: s.dir === 'asc' ? 'desc' : 'asc' };
      const sample = rows?.[0];
      const numeric = sample !== undefined && typeof accessors[key](sample) === 'number';
      return { key, dir: numeric ? 'desc' : 'asc' };
    });
  return { sorted, sort, toggle };
}

export const normalize = (s: string | null | undefined) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

export function matches(q: string, ...fields: (string | null | undefined)[]) {
  const nq = normalize(q.trim());
  if (!nq) return true;
  const hay = normalize(fields.filter(Boolean).join(' '));
  return nq.split(/\s+/).every((w) => hay.includes(w));
}

export function downloadCSV(filename: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // Semicolon + BOM: opens cleanly in Excel FR.
  const csv = '﻿' + [header, ...rows].map((r) => r.map(esc).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
