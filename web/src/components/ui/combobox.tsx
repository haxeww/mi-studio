import { Check, ChevronsUpDown, Plus, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { COARSE, matchesMedia } from '../../lib/media.ts';
import { Popover } from './overlay.tsx';

export interface ComboOption {
  value: string;
  label: string;
  sub?: string | null;
  leading?: ReactNode;
  keywords?: string;
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

export function Combobox({
  value,
  onChange,
  options,
  placeholder = 'Choisir…',
  searchPlaceholder = 'Rechercher…',
  emptyText = 'Aucun résultat',
  clearable,
  invalid,
  disabled,
  id,
  onCreate,
  createLabel,
  size,
}: {
  value: string | null | undefined;
  onChange: (v: string | null) => void;
  options: ComboOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  clearable?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  id?: string;
  onCreate?: (query: string) => void;
  createLabel?: string;
  size?: 'sm' | 'md';
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value) ?? null;

  const filtered = useMemo(() => {
    const nq = norm(q.trim());
    if (!nq) return options;
    return options.filter((o) => norm(`${o.label} ${o.sub ?? ''} ${o.keywords ?? ''}`).includes(nq));
  }, [options, q]);

  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    setQ('');
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    // On a phone, opening the list must not pop the keyboard over it: search on demand,
    // except for long lists where typing is the quickest way in.
    if (matchesMedia(COARSE) && options.length <= 12) return;
    searchRef.current?.focus({ preventScroll: true });
    const t = setTimeout(() => searchRef.current?.focus({ preventScroll: true }), 0);
    return () => clearTimeout(t);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choose = (v: string | null) => {
    onChange(v);
    setOpen(false);
    anchor?.focus();
  };

  return (
    <>
      <button
        id={id}
        ref={setAnchor}
        type="button"
        className={`input combo-trigger ${size === 'sm' ? 'input-sm' : ''}`}
        aria-invalid={invalid || undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {selected ? (
          <>
            {selected.leading}
            <span className="truncate">{selected.label}</span>
          </>
        ) : (
          <span className="placeholder truncate">{placeholder}</span>
        )}
        {clearable && selected && !disabled ? (
          <span
            role="button"
            tabIndex={-1}
            className="chev"
            style={{ display: 'grid', placeItems: 'center' }}
            aria-label="Effacer"
            onClick={(e) => {
              e.stopPropagation();
              onChange(null);
            }}
          >
            <X size={14} />
          </span>
        ) : (
          <ChevronsUpDown className="chev" aria-hidden />
        )}
      </button>
      <Popover
        anchor={anchor}
        open={open}
        onClose={() => setOpen(false)}
        className="combo-pop"
        style={{ ['--trigger-w' as string]: `${anchor?.offsetWidth ?? 260}px` }}
      >
        <div className="combo-search">
          <Search aria-hidden />
          <input
            ref={searchRef}
            value={q}
            placeholder={searchPlaceholder}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, filtered.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (filtered[active]) choose(filtered[active].value);
                else if (onCreate && q.trim()) {
                  setOpen(false);
                  onCreate(q.trim());
                }
              }
            }}
          />
        </div>
        <div className="combo-list" ref={listRef} role="listbox">
          {filtered.length === 0 && <div className="combo-empty">{emptyText}</div>}
          {filtered.map((o, i) => (
            <button
              key={o.value}
              type="button"
              role="option"
              aria-selected={o.value === value}
              data-index={i}
              data-active={i === active}
              className="menu-item"
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(o.value)}
            >
              {o.leading}
              <span className="grow truncate">
                {o.label}
                {o.sub && <span className="subtle" style={{ marginLeft: 6, fontSize: 12 }}>{o.sub}</span>}
              </span>
              {o.value === value && <Check className="check" aria-hidden />}
            </button>
          ))}
          {onCreate && (
            <>
              <div className="menu-sep" />
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  setOpen(false);
                  onCreate(q.trim());
                }}
              >
                <Plus aria-hidden />
                <span className="truncate">{q.trim() ? `${createLabel ?? 'Créer'} « ${q.trim()} »` : (createLabel ?? 'Créer')}</span>
              </button>
            </>
          )}
        </div>
      </Popover>
    </>
  );
}
