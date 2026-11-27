import { ArrowDown, ArrowUp } from 'lucide-react';
import type { ReactNode } from 'react';
import type { SortDir } from '../lib/table.ts';

export function SortTh<K extends string>({
  k,
  sort,
  onSort,
  children,
  className,
}: {
  k: K;
  sort: { key: K; dir: SortDir };
  onSort: (k: K) => void;
  children: ReactNode;
  className?: string;
}) {
  const active = sort.key === k;
  const Icon = sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      className={`sortable ${className ?? ''}`}
      onClick={() => onSort(k)}
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      style={active ? { color: 'var(--fg)' } : undefined}
    >
      {children}
      {active && <Icon className="sort-ico" aria-hidden />}
    </th>
  );
}
