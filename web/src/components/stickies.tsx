import { useQueryClient } from '@tanstack/react-query';
import { Check, MoreHorizontal, Plus, StickyNote, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { toast } from 'sonner';
import { STICKY_COLORS, type StickyColor } from '../../../shared/schemas.ts';
import type { Sticky, StickyItem } from '../../../shared/types.ts';
import { http } from '../lib/api.ts';
import { useAction, useStickies } from '../lib/queries.ts';
import { Button } from './ui/button.tsx';
import { EmptyState, Skeleton } from './ui/display.tsx';
import { Menu, useConfirm } from './ui/overlay.tsx';

const COLOR_LABEL: Record<StickyColor, string> = {
  yellow: 'Jaune',
  pink: 'Rose',
  blue: 'Bleu',
  green: 'Vert',
  violet: 'Violet',
};

const SWATCH = Object.fromEntries(
  STICKY_COLORS.map((c) => [c, () => <span className={`sticky-swatch sticky-${c}`} aria-hidden />]),
) as Record<StickyColor, () => ReactElement>;

type Draft = Pick<Sticky, 'title' | 'color' | 'items'>;
const itemId = () => Math.random().toString(36).slice(2, 10);

/** Creates a post-it, cycling through the colours so neighbours differ. */
export function useNewSticky(onCreated?: (s: Sticky) => void) {
  const { data } = useStickies();
  return useAction(
    () => {
      const color = STICKY_COLORS[(data?.length ?? 0) % STICKY_COLORS.length];
      return http.post<Sticky>('/stickies', { color });
    },
    { onSuccess: (s) => onCreated?.(s) },
  );
}

/** `focus` names a post-it just created elsewhere, so its first line gets the cursor. */
export function StickyBoard({ limit, focus }: { limit?: number; focus?: string | null }) {
  const { data, isLoading } = useStickies();
  const [fresh, setFresh] = useState<string | null>(null);
  const create = useNewSticky((s) => setFresh(s.id));

  if (isLoading) {
    return (
      <div className="sticky-board">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} h={180} r={14} />
        ))}
      </div>
    );
  }
  const stickies = data ?? [];
  if (!stickies.length) {
    return (
      <EmptyState
        icon={StickyNote}
        title="Aucun post-it"
        text="Notez quelques petites tâches et cochez-les quand elles sont faites."
        actions={
          <Button variant="primary" size="sm" icon={Plus} loading={create.isPending} onClick={() => create.mutate(undefined)}>
            Nouveau post-it
          </Button>
        }
      />
    );
  }
  const shown = limit ? stickies.slice(0, limit) : stickies;
  return (
    <div className="sticky-board">
      {shown.map((s) => (
        <StickyCard key={s.id} sticky={s} autoFocus={s.id === fresh || s.id === focus} />
      ))}
    </div>
  );
}

function StickyCard({ sticky, autoFocus }: { sticky: Sticky; autoFocus?: boolean }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [draft, setDraft] = useState<Draft>(sticky);
  const draftRef = useRef<Draft>(sticky);
  const pending = useRef<Partial<Draft>>({});
  const timer = useRef<number | undefined>(undefined);
  const editing = useRef(false);
  const [focusId, setFocusId] = useState<string | null>(autoFocus ? 'new' : null);
  const inputs = useRef(new Map<string, HTMLInputElement>());

  // Follow changes made elsewhere, unless this card is being edited here.
  useEffect(() => {
    if (editing.current || Object.keys(pending.current).length) return;
    draftRef.current = sticky;
    setDraft(sticky);
  }, [sticky]);

  useEffect(() => {
    if (!focusId) return;
    const el = inputs.current.get(focusId);
    if (el) {
      el.focus();
      if (focusId !== 'new' && focusId !== 'title') el.setSelectionRange(el.value.length, el.value.length);
    }
    setFocusId(null);
  }, [focusId, draft.items.length]);

  const flush = async () => {
    window.clearTimeout(timer.current);
    const body = pending.current;
    if (!Object.keys(body).length) return;
    pending.current = {};
    try {
      const saved = await http.patch<Sticky>(`/stickies/${sticky.id}`, body);
      qc.setQueryData<Sticky[]>(['stickies'], (list) => list?.map((s) => (s.id === saved.id ? saved : s)));
    } catch {
      toast.error("Le post-it n'a pas pu être enregistré");
      qc.invalidateQueries({ queryKey: ['stickies'] });
    }
  };
  // Typing waits for a pause; ticking a box, recolouring or removing saves at once.
  const change = (patch: Partial<Draft>, delay = 600) => {
    draftRef.current = { ...draftRef.current, ...patch };
    setDraft(draftRef.current);
    pending.current = { ...pending.current, ...patch };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, delay);
  };
  useEffect(() => () => void flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const items = draft.items;
  const setItems = (next: StickyItem[], delay?: number) => change({ items: next }, delay);
  const remove = useAction(() => http.del(`/stickies/${sticky.id}`));

  const addItem = (text: string, after?: number) => {
    const item = { id: itemId(), text, done: false };
    const next = [...items];
    next.splice(after === undefined ? next.length : after + 1, 0, item);
    setItems(next);
    return item.id;
  };
  const onItemKey = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    const item = items[i];
    if (e.key === 'Enter') {
      e.preventDefault();
      setFocusId(addItem('', i));
    } else if (e.key === 'Backspace' && item.text === '') {
      e.preventDefault();
      setItems(items.filter((x) => x.id !== item.id), 0);
      setFocusId(items[i - 1]?.id ?? 'new');
    } else if (e.key === 'ArrowUp' && i > 0) {
      e.preventDefault();
      setFocusId(items[i - 1].id);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusId(items[i + 1]?.id ?? 'new');
    }
  };
  const onNewKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const value = e.currentTarget.value.trim();
    if (e.key === 'Enter' && value) {
      e.preventDefault();
      addItem(value);
      e.currentTarget.value = '';
    } else if ((e.key === 'ArrowUp' || e.key === 'Backspace') && !e.currentTarget.value && items.length) {
      e.preventDefault();
      setFocusId(items[items.length - 1].id);
    }
  };

  const done = items.filter((x) => x.done).length;
  const allDone = items.length > 0 && done === items.length;

  const onDelete = async () => {
    const ok =
      items.some((x) => x.text && !x.done) ?
        await confirm({
          title: 'Supprimer ce post-it ?',
          message: 'Il contient encore des tâches à faire.',
          confirmLabel: 'Supprimer',
          danger: true,
        })
      : true;
    if (ok) {
      window.clearTimeout(timer.current);
      pending.current = {};
      remove.mutate(undefined);
    }
  };

  return (
    <article
      className={`sticky sticky-${draft.color} ${allDone ? 'is-done' : ''}`}
      onFocus={() => (editing.current = true)}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        editing.current = false;
        // Drop empty lines once the card is left, then save straight away.
        const kept = draftRef.current.items.filter((x) => x.text.trim());
        if (kept.length !== draftRef.current.items.length) change({ items: kept }, 0);
        else void flush();
      }}
    >
      <header className="sticky-head">
        <input
          ref={(el) => void (el ? inputs.current.set('title', el) : inputs.current.delete('title'))}
          className="sticky-title"
          value={draft.title}
          placeholder="Titre"
          maxLength={80}
          aria-label="Titre du post-it"
          onChange={(e) => change({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              setFocusId(items[0]?.id ?? 'new');
            }
          }}
        />
        <Menu
          align="end"
          width={210}
          trigger={(p) => (
            <button type="button" className="sticky-menu" aria-label="Options du post-it" title="Options" {...p}>
              <MoreHorizontal aria-hidden />
            </button>
          )}
          items={[
            { section: 'Couleur' },
            ...STICKY_COLORS.map((c) => ({
              label: COLOR_LABEL[c],
              icon: SWATCH[c],
              checked: draft.color === c,
              onSelect: () => change({ color: c }, 0),
            })),
            'sep',
            {
              label: 'Retirer les tâches faites',
              icon: Check,
              disabled: done === 0,
              onSelect: () => setItems(items.filter((x) => !x.done), 0),
            },
            { label: 'Supprimer le post-it', icon: Trash2, danger: true, onSelect: onDelete },
          ]}
        />
      </header>

      <ul className="sticky-items">
        {items.map((item, i) => (
          <li key={item.id} className={`sticky-item ${item.done ? 'done' : ''}`}>
            <input
              type="checkbox"
              className="sticky-check"
              checked={item.done}
              aria-label={item.done ? `Marquer « ${item.text} » à faire` : `Marquer « ${item.text} » comme faite`}
              onChange={(e) => setItems(items.map((x) => (x.id === item.id ? { ...x, done: e.target.checked } : x)), 0)}
            />
            <input
              ref={(el) => void (el ? inputs.current.set(item.id, el) : inputs.current.delete(item.id))}
              className="sticky-text"
              value={item.text}
              maxLength={200}
              aria-label="Tâche"
              onChange={(e) => setItems(items.map((x) => (x.id === item.id ? { ...x, text: e.target.value } : x)))}
              onKeyDown={(e) => onItemKey(e, i)}
            />
            <button
              type="button"
              className="sticky-remove"
              aria-label="Retirer la tâche"
              title="Retirer"
              tabIndex={-1}
              onClick={() => setItems(items.filter((x) => x.id !== item.id), 0)}
            >
              <X aria-hidden />
            </button>
          </li>
        ))}
        <li className="sticky-item sticky-new">
          <Plus aria-hidden />
          <input
            ref={(el) => void (el ? inputs.current.set('new', el) : inputs.current.delete('new'))}
            className="sticky-text"
            placeholder="Ajouter une tâche"
            maxLength={200}
            aria-label="Nouvelle tâche"
            onKeyDown={onNewKey}
          />
        </li>
      </ul>

      {items.length > 0 && (
        <footer className="sticky-foot">
          <span className="sticky-progress" aria-hidden>
            <span style={{ width: `${(done / items.length) * 100}%` }} />
          </span>
          <span>{allDone ? 'Tout est fait' : `${done} / ${items.length} faites`}</span>
        </footer>
      )}
    </article>
  );
}
