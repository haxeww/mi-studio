import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  CheckSquare,
  CloudOff,
  Heading,
  List,
  Loader2,
  MoreHorizontal,
  NotebookPen,
  Pilcrow,
  Pin,
  PinOff,
  Plus,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import type { NoteBlock } from '../../../shared/schemas.ts';
import type { Note, NoteSummary, RealtimeChange } from '../../../shared/types.ts';
import { CategoryPicker, ClientPicker, PageHeader, ProjectPicker, UserAvatar, UserName } from '../components/common.tsx';
import { BlockEditor } from '../components/BlockEditor.tsx';
import { useCreate } from '../components/create.tsx';
import { usePresenceLabel } from '../components/layout/AppShell.tsx';
import { Button } from '../components/ui/button.tsx';
import { Avatar, EmptyState, Skeleton } from '../components/ui/display.tsx';
import { SearchInput } from '../components/ui/form.tsx';
import { Menu, useConfirm } from '../components/ui/overlay.tsx';
import { ApiError, CLIENT_ID, http } from '../lib/api.ts';
import { relative } from '../lib/format.ts';
import { blockId, mergeBlocks, mergeText, sameBlocks } from '../lib/note-merge.ts';
import { useAction, useCategories, useNote, useNotes, useUserMap } from '../lib/queries.ts';
import { invalidateAll, onRealtime, usePresence } from '../lib/realtime.ts';
import { matches } from '../lib/table.ts';
import { useAuth } from '../lib/auth.tsx';

export default function Notes() {
  const { id } = useParams();
  const { data: notes, isLoading } = useNotes();
  const { data: categories } = useCategories('note');
  const create = useCreate();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<string>('all');

  const visible = (notes ?? []).filter(
    (n) =>
      (filter === 'all' || (filter === 'pinned' ? n.pinned : n.category_id === filter)) &&
      matches(q, n.title, n.excerpt, n.client_name, n.project_name),
  );
  const pinned = visible.filter((n) => n.pinned);
  const others = visible.filter((n) => !n.pinned);

  return (
    <>
      <PageHeader
        title={
          <>
            <NotebookPen aria-hidden /> Notes
          </>
        }
        actions={
          <Button variant="primary" size="sm" icon={Plus} onClick={() => create.newNote()}>
            Nouvelle note
          </Button>
        }
      />
      <div className={`notes ${id ? 'has-note' : ''}`}>
        <aside className="notes-list">
          <div className="notes-list-head">
            <SearchInput value={q} onChange={setQ} placeholder="Rechercher dans les notes…" size="sm" />
            <div className="chips" style={{ marginTop: 10 }}>
              <button type="button" className="chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
                Toutes
              </button>
              <button type="button" className="chip" aria-pressed={filter === 'pinned'} onClick={() => setFilter('pinned')}>
                <Pin aria-hidden /> Épinglées
              </button>
              {categories.map((c) => (
                <button key={c.id} type="button" className="chip" aria-pressed={filter === c.id} onClick={() => setFilter(filter === c.id ? 'all' : c.id)}>
                  <span className="swatch" style={{ width: 8, height: 8, borderRadius: 3, background: c.color }} aria-hidden />
                  {c.name}
                </button>
              ))}
            </div>
          </div>
          <div className="notes-scroll">
            {isLoading && (
              <div className="col gap-3" style={{ padding: 16 }}>
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} h={58} r={10} />
                ))}
              </div>
            )}
            {notes && visible.length === 0 && (
              <EmptyState compact icon={NotebookPen} title={notes.length ? 'Aucune note ne correspond' : 'Aucune note'} text={notes.length ? undefined : 'Un espace commun pour vos idées, comptes rendus et checklists.'} />
            )}
            {pinned.length > 0 && <div className="notes-group">Épinglées</div>}
            {pinned.map((n) => (
              <NoteItem key={n.id} note={n} active={n.id === id} />
            ))}
            {pinned.length > 0 && others.length > 0 && <div className="notes-group">Récentes</div>}
            {others.map((n) => (
              <NoteItem key={n.id} note={n} active={n.id === id} />
            ))}
          </div>
        </aside>
        <section className="notes-editor">
          {id ? (
            <NoteEditorLoader id={id} />
          ) : (
            <EmptyState
              icon={NotebookPen}
              title="Bloc-notes partagé"
              text="Sélectionnez une note ou créez-en une. Les modifications de chacun apparaissent en direct."
              actions={
                <Button icon={Plus} onClick={() => create.newNote()}>
                  Nouvelle note
                </Button>
              }
            />
          )}
        </section>
      </div>
    </>
  );
}

function NoteItem({ note: n, active }: { note: NoteSummary; active: boolean }) {
  const { data: categories } = useCategories('note');
  const cat = categories.find((c) => c.id === n.category_id);
  return (
    <Link to={`/notes/${n.id}`} className={`note-item ${active ? 'active' : ''}`}>
      <div className="row gap-2">
        <span className="note-item-title truncate grow">{n.title || 'Sans titre'}</span>
        {n.pinned && <Pin size={12} className="subtle shrink-0" aria-label="Épinglée" />}
      </div>
      <div className="note-item-excerpt clamp-2">{n.excerpt || <span className="faint">Note vide</span>}</div>
      <div className="note-item-meta">
        {cat && (
          <span className="row gap-1">
            <span className="swatch" style={{ width: 7, height: 7, borderRadius: 2, background: cat.color }} aria-hidden />
            {cat.name}
          </span>
        )}
        {(n.client_name || n.project_name) && <span className="truncate">{n.project_name ?? n.client_name}</span>}
        {n.todo_total > 0 && (
          <span className="row gap-1 num">
            <CheckSquare size={11} aria-hidden /> {n.todo_done}/{n.todo_total}
          </span>
        )}
        <span className="grow" />
        <span className="shrink-0">{relative(n.updated_at)}</span>
        <UserAvatar userId={n.updated_by} size="xs" />
      </div>
    </Link>
  );
}

function NoteEditorLoader({ id }: { id: string }) {
  const { data, error } = useNote(id);
  if (error) return <EmptyState icon={NotebookPen} title="Note introuvable" text="Elle a peut-être été supprimée." />;
  if (!data) {
    return (
      <div className="note-pad">
        <Skeleton h={30} w="50%" />
        <div className="col gap-2 mt-6">
          <Skeleton h={12} />
          <Skeleton h={12} w="85%" />
          <Skeleton h={12} w="70%" />
        </div>
      </div>
    );
  }
  return <NoteEditor key={id} initial={data} />;
}

type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

function NoteEditor({ initial }: { initial: Note }) {
  const id = initial.id;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { user } = useAuth();
  const users = useUserMap();
  const presence = usePresence();
  const startBlocks = initial.content.length ? initial.content : [{ id: blockId(), type: 'p' as const, text: '' }];

  const [title, setTitle] = useState(initial.title);
  const [blocks, setBlocks] = useState<NoteBlock[]>(startBlocks);
  const [meta, setMeta] = useState({
    category_id: initial.category_id,
    client_id: initial.client_id,
    project_id: initial.project_id,
    pinned: initial.pinned,
    updated_by: initial.updated_by,
    updated_at: initial.updated_at,
  });
  const [state, setState] = useState<SaveState>('saved');
  const [focused, setFocused] = useState<string | null>(null);
  const [remoteFlash, setRemoteFlash] = useState<string | null>(null);

  const base = useRef({ version: initial.version, title: initial.title, blocks: startBlocks });
  const local = useRef({ title: initial.title, blocks: startBlocks });
  const dirty = useRef(false);
  const saving = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryDelay = useRef(0);
  usePresenceLabel(`Note · ${title || 'Sans titre'}`);

  const others = presence.filter((p) => p.user_id !== user.id && p.path === `/notes/${id}`);

  const flush = useCallback(async (): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    if (saving.current || !dirty.current) return;
    saving.current = true;
    dirty.current = false;
    setState('saving');
    const sent = { ...local.current };
    let failed = false;
    try {
      const res = await http.patch<Note>(`/notes/${id}`, { title: sent.title, content: sent.blocks, base_version: base.current.version });
      base.current = { version: res.version, title: res.title, blocks: res.content };
      qc.setQueryData(['note', id], res);
      setMeta((m) => ({ ...m, updated_by: res.updated_by, updated_at: res.updated_at }));
      setState(dirty.current ? 'dirty' : 'saved');
      if (retryDelay.current) toast.dismiss(`note-save-${id}`);
      retryDelay.current = 0;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const remote = (e.data as { note?: Note })?.note;
        if (remote) {
          const merged = mergeBlocks(base.current.blocks, local.current.blocks, remote.content);
          const mergedTitle = mergeText(base.current.title, local.current.title, remote.title);
          base.current = { version: remote.version, title: remote.title, blocks: remote.content };
          local.current = { title: mergedTitle, blocks: merged };
          setBlocks(merged);
          setTitle(mergedTitle);
          dirty.current = !sameBlocks(merged, remote.content) || mergedTitle !== remote.title;
        }
      } else {
        // Typically a dropped mobile connection: keep the text locally and retry with back-off,
        // with a single notice rather than one per attempt.
        failed = true;
        dirty.current = true;
        setState('error');
        retryDelay.current = Math.min(retryDelay.current ? retryDelay.current * 2 : 2000, 30_000);
        toast.error(navigator.onLine ? (e as Error).message || 'Enregistrement impossible' : 'Hors ligne : la note sera enregistrée au retour du réseau', {
          id: `note-save-${id}`,
        });
      }
    } finally {
      saving.current = false;
      if (dirty.current) timer.current = setTimeout(() => void flush(), failed ? retryDelay.current : 400);
    }
  }, [id, qc]);

  // Phones may freeze or discard the app as soon as it leaves the screen: save right away,
  // and resend as soon as the connection is back.
  useEffect(() => {
    const now = () => {
      if (dirty.current) void flush();
    };
    const onHide = () => document.visibilityState === 'hidden' && now();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', now);
    window.addEventListener('online', now);
    const off = onRealtime('reconnect', now);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', now);
      window.removeEventListener('online', now);
      off();
    };
  }, [flush]);

  const schedule = useCallback(() => {
    dirty.current = true;
    setState('dirty');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 650);
  }, [flush]);

  const onBlocks = (next: NoteBlock[]) => {
    setBlocks(next);
    if (sameBlocks(next, local.current.blocks)) return; // focus-only updates
    local.current = { ...local.current, blocks: next };
    schedule();
  };
  const onTitle = (t: string) => {
    setTitle(t);
    local.current = { ...local.current, title: t };
    schedule();
  };

  // Live updates from the other editor.
  useEffect(
    () =>
      onRealtime<RealtimeChange>('change', (ch) => {
        if (ch.entity !== 'note' || ch.id !== id || ch.origin === CLIENT_ID) return;
        if (ch.action === 'deleted') {
          toast(`Cette note a été supprimée par ${users.get(ch.by ?? '')?.name ?? 'un membre'}`);
          navigate('/notes');
          return;
        }
        const remote = ch.data as Note | undefined;
        if (!remote || remote.version <= base.current.version) return;
        setMeta({
          category_id: remote.category_id,
          client_id: remote.client_id,
          project_id: remote.project_id,
          pinned: remote.pinned,
          updated_by: remote.updated_by,
          updated_at: remote.updated_at,
        });
        if (!dirty.current && !saving.current) {
          base.current = { version: remote.version, title: remote.title, blocks: remote.content };
          local.current = { title: remote.title, blocks: remote.content };
          setBlocks(remote.content.length ? remote.content : [{ id: blockId(), type: 'p', text: '' }]);
          setTitle(remote.title);
        } else {
          const merged = mergeBlocks(base.current.blocks, local.current.blocks, remote.content);
          const mergedTitle = mergeText(base.current.title, local.current.title, remote.title);
          base.current = { version: remote.version, title: remote.title, blocks: remote.content };
          local.current = { title: mergedTitle, blocks: merged };
          setBlocks(merged);
          setTitle(mergedTitle);
        }
        qc.setQueryData(['note', id], remote);
        setRemoteFlash(remote.updated_by);
      }),
    [id, navigate, qc, users],
  );
  useEffect(() => {
    if (!remoteFlash) return;
    const t = setTimeout(() => setRemoteFlash(null), 2500);
    return () => clearTimeout(t);
  }, [remoteFlash]);

  // Save pending edits when leaving the note or the page.
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirty.current || saving.current) {
        void flush();
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      if (dirty.current) {
        void flush().then(() => invalidateAll(qc));
      } else invalidateAll(qc);
    };
  }, [flush, qc]);

  const patchMeta = useAction((p: Partial<typeof meta>) => http.patch<Note>(`/notes/${id}`, p), {
    onSuccess: (res) => {
      // Metadata changes bump the version; adopt it when our content is in sync.
      if (!dirty.current && !saving.current && sameBlocks(res.content, base.current.blocks) && res.title === base.current.title) {
        base.current.version = res.version;
      }
      qc.setQueryData(['note', id], res);
    },
  });
  const setMetaField = (p: Partial<typeof meta>) => {
    setMeta((m) => ({ ...m, ...p }));
    patchMeta.mutate(p);
  };
  const remove = useAction(() => http.del(`/notes/${id}`), {
    success: 'Note supprimée',
    onSuccess: () => {
      dirty.current = false;
      navigate('/notes');
    },
  });

  const setFocusedType = (type: NoteBlock['type']) => {
    const target = focused ?? blocks[blocks.length - 1]?.id;
    if (!target) return;
    onBlocks(blocks.map((b) => (b.id === target ? { ...b, type, done: type === 'todo' ? (b.done ?? false) : undefined } : b)));
  };
  const focusedType = blocks.find((b) => b.id === focused)?.type;
  const todos = blocks.filter((b) => b.type === 'todo');
  const done = todos.filter((t) => t.done).length;

  const titleRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [title]);
  useEffect(() => {
    if (!initial.title && initial.content.every((b) => !b.text)) titleRef.current?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const status = useMemo(() => {
    if (state === 'saving') return { icon: Loader2, text: 'Enregistrement…', spin: true };
    if (state === 'dirty') return { icon: Loader2, text: 'Modifications…', spin: false };
    if (state === 'error') return { icon: CloudOff, text: 'Non enregistré', spin: false };
    return { icon: Check, text: 'Enregistré', spin: false };
  }, [state]);
  const StatusIcon = status.icon;

  return (
    <div className="note-wrap">
      <div className="note-bar">
        <Link to="/notes" className="icon-btn show-mobile" aria-label="Retour aux notes">
          <ArrowLeft aria-hidden />
        </Link>
        <div className="note-format" role="toolbar" aria-label="Type de bloc">
          {(
            [
              ['p', Pilcrow, 'Texte'],
              ['h', Heading, 'Titre'],
              ['bullet', List, 'Liste à puces'],
              ['todo', CheckSquare, 'Case à cocher'],
            ] as const
          ).map(([t, Icon, label]) => (
            <button
              key={t}
              type="button"
              className={`icon-btn ${focusedType === t ? 'is-on' : ''}`}
              aria-label={label}
              title={label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setFocusedType(t)}
            >
              <Icon aria-hidden />
            </button>
          ))}
        </div>
        <span className="grow" />
        {others.length > 0 && (
          <span className="note-presence" title="Consulte cette note en ce moment">
            {others.map((p) => {
              const u = users.get(p.user_id);
              return <Avatar key={p.user_id} name={u?.name} color={u?.color} size="xs" online />;
            })}
            <span className="hide-sm">{others.map((p) => users.get(p.user_id)?.name.split(' ')[0]).join(', ')} est ici</span>
          </span>
        )}
        <span className={`save-state ${state}`} aria-live="polite">
          <StatusIcon size={13} className={status.spin ? 'spin' : ''} aria-hidden />
          <span className="hide-sm">{status.text}</span>
        </span>
        <button type="button" className={`icon-btn ${meta.pinned ? 'is-on' : ''}`} aria-label={meta.pinned ? 'Désépingler' : 'Épingler'} title={meta.pinned ? 'Désépingler' : 'Épingler'} onClick={() => setMetaField({ pinned: !meta.pinned })}>
          {meta.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
        </button>
        <Menu
          align="end"
          trigger={(p) => (
            <button type="button" className="icon-btn" aria-label="Plus d'actions" {...p}>
              <MoreHorizontal aria-hidden />
            </button>
          )}
          items={[
            {
              label: 'Supprimer la note',
              icon: Trash2,
              danger: true,
              onSelect: async () => {
                if (await confirm({ title: 'Supprimer cette note ?', message: `« ${title || 'Sans titre'} » sera supprimée pour toute l'équipe.`, confirmLabel: 'Supprimer', danger: true }))
                  remove.mutate(undefined);
              },
            },
          ]}
        />
      </div>
      <div className="note-scroll">
        <div className="note-pad">
          <textarea
            ref={titleRef}
            className="note-title"
            rows={1}
            value={title}
            placeholder="Sans titre"
            onChange={(e) => onTitle(e.target.value.replace(/\n/g, ' '))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                (document.querySelector('.nb-input') as HTMLTextAreaElement | null)?.focus();
              }
            }}
            aria-label="Titre de la note"
          />
          <div className="note-meta">
            <div className="note-meta-field">
              <CategoryPicker scope="note" value={meta.category_id} onChange={(v) => setMetaField({ category_id: v })} placeholder="Catégorie" />
            </div>
            <div className="note-meta-field">
              <ClientPicker value={meta.client_id} onChange={(v) => setMetaField({ client_id: v, project_id: null })} clearable placeholder="Lier à un client" />
            </div>
            <div className="note-meta-field">
              <ProjectPicker value={meta.project_id} clientId={meta.client_id} onChange={(v) => setMetaField({ project_id: v })} placeholder="Lier à un projet" />
            </div>
          </div>
          <div className="note-info">
            {todos.length > 0 && (
              <span className="note-progress">
                <span className="note-progress-bar">
                  <span style={{ width: `${(done / todos.length) * 100}%` }} />
                </span>
                {done}/{todos.length} tâches
              </span>
            )}
            <span>
              Modifiée {relative(meta.updated_at)} par <UserName userId={meta.updated_by} />
            </span>
            {remoteFlash && (
              <span className="remote-flash">
                <span className="dot" aria-hidden /> Mise à jour en direct par <UserName userId={remoteFlash} />
              </span>
            )}
          </div>
          <BlockEditor blocks={blocks} onChange={onBlocks} onFocusBlock={setFocused} />
        </div>
      </div>
    </div>
  );
}
