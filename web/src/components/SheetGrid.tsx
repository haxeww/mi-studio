// Collaborative spreadsheet grid: virtualized rows, keyboard navigation, formulas, clipboard,
// formatting, view-level sort & filter, undo/redo and live cursors of other users.
import { useQueryClient } from '@tanstack/react-query';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownAZ,
  ArrowUpZA,
  Bold,
  ChevronDown,
  Filter,
  FilterX,
  Italic,
  PaintBucket,
  Plus,
  Redo2,
  Rows3,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { toast } from 'sonner';
import { cellName, colName } from '../../../shared/formula-refs.ts';
import type { CellFormat } from '../../../shared/schemas.ts';
import type { RealtimeChange, Sheet } from '../../../shared/types.ts';
import { ApiError, CLIENT_ID, http } from '../lib/api.ts';
import { createEvaluator, FUNCTION_LIST } from '../lib/formula.ts';
import { displayCell, sortKey } from '../lib/sheet-format.ts';
import { onRealtime, usePresence } from '../lib/realtime.ts';
import { useUserMap } from '../lib/queries.ts';
import { useAuth } from '../lib/auth.tsx';
import { Button } from './ui/button.tsx';
import { Dialog, Popover, type MenuEntry } from './ui/overlay.tsx';

type CellData = { v: string; f: CellFormat | null };
type Change = { r: number; c: number; v?: string; f?: CellFormat | null };
type UndoEntry = { r: number; c: number; before: CellData; after: CellData };

// Touch screens: taller rows for fingers, and no hidden keyboard-capture field (focusing it
// would pop the phone keyboard on every tap). A tap selects, a second tap edits.
const TOUCH = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
const ROW_H = TOUCH ? 34 : 28;
const HEAD_H = ROW_H;
const ROWNUM_W = TOUCH ? 40 : 48;
const DEFAULT_W = 120;
const k = (r: number, c: number) => `${r}:${c}`;
const FILLS = ['#fde68a', '#bbf7d0', '#bfdbfe', '#ddd6fe', '#fecaca', '#e5e7eb'];

export function SheetGrid({ sheet, onReload }: { sheet: Sheet; onReload: () => Promise<Sheet | undefined> }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const users = useUserMap();
  const presence = usePresence();

  // Data
  const cells = useRef(new Map<string, CellData>());
  const pending = useRef(new Map<string, Change & { v: string; f: CellFormat | null }>());
  const [rev, bump] = useReducer((x: number) => x + 1, 0);
  const [rows, setRows] = useState(sheet.row_count);
  const [cols, setCols] = useState(sheet.col_count);
  const [widths, setWidths] = useState<Record<string, number>>(sheet.col_widths);
  const [headerRow, setHeaderRow] = useState(sheet.header_row);

  const load = useCallback((s: Sheet) => {
    const m = new Map<string, CellData>();
    for (const c of s.cells) m.set(k(c.r, c.c), { v: c.v, f: c.f });
    cells.current = m;
    setRows(s.row_count);
    setCols(s.col_count);
    setWidths(s.col_widths);
    setHeaderRow(s.header_row);
    bump();
  }, []);
  useEffect(() => load(sheet), [sheet, load]);

  const raw = (r: number, c: number) => cells.current.get(k(r, c))?.v ?? '';
  const ev = useMemo(() => createEvaluator(raw), [rev]); // eslint-disable-line react-hooks/exhaustive-deps

  // Persistence
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryDelay = useRef(0);
  const flush = useCallback(async () => {
    if (flushTimer.current) clearTimeout(flushTimer.current);
    if (!pending.current.size) return;
    const batch = [...pending.current.values()];
    pending.current.clear();
    let sent = 0;
    try {
      for (let i = 0; i < batch.length; i += 2000) {
        await http.post(`/sheets/${sheet.id}/cells`, { cells: batch.slice(i, i + 2000).map(({ r, c, v, f }) => ({ r, c, v, f })) });
        sent = i + 2000;
      }
      qc.invalidateQueries({ queryKey: ['sheets'] });
      if (retryDelay.current) toast.dismiss(`sheet-save-${sheet.id}`);
      retryDelay.current = 0;
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
        // Refused by the server (validation, deleted sheet…): show the real state again.
        toast.error(`Enregistrement impossible : ${e.message}`);
        const fresh = await onReload();
        if (fresh) load(fresh);
        return;
      }
      // Network trouble (common on phones): keep the edits and retry with back-off.
      for (const ch of batch.slice(sent)) {
        const key = k(ch.r, ch.c);
        if (!pending.current.has(key)) pending.current.set(key, ch);
      }
      retryDelay.current = Math.min(retryDelay.current ? retryDelay.current * 2 : 2000, 30_000);
      toast.error(navigator.onLine ? 'Connexion instable : nouvel essai d’enregistrement…' : 'Hors ligne : vos saisies seront enregistrées au retour du réseau', {
        id: `sheet-save-${sheet.id}`,
      });
      flushTimer.current = setTimeout(() => void flushRef.current(), retryDelay.current);
    }
  }, [sheet.id, qc, onReload, load]);
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    const now = () => void flushRef.current();
    const onHide = () => document.visibilityState === 'hidden' && now();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', now);
    window.addEventListener('online', now);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', now);
      window.removeEventListener('online', now);
    };
  }, []);
  const scheduleFlush = () => {
    if (flushTimer.current) clearTimeout(flushTimer.current);
    flushTimer.current = setTimeout(() => void flush(), 250);
  };
  useEffect(() => () => void flush(), [flush]);

  const undoStack = useRef<UndoEntry[][]>([]);
  const redoStack = useRef<UndoEntry[][]>([]);

  const apply = useCallback((changes: Change[], record = true) => {
    const entries: UndoEntry[] = [];
    let maxR = -1;
    let maxC = -1;
    for (const ch of changes) {
      const key = k(ch.r, ch.c);
      const before = cells.current.get(key) ?? { v: '', f: null };
      const after: CellData = { v: ch.v !== undefined ? ch.v : before.v, f: ch.f !== undefined ? ch.f : before.f };
      if (after.v === before.v && JSON.stringify(after.f) === JSON.stringify(before.f)) continue;
      if (after.v === '' && !after.f) cells.current.delete(key);
      else cells.current.set(key, after);
      pending.current.set(key, { r: ch.r, c: ch.c, v: after.v, f: after.f });
      entries.push({ r: ch.r, c: ch.c, before, after });
      maxR = Math.max(maxR, ch.r);
      maxC = Math.max(maxC, ch.c);
    }
    if (!entries.length) return;
    if (record) {
      undoStack.current.push(entries);
      if (undoStack.current.length > 200) undoStack.current.shift();
      redoStack.current = [];
    }
    if (maxR >= 0) setRows((n) => Math.max(n, Math.min(5000, maxR + 1)));
    if (maxC >= 0) setCols((n) => Math.max(n, Math.min(200, maxC + 1)));
    bump();
    scheduleFlush();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const undo = () => {
    const e = undoStack.current.pop();
    if (!e) return;
    redoStack.current.push(e);
    apply(e.map((x) => ({ r: x.r, c: x.c, v: x.before.v, f: x.before.f })), false);
  };
  const redo = () => {
    const e = redoStack.current.pop();
    if (!e) return;
    undoStack.current.push(e);
    apply(e.map((x) => ({ r: x.r, c: x.c, v: x.after.v, f: x.after.f })), false);
  };

  const saveMeta = (patch: Record<string, unknown>) => http.patch(`/sheets/${sheet.id}`, patch).catch((e) => toast.error((e as Error).message));

  // View (sort / filter are per-user, they don't modify data)
  const [sort, setSort] = useState<{ c: number; dir: 1 | -1 } | null>(null);
  const [filters, setFilters] = useState<Record<number, string>>({});
  const view = useMemo(() => {
    const all = Array.from({ length: rows }, (_, i) => i);
    const head = headerRow ? all.slice(0, 1) : [];
    let body = headerRow ? all.slice(1) : all;
    const active = Object.entries(filters).filter(([, q]) => q.trim());
    if (active.length) {
      body = body.filter((r) =>
        active.every(([c, q]) => {
          const rv = raw(r, Number(c));
          const t = displayCell(rv, rv ? ev.value(r, Number(c)) : null, null).text.toLowerCase();
          return t.includes(q.trim().toLowerCase());
        }),
      );
    }
    if (sort) {
      body = [...body].sort((a, b) => {
        const ka = sortKey(raw(a, sort.c) ? ev.value(a, sort.c) : null);
        const kb = sortKey(raw(b, sort.c) ? ev.value(b, sort.c) : null);
        if (ka[0] !== kb[0]) return ka[0] - kb[0];
        if (ka[0] === 2) return a - b;
        const cmp = typeof ka[1] === 'number' && typeof kb[1] === 'number' ? ka[1] - kb[1] : String(ka[1]).localeCompare(String(kb[1]), 'fr', { numeric: true });
        return cmp * sort.dir || a - b;
      });
    }
    return [...head, ...body];
  }, [rows, headerRow, filters, sort, ev]); // eslint-disable-line react-hooks/exhaustive-deps
  const viewIndex = useMemo(() => new Map(view.map((r, i) => [r, i])), [view]);
  const viewActive = !!sort || Object.values(filters).some((q) => q.trim());

  // Selection & editing
  const [sel, setSel] = useState({ r: 0, c: 0, ar: 0, ac: 0 });
  const [edit, setEdit] = useState<{ r: number; c: number; value: string; from: 'cell' | 'bar' } | null>(null);
  const range = useMemo(() => {
    const vi = viewIndex.get(sel.r) ?? 0;
    const va = viewIndex.get(sel.ar) ?? 0;
    return { v1: Math.min(vi, va), v2: Math.max(vi, va), c1: Math.min(sel.c, sel.ac), c2: Math.max(sel.c, sel.ac) };
  }, [sel, viewIndex]);
  const rangeRows = () => view.slice(range.v1, range.v2 + 1);
  const inRange = (vi: number, c: number) => vi >= range.v1 && vi <= range.v2 && c >= range.c1 && c <= range.c2;

  const scroller = useRef<HTMLDivElement>(null);
  // A hidden textarea owns keyboard focus: it receives real key events, IME input and mobile keyboards alike.
  const ime = useRef<HTMLTextAreaElement>(null);
  const gridFocus = () => {
    if (!TOUCH) ime.current?.focus({ preventScroll: true });
  };
  const lastTouch = useRef(0);
  const tapStart = useRef<{ x: number; y: number; r: number; c: number } | null>(null);

  const colW = (c: number) => widths[c] ?? DEFAULT_W;
  const colLeft = useMemo(() => {
    const out = [0];
    for (let c = 0; c < cols; c++) out.push(out[c] + colW(c));
    return out;
  }, [cols, widths]); // eslint-disable-line react-hooks/exhaustive-deps
  const totalW = ROWNUM_W + colLeft[cols];

  const ensureVisible = (r: number, c: number) => {
    const el = scroller.current;
    if (!el) return;
    const vi = viewIndex.get(r) ?? 0;
    const top = HEAD_H + vi * ROW_H;
    const stickyHead = headerRow ? ROW_H : 0;
    if (top - stickyHead < el.scrollTop + HEAD_H && vi > (headerRow ? 0 : -1)) el.scrollTop = top - HEAD_H - stickyHead;
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
    const left = ROWNUM_W + colLeft[c];
    if (left < el.scrollLeft + ROWNUM_W) el.scrollLeft = left - ROWNUM_W;
    else if (left + colW(c) > el.scrollLeft + el.clientWidth) el.scrollLeft = left + colW(c) - el.clientWidth;
  };

  const moveTo = (r: number, c: number, extend = false) => {
    setSel((s) => (extend ? { ...s, r, c } : { r, c, ar: r, ac: c }));
    ensureVisible(r, c);
  };
  const move = (dr: number, dc: number, extend = false, jump = false) => {
    const vi = viewIndex.get(sel.r) ?? 0;
    const nvi = jump ? (dr > 0 ? view.length - 1 : dr < 0 ? 0 : vi) : Math.max(0, Math.min(view.length - 1, vi + dr));
    const nc = jump ? (dc > 0 ? cols - 1 : dc < 0 ? 0 : sel.c) : Math.max(0, Math.min(cols - 1, sel.c + dc));
    moveTo(view[nvi] ?? 0, nc, extend);
  };

  const commit = (value: string, then?: [number, number]) => {
    if (!edit) return;
    apply([{ r: edit.r, c: edit.c, v: value }]);
    setEdit(null);
    if (then) {
      move(then[0], then[1]);
      // On a phone, "Enter" / "Next" keeps the keyboard up on the following cell.
      if (TOUCH && edit.from === 'cell') {
        const vi = viewIndex.get(edit.r) ?? 0;
        const nr = view[Math.max(0, Math.min(view.length - 1, vi + then[0]))] ?? edit.r;
        const nc = Math.max(0, Math.min(cols - 1, edit.c + then[1]));
        if (nr !== edit.r || nc !== edit.c) setEdit({ r: nr, c: nc, value: raw(nr, nc), from: 'cell' });
      }
    }
    gridFocus();
  };

  // Touch: a tap (not a scroll) selects the cell; tapping the selected cell starts editing.
  const onCellTap = (r: number, c: number) => {
    if (edit && !(edit.r === r && edit.c === c)) commit(edit.value);
    const single = sel.r === sel.ar && sel.c === sel.ac;
    if (single && sel.r === r && sel.c === c) setEdit({ r, c, value: raw(r, c), from: 'cell' });
    else setSel({ r, c, ar: r, ac: c });
  };

  const clearRange = () => {
    const ch: Change[] = [];
    for (const r of rangeRows()) for (let c = range.c1; c <= range.c2; c++) if (cells.current.has(k(r, c))) ch.push({ r, c, v: '' });
    apply(ch);
  };
  const formatRange = (patch: (f: CellFormat) => CellFormat) => {
    const ch: Change[] = [];
    for (const r of rangeRows())
      for (let c = range.c1; c <= range.c2; c++) {
        const cur = cells.current.get(k(r, c))?.f ?? {};
        const next = Object.fromEntries(Object.entries(patch({ ...cur })).filter(([, v]) => v !== undefined && v !== 'auto')) as CellFormat;
        ch.push({ r, c, f: Object.keys(next).length ? next : null });
      }
    apply(ch);
    gridFocus();
  };
  const activeFmt = cells.current.get(k(sel.r, sel.c))?.f ?? {};
  const toggleFmt = (key: 'b' | 'i') => formatRange((f) => ({ ...f, [key]: activeFmt[key] ? undefined : true }));

  // Keyboard
  const onGridKey = (e: KeyboardEvent<HTMLElement>) => {
    if (edit) return;
    const mod = e.ctrlKey || e.metaKey;
    const keyMap: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (keyMap[e.key]) {
      e.preventDefault();
      move(keyMap[e.key][0], keyMap[e.key][1], e.shiftKey, mod);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      move(0, e.shiftKey ? -1 : 1);
      return;
    }
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      setEdit({ r: sel.r, c: sel.c, value: raw(sel.r, sel.c), from: 'cell' });
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      clearRange();
      return;
    }
    if (e.key === 'Escape') {
      setSel((s) => ({ ...s, ar: s.r, ac: s.c }));
      return;
    }
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      toggleFmt('b');
      return;
    }
    if (mod && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      toggleFmt('i');
      return;
    }
    if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setSel({ r: view[view.length - 1] ?? 0, c: cols - 1, ar: view[0] ?? 0, ac: 0 });
      return;
    }
    // Printable characters fall through to the textarea's input event (onImeInput).
  };
  const onImeInput = (e: FormEvent<HTMLTextAreaElement>) => {
    const v = e.currentTarget.value.replace(/\n/g, '');
    e.currentTarget.value = '';
    if (!edit && v) setEdit({ r: sel.r, c: sel.c, value: v, from: 'cell' });
  };

  // Clipboard (TSV, compatible with Excel / Google Sheets)
  const onCopy = (e: ClipboardEvent<HTMLElement>, cut = false) => {
    if (edit) return;
    e.preventDefault();
    const lines = rangeRows().map((r) => {
      const vals: string[] = [];
      for (let c = range.c1; c <= range.c2; c++) vals.push(raw(r, c));
      return vals.join('\t');
    });
    e.clipboardData.setData('text/plain', lines.join('\n'));
    if (cut) clearRange();
  };
  const onPaste = (e: ClipboardEvent<HTMLElement>) => {
    if (edit) return;
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
    const startVi = viewIndex.get(sel.r) ?? 0;
    const ch: Change[] = [];
    lines.forEach((line, i) => {
      const r = view[startVi + i] ?? (viewActive ? null : sel.r + i);
      if (r === null || r === undefined || r >= 5000) return;
      line.split('\t').forEach((v, j) => {
        const c = sel.c + j;
        if (c < 200) ch.push({ r, c, v });
      });
    });
    apply(ch);
    const lastR = view[startVi + lines.length - 1] ?? sel.r + lines.length - 1;
    setSel({ r: sel.r, c: sel.c, ar: lastR, ac: sel.c + Math.max(...lines.map((l) => l.split('\t').length)) - 1 });
  };

  // Mouse selection
  const dragging = useRef(false);
  useEffect(() => {
    const up = () => (dragging.current = false);
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, []);

  // Virtual rows
  const [viewport, setViewport] = useState({ top: 0, height: 600 });
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => setViewport({ top: el.scrollTop, height: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);
  const overscan = 8;
  const pinnedHead = headerRow ? 1 : 0;
  const first = Math.max(pinnedHead, Math.floor(viewport.top / ROW_H) - overscan);
  const last = Math.min(view.length, Math.ceil((viewport.top + viewport.height) / ROW_H) + overscan);
  const visible = view.slice(first, last);

  // Realtime: others' edits and cursors
  const [cursors, setCursors] = useState<Record<string, { r: number; c: number; at: number }>>({});
  useEffect(
    () =>
      onRealtime<RealtimeChange>('change', async (ch) => {
        if (ch.entity !== 'sheet' || ch.id !== sheet.id || ch.origin === CLIENT_ID) return;
        const d = ch.data as { cells?: { r: number; c: number; v: string; f: CellFormat | null }[]; structure?: string; meta?: boolean } | undefined;
        if (d?.cells) {
          let maxR = 0;
          let maxC = 0;
          for (const c of d.cells) {
            const key = k(c.r, c.c);
            if (pending.current.has(key)) continue; // our unsent edit wins locally until flushed
            if (c.v === '' && !c.f) cells.current.delete(key);
            else cells.current.set(key, { v: c.v, f: c.f });
            maxR = Math.max(maxR, c.r);
            maxC = Math.max(maxC, c.c);
          }
          setRows((n) => Math.max(n, maxR + 1));
          setCols((n) => Math.max(n, maxC + 1));
          bump();
        } else if (d?.structure || d?.meta) {
          await flush();
          const fresh = await onReload();
          if (fresh) load(fresh);
        }
      }),
    [sheet.id, flush, onReload, load],
  );
  useEffect(
    () =>
      onRealtime<{ sheetId: string; r: number; c: number; user_id: string; origin: string }>('cursor', (d) => {
        if (d.sheetId !== sheet.id || d.origin === CLIENT_ID || d.user_id === user.id) return;
        setCursors((cur) => ({ ...cur, [d.user_id]: { r: d.r, c: d.c, at: Date.now() } }));
      }),
    [sheet.id, user.id],
  );
  useEffect(() => {
    const t = setTimeout(() => http.post('/realtime/cursor', { sheetId: sheet.id, r: sel.r, c: sel.c }).catch(() => {}), 120);
    return () => clearTimeout(t);
  }, [sel.r, sel.c, sheet.id]);
  const here = new Set(presence.filter((p) => p.path === `/sheets/${sheet.id}`).map((p) => p.user_id));
  const remoteAt = new Map<string, { color: string; name: string }>();
  for (const [uid, pos] of Object.entries(cursors)) {
    if (!here.has(uid)) continue;
    const u = users.get(uid);
    remoteAt.set(k(pos.r, pos.c), { color: u?.color ?? '#888', name: u?.name.split(' ')[0] ?? '' });
  }

  // Structure ops
  const structure = async (op: 'insert_row' | 'delete_row' | 'insert_col' | 'delete_col', index: number, count = 1) => {
    await flush();
    try {
      const s = await http.post<Sheet>(`/sheets/${sheet.id}/structure`, { op, index, count });
      qc.setQueryData(['sheet', sheet.id], s);
      load(s);
      undoStack.current = [];
      redoStack.current = [];
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  // Column resize
  const startResize = (c: number, startX: number) => {
    const startW = colW(c);
    let w = startW;
    const onMove = (e: MouseEvent) => {
      w = Math.max(40, Math.min(800, startW + e.clientX - startX));
      setWidths((cur) => ({ ...cur, [c]: w }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setWidths((cur) => {
        void saveMeta({ col_widths: { ...cur, [c]: w } });
        return cur;
      });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Menus
  const [menu, setMenu] = useState<{ kind: 'col' | 'row'; index: number; anchor: HTMLElement } | null>(null);
  const [filterFor, setFilterFor] = useState<number | null>(null);
  const [filterText, setFilterText] = useState('');
  const menuItems: MenuEntry[] = !menu
    ? []
    : menu.kind === 'col'
      ? [
          { label: 'Trier de A à Z', icon: ArrowDownAZ, onSelect: () => setSort({ c: menu.index, dir: 1 }) },
          { label: 'Trier de Z à A', icon: ArrowUpZA, onSelect: () => setSort({ c: menu.index, dir: -1 }) },
          {
            label: 'Filtrer…',
            icon: Filter,
            onSelect: () => {
              setFilterText(filters[menu.index] ?? '');
              setFilterFor(menu.index);
            },
          },
          'sep',
          { label: 'Insérer une colonne à gauche', icon: Plus, onSelect: () => structure('insert_col', menu.index) },
          { label: 'Insérer une colonne à droite', icon: Plus, onSelect: () => structure('insert_col', menu.index + 1) },
          { label: 'Supprimer la colonne', icon: Trash2, danger: true, onSelect: () => structure('delete_col', menu.index) },
        ]
      : [
          { label: 'Insérer une ligne au-dessus', icon: Plus, onSelect: () => structure('insert_row', menu.index) },
          { label: 'Insérer une ligne en dessous', icon: Plus, onSelect: () => structure('insert_row', menu.index + 1) },
          { label: 'Supprimer la ligne', icon: Trash2, danger: true, onSelect: () => structure('delete_row', menu.index) },
        ];

  // Selection stats
  const stats = useMemo(() => {
    const nums: number[] = [];
    let count = 0;
    const size = (range.v2 - range.v1 + 1) * (range.c2 - range.c1 + 1);
    if (size < 2 || size > 50000) return null;
    for (const r of view.slice(range.v1, range.v2 + 1))
      for (let c = range.c1; c <= range.c2; c++) {
        if (!raw(r, c)) continue;
        count++;
        const v = ev.value(r, c);
        if (typeof v === 'number') nums.push(v);
      }
    if (!count) return null;
    const sum = nums.reduce((s, x) => s + x, 0);
    return { count, sum, avg: nums.length ? sum / nums.length : null, nums: nums.length };
  }, [range, view, ev]); // eslint-disable-line react-hooks/exhaustive-deps
  const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });

  const activeRaw = edit && edit.r === sel.r && edit.c === sel.c ? edit.value : raw(sel.r, sel.c);
  const hint = activeRaw.startsWith('=') ? FUNCTION_LIST.filter((f) => activeRaw.toUpperCase().includes(`${f}(`)).slice(0, 1)[0] : null;

  // Render
  const renderRow = (r: number, vi: number, pinned = false) => (
    <tr key={r} className={pinned ? 'is-header-row' : undefined} style={{ height: ROW_H }}>
      <th
        className={`row-h ${vi >= range.v1 && vi <= range.v2 ? 'is-sel' : ''}`}
        onMouseDown={(e) => {
          e.preventDefault();
          if (TOUCH) {
            // Second tap on a selected row opens its menu (no right-click on phones).
            const whole = sel.r === r && sel.ar === r && sel.ac === 0 && sel.c === cols - 1;
            if (whole) {
              setMenu({ kind: 'row', index: r, anchor: e.currentTarget });
              return;
            }
          }
          setSel({ r, c: cols - 1, ar: r, ac: 0 });
          gridFocus();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ kind: 'row', index: r, anchor: e.currentTarget });
        }}
        title="Clic droit : insérer ou supprimer"
      >
        {r + 1}
      </th>
      {Array.from({ length: cols }, (_, c) => {
        const key = k(r, c);
        const cell = cells.current.get(key);
        const rv = cell?.v ?? '';
        const isActive = sel.r === r && sel.c === c;
        const editing = edit && edit.from === 'cell' && edit.r === r && edit.c === c;
        const disp = rv ? displayCell(rv, ev.value(r, c), cell?.f) : null;
        const remote = remoteAt.get(key);
        const f = cell?.f;
        return (
          <td
            key={c}
            data-r={r}
            data-c={c}
            className={[
              inRange(vi, c) && !isActive ? 'in-range' : '',
              isActive ? 'is-active' : '',
              disp?.error ? 'is-error' : '',
              disp ? `al-${disp.align}` : '',
              f?.b ? 'is-bold' : '',
              f?.i ? 'is-italic' : '',
            ].join(' ')}
            style={{
              ...(f?.bg ? { background: f.bg, color: '#1c1640' } : null),
              ...(remote ? { boxShadow: `inset 0 0 0 2px ${remote.color}` } : null),
            }}
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse') return;
              lastTouch.current = Date.now();
              tapStart.current = { x: e.clientX, y: e.clientY, r, c };
            }}
            onPointerUp={(e) => {
              if (e.pointerType === 'mouse') return;
              lastTouch.current = Date.now();
              const s = tapStart.current;
              tapStart.current = null;
              // A scroll gesture ends in pointercancel; this only runs for real taps.
              if (!s || s.r !== r || s.c !== c || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10 || editing) return;
              onCellTap(r, c);
            }}
            onMouseDown={(e) => {
              if (Date.now() - lastTouch.current < 800) return; // compatibility event after a tap
              if (editing) return;
              if (edit) commit(edit.value);
              e.preventDefault();
              dragging.current = true;
              if (e.shiftKey) setSel((s) => ({ ...s, r, c }));
              else setSel({ r, c, ar: r, ac: c });
              gridFocus();
            }}
            onMouseEnter={() => {
              if (dragging.current) setSel((s) => ({ ...s, r, c }));
            }}
            onDoubleClick={() => {
              if (!editing) setEdit({ r, c, value: rv, from: 'cell' });
            }}
          >
            {editing ? (
              <input
                className="cell-input"
                enterKeyHint={TOUCH ? 'next' : undefined}
                autoCapitalize="off"
                autoCorrect="off"
                ref={(el) => {
                  if (el && !el.dataset.ready) {
                    el.dataset.ready = '1';
                    el.focus();
                    el.setSelectionRange(el.value.length, el.value.length);
                  }
                }}
                value={edit.value}
                onChange={(e) => setEdit({ ...edit, value: e.target.value })}
                onBlur={() => edit && commit(edit.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commit(edit.value, [e.shiftKey ? -1 : 1, 0]);
                  } else if (e.key === 'Tab') {
                    e.preventDefault();
                    commit(edit.value, [0, e.shiftKey ? -1 : 1]);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setEdit(null);
                    gridFocus();
                  } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !edit.value.startsWith('=')) {
                    e.preventDefault();
                    commit(edit.value, [e.key === 'ArrowDown' ? 1 : -1, 0]);
                  }
                }}
              />
            ) : (
              <span className="cell-text">{disp?.text}</span>
            )}
            {remote && !editing && (
              <span className="cell-cursor-tag" style={{ background: remote.color }}>
                {remote.name}
              </span>
            )}
          </td>
        );
      })}
    </tr>
  );

  return (
    <div className="sheet" style={{ ['--row-h' as string]: `${ROW_H}px` }}>
      <div className="sheet-toolbar" role="toolbar" aria-label="Mise en forme">
        <button type="button" className="icon-btn" onClick={undo} aria-label="Annuler" title="Annuler (Ctrl+Z)">
          <Undo2 aria-hidden />
        </button>
        <button type="button" className="icon-btn" onClick={redo} aria-label="Rétablir" title="Rétablir (Ctrl+Y)">
          <Redo2 aria-hidden />
        </button>
        <span className="divider-v" />
        <button type="button" className={`icon-btn ${activeFmt.b ? 'is-on' : ''}`} onClick={() => toggleFmt('b')} aria-label="Gras" title="Gras (Ctrl+B)">
          <Bold aria-hidden />
        </button>
        <button type="button" className={`icon-btn ${activeFmt.i ? 'is-on' : ''}`} onClick={() => toggleFmt('i')} aria-label="Italique" title="Italique (Ctrl+I)">
          <Italic aria-hidden />
        </button>
        <span className="divider-v" />
        {(
          [
            ['l', AlignLeft, 'Aligner à gauche'],
            ['c', AlignCenter, 'Centrer'],
            ['r', AlignRight, 'Aligner à droite'],
          ] as const
        ).map(([a, Icon, label]) => (
          <button key={a} type="button" className={`icon-btn ${activeFmt.a === a ? 'is-on' : ''}`} onClick={() => formatRange((f) => ({ ...f, a: f.a === a ? undefined : a }))} aria-label={label} title={label}>
            <Icon aria-hidden />
          </button>
        ))}
        <span className="divider-v" />
        <select
          className="select select-sm"
          style={{ width: 128 }}
          value={activeFmt.n ?? 'auto'}
          onChange={(e) => formatRange((f) => ({ ...f, n: e.target.value as CellFormat['n'] }))}
          aria-label="Format des nombres"
        >
          <option value="auto">Automatique</option>
          <option value="number">Nombre</option>
          <option value="currency">Monétaire €</option>
          <option value="percent">Pourcentage</option>
          <option value="date">Date</option>
          <option value="text">Texte brut</option>
        </select>
        <FillMenu onPick={(bg) => formatRange((f) => ({ ...f, bg: bg ?? undefined }))} />
        <span className="grow" />
        {viewActive && (
          <span className="row gap-2">
            {sort && (
              <span className="pill accent">
                Tri {colName(sort.c)} {sort.dir === 1 ? 'A→Z' : 'Z→A'}
                <button type="button" onClick={() => setSort(null)} aria-label="Retirer le tri" className="row">
                  <X size={12} />
                </button>
              </span>
            )}
            {Object.entries(filters)
              .filter(([, q]) => q.trim())
              .map(([c, q]) => (
                <span key={c} className="pill accent">
                  {colName(Number(c))} contient « {q} »
                  <button type="button" onClick={() => setFilters((f) => ({ ...f, [c]: '' }))} aria-label="Retirer le filtre" className="row">
                    <X size={12} />
                  </button>
                </span>
              ))}
            <button type="button" className="icon-btn" title="Réinitialiser la vue" aria-label="Réinitialiser la vue" onClick={() => { setSort(null); setFilters({}); }}>
              <FilterX aria-hidden />
            </button>
          </span>
        )}
        <button
          type="button"
          className={`btn btn-ghost btn-sm ${headerRow ? 'is-active' : ''}`}
          onClick={() => {
            setHeaderRow(!headerRow);
            void saveMeta({ header_row: !headerRow });
          }}
          title="La première ligne reste visible et n'est pas triée"
        >
          <Rows3 aria-hidden /> <span className="hide-sm">Ligne d'en-tête</span>
        </button>
      </div>

      <div className="formula-bar">
        <span className="name-box mono">{range.v1 !== range.v2 || range.c1 !== range.c2 ? `${cellName(view[range.v1] ?? 0, range.c1)}:${cellName(view[range.v2] ?? 0, range.c2)}` : cellName(sel.r, sel.c)}</span>
        <span className="fx" aria-hidden>
          fx
        </span>
        <input
          className="formula-input mono"
          value={activeRaw}
          placeholder="Valeur ou formule, ex. =SOMME(B2:B10)"
          onFocus={() => setEdit({ r: sel.r, c: sel.c, value: raw(sel.r, sel.c), from: 'bar' })}
          onChange={(e) => setEdit({ r: sel.r, c: sel.c, value: e.target.value, from: 'bar' })}
          onBlur={() => edit?.from === 'bar' && commit(edit.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit(edit?.value ?? activeRaw, [1, 0]);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEdit(null);
              gridFocus();
            }
          }}
          aria-label="Barre de formule"
        />
        {hint && <span className="fx-hint">{hint}</span>}
      </div>

      <div
        ref={scroller}
        className="sheet-scroll"
        aria-label="Grille du tableur"
        role="grid"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) gridFocus();
        }}
      >
        <textarea
          ref={ime}
          className="sheet-ime"
          aria-label="Saisie dans la cellule active"
          autoFocus={!TOUCH}
          tabIndex={TOUCH ? -1 : undefined}
          onKeyDown={onGridKey}
          onInput={onImeInput}
          onCopy={(e) => onCopy(e)}
          onCut={(e) => onCopy(e, true)}
          onPaste={onPaste}
          spellCheck={false}
          autoComplete="off"
          style={{ top: HEAD_H + (viewIndex.get(sel.r) ?? 0) * ROW_H, left: ROWNUM_W + (colLeft[sel.c] ?? 0) }}
        />
        <table className="sheet-table" style={{ width: totalW }}>
          <colgroup>
            <col style={{ width: ROWNUM_W }} />
            {Array.from({ length: cols }, (_, c) => (
              <col key={c} style={{ width: colW(c) }} />
            ))}
          </colgroup>
          <thead>
            <tr style={{ height: HEAD_H }}>
              <th
                className="corner"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setSel({ r: view[view.length - 1] ?? 0, c: cols - 1, ar: view[0] ?? 0, ac: 0 });
                  gridFocus();
                }}
              />
              {Array.from({ length: cols }, (_, c) => (
                <th
                  key={c}
                  className={`col-h ${c >= range.c1 && c <= range.c2 ? 'is-sel' : ''} ${sort?.c === c || filters[c]?.trim() ? 'is-viewed' : ''}`}
                  onMouseDown={(e) => {
                    if ((e.target as HTMLElement).closest('.col-resize, .col-menu')) return;
                    e.preventDefault();
                    setSel({ r: view[view.length - 1] ?? 0, c, ar: view[0] ?? 0, ac: c });
                    gridFocus();
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({ kind: 'col', index: c, anchor: e.currentTarget });
                  }}
                >
                  <span>{colName(c)}</span>
                  <button
                    type="button"
                    className="col-menu"
                    aria-label={`Options de la colonne ${colName(c)}`}
                    onClick={(e) => setMenu({ kind: 'col', index: c, anchor: e.currentTarget.parentElement as HTMLElement })}
                  >
                    <ChevronDown aria-hidden />
                  </button>
                  <span
                    className="col-resize"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      startResize(c, e.clientX);
                    }}
                    onDoubleClick={() => {
                      setWidths((w) => ({ ...w, [c]: DEFAULT_W }));
                      void saveMeta({ col_widths: { ...widths, [c]: DEFAULT_W } });
                    }}
                    aria-hidden
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {headerRow && view.length > 0 && renderRow(view[0], 0, true)}
            {first > pinnedHead && <tr style={{ height: (first - pinnedHead) * ROW_H }} aria-hidden />}
            {visible.map((r, i) => renderRow(r, first + i))}
            {last < view.length && <tr style={{ height: (view.length - last) * ROW_H }} aria-hidden />}
          </tbody>
        </table>
        <div className="sheet-more" style={{ width: totalW }}>
          <Button
            size="sm"
            variant="ghost"
            icon={Plus}
            onClick={() => {
              const n = Math.min(5000, rows + 50);
              setRows(n);
              void saveMeta({ row_count: n });
            }}
          >
            Ajouter 50 lignes
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={Plus}
            onClick={() => {
              const n = Math.min(200, cols + 1);
              setCols(n);
              void saveMeta({ col_count: n });
            }}
          >
            Ajouter une colonne
          </Button>
          {viewActive && <span className="subtle small">{view.length - pinnedHead} ligne(s) affichée(s) sur {rows - pinnedHead}</span>}
        </div>
      </div>

      <div className="sheet-status">
        {stats ? (
          <>
            {stats.nums > 0 && (
              <>
                <span>
                  Somme <strong>{nf.format(stats.sum)}</strong>
                </span>
                {stats.avg !== null && (
                  <span>
                    Moyenne <strong>{nf.format(stats.avg)}</strong>
                  </span>
                )}
              </>
            )}
            <span>
              Nb <strong>{stats.count}</strong>
            </span>
          </>
        ) : (
          <span className="subtle truncate">
            {TOUCH ? 'Touchez une cellule, puis touchez-la à nouveau pour la modifier' : 'Tapez « = » pour une formule · Ctrl+C / Ctrl+V depuis Excel ou Google Sheets'}
          </span>
        )}
      </div>

      <Popover anchor={menu?.anchor ?? null} open={!!menu} onClose={() => setMenu(null)}>
        <div role="menu">
          {menuItems.map((m, i) => {
            if (m === 'sep') return <div key={i} className="menu-sep" />;
            if (!m || typeof m !== 'object' || !('label' in m)) return null;
            const Icon = m.icon;
            return (
              <button
                key={i}
                type="button"
                className={`menu-item ${m.danger ? 'danger' : ''}`}
                onClick={() => {
                  setMenu(null);
                  m.onSelect();
                }}
              >
                {Icon && <Icon aria-hidden />}
                {m.label}
              </button>
            );
          })}
        </div>
      </Popover>

      <Dialog
        open={filterFor !== null}
        onClose={() => setFilterFor(null)}
        size="sm"
        title={filterFor !== null ? `Filtrer la colonne ${colName(filterFor)}` : ''}
        description="Affiche uniquement les lignes dont la cellule contient ce texte. Le filtre ne modifie pas les données."
        footer={
          <>
            <Button variant="ghost" onClick={() => { if (filterFor !== null) setFilters((f) => ({ ...f, [filterFor]: '' })); setFilterFor(null); }}>
              Retirer
            </Button>
            <Button variant="primary" onClick={() => { if (filterFor !== null) setFilters((f) => ({ ...f, [filterFor]: filterText })); setFilterFor(null); }}>
              Appliquer
            </Button>
          </>
        }
      >
        <div className="dialog-body">
          <input
            className="input"
            autoFocus
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Contient…"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filterFor !== null) {
                setFilters((f) => ({ ...f, [filterFor]: filterText }));
                setFilterFor(null);
              }
            }}
          />
        </div>
      </Dialog>
    </div>
  );
}

function FillMenu({ onPick }: { onPick: (bg: string | null) => void }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={setAnchor} type="button" className="icon-btn" aria-label="Couleur de fond" title="Couleur de fond" onClick={() => setOpen((o) => !o)}>
        <PaintBucket aria-hidden />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)}>
        <div className="fill-grid">
          {FILLS.map((c) => (
            <button
              key={c}
              type="button"
              className="color-dot"
              style={{ background: c }}
              aria-label={`Fond ${c}`}
              onClick={() => {
                onPick(c);
                setOpen(false);
              }}
            />
          ))}
          <button
            type="button"
            className="icon-btn sm"
            aria-label="Sans fond"
            title="Sans fond"
            onClick={() => {
              onPick(null);
              setOpen(false);
            }}
          >
            <X aria-hidden />
          </button>
        </div>
      </Popover>
    </>
  );
}
