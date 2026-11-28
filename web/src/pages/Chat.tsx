import { useQueryClient } from '@tanstack/react-query';
import { format, isToday, isYesterday, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { ArrowDown, CheckCheck, Copy, MessageCircle, Pencil, RotateCw, SendHorizontal, Trash2, X } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { ChatMessage, ChatPage, RealtimeChange } from '../../../shared/types.ts';
import { PageHeader } from '../components/common.tsx';
import { NotificationPrompt } from '../components/notifications.tsx';
import { usePresenceLabel } from '../components/layout/AppShell.tsx';
import { Button } from '../components/ui/button.tsx';
import { Avatar, EmptyState, Skeleton } from '../components/ui/display.tsx';
import { useConfirm } from '../components/ui/overlay.tsx';
import { CLIENT_ID, http } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { COARSE, matchesMedia } from '../lib/media.ts';
import { useChat, useUserMap } from '../lib/queries.ts';
import { onRealtime, sendTyping, usePresence } from '../lib/realtime.ts';

/** A message as shown: server messages, plus local ones still being sent. */
type Item = ChatMessage & { pending?: boolean; failed?: boolean };

const dayLabel = (iso: string) => {
  const d = parseISO(iso);
  if (isToday(d)) return "Aujourd'hui";
  if (isYesterday(d)) return 'Hier';
  return format(d, 'EEEE d MMMM', { locale: fr });
};
const time = (iso: string) => format(parseISO(iso), 'HH:mm');
const GROUP_MS = 5 * 60_000;

/** Plain text with clickable links. */
function Linkified({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  const re = /\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(
      <a key={m.index} href={m[0]} target="_blank" rel="noopener noreferrer">
        {m[0]}
      </a>,
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
const emojiOnly = (s: string) => /^(\p{Extended_Pictographic}|\p{Emoji_Component}|\s){1,12}$/u.test(s) && !/\d/.test(s);

export default function Chat() {
  const { user } = useAuth();
  const users = useUserMap();
  const presence = usePresence();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data, isLoading } = useChat();
  const [messages, setMessages] = useState<Item[]>([]);
  const [reads, setReads] = useState<Record<string, string>>({});
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<Item | null>(null);
  const [actionsFor, setActionsFor] = useState<string | null>(null);
  const [typing, setTyping] = useState<Record<string, number>>({});
  const [below, setBelow] = useState(0);
  const [unreadFrom, setUnreadFrom] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const atBottom = useRef(true);
  const lastTypingSent = useRef(0);
  const initialized = useRef(false);
  const touch = matchesMedia(COARSE);
  usePresenceLabel('Discussion');

  useEffect(() => {
    if (!data) return;
    setMessages((cur) => {
      const ids = new Set(data.messages.map((m) => m.id));
      const first = data.messages[0]?.created_at;
      const older = cur.filter((m) => !m.pending && !m.failed && !ids.has(m.id) && (!first || m.created_at < first));
      const local = cur.filter((m) => (m.pending || m.failed) && !ids.has(m.id));
      return [...older, ...data.messages, ...local];
    });
    setReads(data.reads);
    if (!initialized.current) {
      initialized.current = true;
      setHasMore(data.has_more);
      // "New messages" marker: first message from someone else after my last read.
      const mine = data.reads[user.id] ?? '';
      setUnreadFrom(data.messages.find((m) => m.user_id !== user.id && m.created_at > mine)?.id ?? null);
    }
  }, [data, user.id]);

  const markRead = () => {
    if (document.visibilityState !== 'visible') return;
    http
      .post('/chat/read', {})
      .then(() => qc.setQueryData(['chat-unread'], { count: 0 }))
      .catch(() => {});
  };
  useEffect(() => {
    markRead();
    const onVisible = () => document.visibilityState === 'visible' && markRead();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () =>
      onRealtime<RealtimeChange>('change', (ch) => {
        if (ch.entity === 'message_read') {
          const d = ch.data as { user_id: string; at: string };
          setReads((r) => ({ ...r, [d.user_id]: d.at }));
          return;
        }
        if (ch.entity !== 'message' || ch.origin === CLIENT_ID) return;
        const m = ch.data as ChatMessage;
        if (ch.action === 'deleted') setMessages((cur) => cur.filter((x) => x.id !== m.id));
        else if (ch.action === 'updated') setMessages((cur) => cur.map((x) => (x.id === m.id ? m : x)));
        else if (ch.action === 'created') {
          setMessages((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
          if (m.user_id) setTyping((t) => ({ ...t, [m.user_id!]: 0 }));
          if (!atBottom.current) setBelow((n) => n + 1);
          markRead();
        }
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(
    () =>
      onRealtime<{ user_id: string }>('typing', (d) => {
        if (d.user_id !== user.id) setTyping((t) => ({ ...t, [d.user_id]: Date.now() }));
      }),
    [user.id],
  );
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1500);
    return () => clearInterval(t);
  }, []);
  const typingNames = Object.entries(typing)
    .filter(([, at]) => Date.now() - at < 5000)
    .map(([id]) => users.get(id)?.name.split(' ')[0])
    .filter(Boolean);

  // Stick to the bottom on new messages, unless the user scrolled up to read history.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, typingNames.length]);
  // The phone keyboard resizes the view: keep the latest message visible.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      const el = scroller.current;
      if (el && atBottom.current) el.scrollTop = el.scrollHeight;
    };
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);
  // Grow the field with its content (Safari has no field-sizing).
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (atBottom.current) setBelow(0);
  };
  const toBottom = () => {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = true;
    setBelow(0);
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  const loadOlder = async () => {
    const first = messages.find((m) => !m.pending);
    if (!first) return;
    const el = scroller.current;
    const prevHeight = el?.scrollHeight ?? 0;
    setLoadingOlder(true);
    try {
      const page = await http.get<ChatPage>(`/chat?before=${encodeURIComponent(first.created_at)}`);
      atBottom.current = false;
      setMessages((cur) => [...page.messages.filter((m) => !cur.some((x) => x.id === m.id)), ...cur]);
      setHasMore(page.has_more);
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - prevHeight;
      });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoadingOlder(false);
    }
  };

  // Optimistic send: the bubble shows at once, and is marked if it could not be delivered.
  const deliver = async (local: Item) => {
    setMessages((cur) => cur.map((x) => (x.id === local.id ? { ...local, pending: true, failed: false } : x)));
    try {
      const m = await http.post<ChatMessage>('/chat', { body: local.body });
      setMessages((cur) => (cur.some((x) => x.id === m.id) ? cur.filter((x) => x.id !== local.id) : cur.map((x) => (x.id === local.id ? m : x))));
    } catch {
      setMessages((cur) => cur.map((x) => (x.id === local.id ? { ...local, pending: false, failed: true } : x)));
    }
  };
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    const local: Item = { id: `local-${crypto.randomUUID()}`, user_id: user.id, body: text, created_at: new Date().toISOString(), edited_at: null, pending: true };
    atBottom.current = true;
    setUnreadFrom(null);
    setMessages((cur) => [...cur, local]);
    setDraft('');
    void deliver(local);
    input.current?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Desktop: Enter sends, Shift+Enter breaks the line. Phones: the return key breaks the line,
    // the send button sends (as in messaging apps).
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !touch) {
      e.preventDefault();
      send();
    }
    if (e.key === 'ArrowUp' && !draft) {
      const mine = [...messages].reverse().find((m) => m.user_id === user.id && !m.pending && !m.failed);
      if (mine) {
        e.preventDefault();
        startEdit(mine);
      }
    }
    if (e.key === 'Escape' && editing) cancelEdit();
  };
  const onDraft = (v: string) => {
    setDraft(v);
    if (v && Date.now() - lastTypingSent.current > 3000) {
      lastTypingSent.current = Date.now();
      sendTyping();
    }
  };

  // Editing reuses the composer, like messaging apps.
  const startEdit = (m: Item) => {
    setActionsFor(null);
    setEditing(m);
    setDraft(m.body);
    requestAnimationFrame(() => input.current?.focus());
  };
  const cancelEdit = () => {
    setEditing(null);
    setDraft('');
  };
  const saveEdit = async () => {
    if (!editing) return;
    const text = draft.trim();
    if (!text || text === editing.body) return cancelEdit();
    try {
      const m = await http.patch<ChatMessage>(`/chat/${editing.id}`, { body: text });
      setMessages((cur) => cur.map((x) => (x.id === m.id ? m : x)));
      cancelEdit();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const remove = async (m: Item) => {
    setActionsFor(null);
    if (m.failed) return setMessages((cur) => cur.filter((x) => x.id !== m.id));
    if (!(await confirm({ title: 'Supprimer ce message ?', message: 'Il disparaîtra aussi pour votre associé.', confirmLabel: 'Supprimer', danger: true }))) return;
    try {
      await http.del(`/chat/${m.id}`);
      setMessages((cur) => cur.filter((x) => x.id !== m.id));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const copy = async (m: Item) => {
    setActionsFor(null);
    try {
      await navigator.clipboard.writeText(m.body);
      toast.success('Message copié');
    } catch {
      /* clipboard unavailable */
    }
  };

  // Long press on phones opens the actions of a message.
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressHandlers = (m: Item) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      pressTimer.current = setTimeout(() => {
        navigator.vibrate?.(10);
        setActionsFor(m.id);
      }, 450);
    },
    onPointerUp: () => pressTimer.current && clearTimeout(pressTimer.current),
    onPointerCancel: () => pressTimer.current && clearTimeout(pressTimer.current),
    onPointerMove: () => pressTimer.current && clearTimeout(pressTimer.current),
    onContextMenu: (e: React.MouseEvent) => {
      if (touch) e.preventDefault();
    },
  });
  useEffect(() => {
    if (!actionsFor) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.chat-sheet')) setActionsFor(null);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [actionsFor]);

  const lastMine = [...messages].reverse().find((m) => m.user_id === user.id && !m.pending && !m.failed);
  const seenBy = useMemo(() => {
    if (!lastMine) return [];
    return Object.entries(reads)
      .filter(([id, at]) => id !== user.id && at >= lastMine.created_at)
      .map(([id]) => users.get(id)?.name.split(' ')[0])
      .filter(Boolean);
  }, [reads, lastMine, users, user.id]);
  const others = [...users.values()].filter((u) => u.active && u.id !== user.id);
  const online = new Set(presence.map((p) => p.user_id));
  const target = messages.find((m) => m.id === actionsFor);

  return (
    <>
      <PageHeader
        title={
          <>
            <MessageCircle aria-hidden /> Discussion
          </>
        }
      >
        {others.length > 0 && (
          <span className="chat-peers">
            {others.map((u) => (
              <span key={u.id} className="row gap-1">
                <Avatar name={u.name} color={u.color} size="xs" online={online.has(u.id)} />
                <span className="hide-sm">{online.has(u.id) ? `${u.name.split(' ')[0]} est en ligne` : u.name.split(' ')[0]}</span>
              </span>
            ))}
          </span>
        )}
      </PageHeader>
      <div className="chat">
        <div className="chat-scroll" ref={scroller} onScroll={onScroll}>
          <div className="chat-inner">
            <NotificationPrompt />
            {isLoading && (
              <div className="col gap-3" style={{ padding: 16 }}>
                <Skeleton h={40} w="60%" />
                <Skeleton h={40} w="40%" style={{ alignSelf: 'flex-end' }} />
              </div>
            )}
            {hasMore && (
              <div className="chat-more">
                <Button size="sm" variant="ghost" loading={loadingOlder} onClick={loadOlder}>
                  Messages précédents
                </Button>
              </div>
            )}
            {!isLoading && messages.length === 0 && (
              <EmptyState icon={MessageCircle} title="Aucun message" text="Un fil privé entre vous et votre associé. Les messages arrivent en direct, et en notification sur le téléphone." />
            )}
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const next = messages[i + 1];
              const newDay = !prev || prev.created_at.slice(0, 10) !== m.created_at.slice(0, 10);
              const joinsPrev = !newDay && prev.user_id === m.user_id && Date.parse(m.created_at) - Date.parse(prev.created_at) < GROUP_MS;
              const joinsNext =
                !!next && next.created_at.slice(0, 10) === m.created_at.slice(0, 10) && next.user_id === m.user_id && Date.parse(next.created_at) - Date.parse(m.created_at) < GROUP_MS;
              const mine = m.user_id === user.id;
              const author = m.user_id ? users.get(m.user_id) : null;
              const big = emojiOnly(m.body);
              return (
                <Fragment key={m.id}>
                  {newDay && <div className="chat-day">{dayLabel(m.created_at)}</div>}
                  {m.id === unreadFrom && (
                    <div className="chat-unread" role="separator">
                      Nouveaux messages
                    </div>
                  )}
                  <div className={`chat-row ${mine ? 'mine' : ''} ${joinsPrev ? 'join-prev' : ''} ${joinsNext ? 'join-next' : ''}`}>
                    {!mine && <span className="chat-avatar">{!joinsNext && <Avatar name={author?.name ?? 'Ancien membre'} color={author?.color} size="sm" />}</span>}
                    <div className="chat-col">
                      {!joinsPrev && !mine && <div className="chat-author">{author?.name.split(' ')[0] ?? 'Ancien membre'}</div>}
                      <div className="chat-line">
                        <div
                          className={`chat-bubble ${big ? 'emoji' : ''} ${m.pending ? 'pending' : ''} ${m.failed ? 'failed' : ''} ${editing?.id === m.id ? 'editing' : ''}`}
                          title={format(parseISO(m.created_at), "d MMM yyyy 'à' HH:mm", { locale: fr })}
                          {...pressHandlers(m)}
                        >
                          <span className="pre">
                            <Linkified text={m.body} />
                          </span>
                        </div>
                        {!touch && !m.pending && (
                          <span className="chat-actions">
                            <button type="button" className="icon-btn sm" onClick={() => void copy(m)} aria-label="Copier">
                              <Copy aria-hidden />
                            </button>
                            {mine && !m.failed && (
                              <button type="button" className="icon-btn sm" onClick={() => startEdit(m)} aria-label="Modifier">
                                <Pencil aria-hidden />
                              </button>
                            )}
                            {mine && (
                              <button type="button" className="icon-btn sm" onClick={() => void remove(m)} aria-label="Supprimer">
                                <Trash2 aria-hidden />
                              </button>
                            )}
                          </span>
                        )}
                      </div>
                      {(!joinsNext || m.failed) && (
                        <div className="chat-meta">
                          {m.failed ? (
                            <button type="button" className="chat-retry" onClick={() => void deliver(m)}>
                              <RotateCw size={12} aria-hidden /> Non envoyé · réessayer
                            </button>
                          ) : m.pending ? (
                            'Envoi…'
                          ) : (
                            <>
                              {m.edited_at && 'modifié · '}
                              {time(m.created_at)}
                              {m.id === lastMine?.id && seenBy.length > 0 && (
                                <span className="chat-seen">
                                  {' '}
                                  · <CheckCheck size={13} aria-hidden /> Vu
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </Fragment>
              );
            })}
            {typingNames.length > 0 && (
              <div className="chat-typing" aria-live="polite">
                <span className="chat-dots" aria-hidden>
                  <i />
                  <i />
                  <i />
                </span>
                {typingNames.join(', ')} écrit…
              </div>
            )}
          </div>
        </div>
        {below > 0 && (
          <button type="button" className="chat-jump" onClick={toBottom}>
            <ArrowDown size={14} aria-hidden /> {below} nouveau{below > 1 ? 'x' : ''} message{below > 1 ? 's' : ''}
          </button>
        )}
        {editing && (
          <div className="chat-editbar">
            <Pencil size={13} aria-hidden />
            <span className="grow truncate">Modification du message</span>
            <button type="button" className="icon-btn sm" onClick={cancelEdit} aria-label="Annuler la modification">
              <X aria-hidden />
            </button>
          </div>
        )}
        <form
          className="chat-composer"
          onSubmit={(e) => {
            e.preventDefault();
            if (editing) void saveEdit();
            else send();
          }}
        >
          <div className="chat-field">
            <textarea
              ref={input}
              rows={1}
              value={draft}
              onChange={(e) => onDraft(e.target.value)}
              onKeyDown={onKey}
              placeholder={touch ? 'Message' : 'Message… (Maj+Entrée pour aller à la ligne)'}
              aria-label="Message"
              enterKeyHint={touch ? 'enter' : 'send'}
              autoComplete="off"
            />
            <button
              type="submit"
              className="chat-send"
              disabled={!draft.trim()}
              aria-label={editing ? 'Enregistrer' : 'Envoyer'}
              // Keep the focus (and the phone keyboard) in the field: otherwise the first tap
              // only closes the keyboard, the layout moves, and the tap misses the button.
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
            >
              <SendHorizontal aria-hidden />
            </button>
          </div>
        </form>
      </div>
      {target && (
        <div className="chat-sheet" role="menu">
          <div className="chat-sheet-preview">{target.body}</div>
          <button type="button" className="menu-item" onClick={() => void copy(target)}>
            <Copy aria-hidden /> Copier
          </button>
          {target.user_id === user.id && !target.failed && !target.pending && (
            <button type="button" className="menu-item" onClick={() => startEdit(target)}>
              <Pencil aria-hidden /> Modifier
            </button>
          )}
          {target.user_id === user.id && (
            <button type="button" className="menu-item danger" onClick={() => void remove(target)}>
              <Trash2 aria-hidden /> Supprimer
            </button>
          )}
          <button type="button" className="menu-item" onClick={() => setActionsFor(null)}>
            <X aria-hidden /> Fermer
          </button>
        </div>
      )}
    </>
  );
}
