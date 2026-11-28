import { useQueryClient } from '@tanstack/react-query';
import { format, isToday, isYesterday, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { Check, CheckCheck, MessageCircle, Pencil, SendHorizontal, Trash2, X } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { toast } from 'sonner';
import type { ChatMessage, ChatPage, RealtimeChange } from '../../../shared/types.ts';
import { PageHeader } from '../components/common.tsx';
import { usePresenceLabel } from '../components/layout/AppShell.tsx';
import { Button } from '../components/ui/button.tsx';
import { Avatar, EmptyState, Skeleton } from '../components/ui/display.tsx';
import { Textarea } from '../components/ui/form.tsx';
import { useConfirm } from '../components/ui/overlay.tsx';
import { CLIENT_ID, http } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { useChat, useUserMap } from '../lib/queries.ts';
import { onRealtime, sendTyping } from '../lib/realtime.ts';

const dayLabel = (iso: string) => {
  const d = parseISO(iso);
  if (isToday(d)) return "Aujourd'hui";
  if (isYesterday(d)) return 'Hier';
  return format(d, 'EEEE d MMMM', { locale: fr });
};
const time = (iso: string) => format(parseISO(iso), 'HH:mm');

export default function Chat() {
  const { user } = useAuth();
  const users = useUserMap();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data, isLoading } = useChat();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reads, setReads] = useState<Record<string, string>>({});
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [typing, setTyping] = useState<Record<string, number>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const lastTypingSent = useRef(0);
  const initialized = useRef(false);
  usePresenceLabel('Discussion');

  useEffect(() => {
    if (!data) return;
    setMessages((cur) => {
      // Keep older pages already loaded; the query only holds the latest one.
      const ids = new Set(data.messages.map((m) => m.id));
      const older = cur.filter((m) => !ids.has(m.id) && (!data.messages[0] || m.created_at < data.messages[0].created_at));
      return [...older, ...data.messages];
    });
    setReads(data.reads);
    if (!initialized.current) {
      initialized.current = true;
      setHasMore(data.has_more);
    }
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // Live updates: messages and read receipts from the other members.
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

  // Stay at the bottom when new messages arrive, unless the user scrolled up to read history.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, typingNames.length]);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const loadOlder = async () => {
    const first = messages[0];
    if (!first) return;
    const el = scroller.current;
    const prevHeight = el?.scrollHeight ?? 0;
    setLoadingOlder(true);
    try {
      const page = await http.get<ChatPage>(`/chat?before=${encodeURIComponent(first.created_at)}`);
      stickToBottom.current = false;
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

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const m = await http.post<ChatMessage>('/chat', { body: text });
      stickToBottom.current = true;
      setMessages((cur) => [...cur, m]);
      setDraft('');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };
  const onDraft = (v: string) => {
    setDraft(v);
    if (v && Date.now() - lastTypingSent.current > 3000) {
      lastTypingSent.current = Date.now();
      sendTyping();
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    const text = editing.body.trim();
    if (!text) return;
    try {
      const m = await http.patch<ChatMessage>(`/chat/${editing.id}`, { body: text });
      setMessages((cur) => cur.map((x) => (x.id === m.id ? m : x)));
      setEditing(null);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const remove = async (m: ChatMessage) => {
    if (!(await confirm({ title: 'Supprimer ce message ?', message: 'Il disparaîtra aussi pour votre associé.', confirmLabel: 'Supprimer', danger: true }))) return;
    try {
      await http.del(`/chat/${m.id}`);
      setMessages((cur) => cur.filter((x) => x.id !== m.id));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  // "Vu" under my latest message once someone else read past it.
  const lastMine = [...messages].reverse().find((m) => m.user_id === user.id);
  const seenBy = useMemo(() => {
    if (!lastMine) return [];
    return Object.entries(reads)
      .filter(([id, at]) => id !== user.id && at >= lastMine.created_at)
      .map(([id]) => users.get(id)?.name.split(' ')[0])
      .filter(Boolean);
  }, [reads, lastMine, users, user.id]);

  return (
    <>
      <PageHeader
        title={
          <>
            <MessageCircle aria-hidden /> Discussion
          </>
        }
      />
      <div className="chat">
        <div className="chat-scroll" ref={scroller} onScroll={onScroll}>
          <div className="chat-inner">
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
              const newDay = !prev || prev.created_at.slice(0, 10) !== m.created_at.slice(0, 10);
              const grouped = !newDay && prev.user_id === m.user_id && Date.parse(m.created_at) - Date.parse(prev.created_at) < 5 * 60_000;
              const mine = m.user_id === user.id;
              const author = m.user_id ? users.get(m.user_id) : null;
              return (
                <Fragment key={m.id}>
                  {newDay && <div className="chat-day">{dayLabel(m.created_at)}</div>}
                  <div className={`chat-row ${mine ? 'mine' : ''} ${grouped ? 'grouped' : ''}`}>
                    {!mine && <span className="chat-avatar">{!grouped && <Avatar name={author?.name ?? 'Ancien membre'} color={author?.color} size="sm" />}</span>}
                    <div className="chat-bubble-wrap">
                      {!grouped && !mine && <div className="chat-author">{author?.name.split(' ')[0] ?? 'Ancien membre'}</div>}
                      {editing?.id === m.id ? (
                        <div className="chat-edit">
                          <Textarea
                            autoGrow
                            rows={1}
                            value={editing.body}
                            onChange={(v) => setEditing({ id: m.id, body: v })}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                void saveEdit();
                              } else if (e.key === 'Escape') setEditing(null);
                            }}
                            autoFocus
                            aria-label="Modifier le message"
                          />
                          <div className="row gap-1" style={{ justifyContent: 'flex-end' }}>
                            <button type="button" className="icon-btn sm" onClick={() => setEditing(null)} aria-label="Annuler">
                              <X aria-hidden />
                            </button>
                            <button type="button" className="icon-btn sm" onClick={() => void saveEdit()} aria-label="Enregistrer">
                              <Check aria-hidden />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="chat-bubble" title={format(parseISO(m.created_at), "d MMM yyyy 'à' HH:mm", { locale: fr })}>
                          <span className="pre">{m.body}</span>
                          <span className="chat-meta">
                            {m.edited_at && 'modifié · '}
                            {time(m.created_at)}
                          </span>
                          {mine && (
                            <span className="chat-actions">
                              <button type="button" className="icon-btn sm" onClick={() => setEditing({ id: m.id, body: m.body })} aria-label="Modifier">
                                <Pencil aria-hidden />
                              </button>
                              <button type="button" className="icon-btn sm" onClick={() => void remove(m)} aria-label="Supprimer">
                                <Trash2 aria-hidden />
                              </button>
                            </span>
                          )}
                        </div>
                      )}
                      {m.id === lastMine?.id && seenBy.length > 0 && (
                        <div className="chat-seen">
                          <CheckCheck size={13} aria-hidden /> Vu par {seenBy.join(', ')}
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
        <form
          className="chat-composer"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <Textarea
            autoGrow
            rows={1}
            value={draft}
            onChange={onDraft}
            onKeyDown={onKey}
            placeholder="Écrire un message… (Maj+Entrée pour aller à la ligne)"
            aria-label="Message"
            enterKeyHint="send"
          />
          <Button type="submit" variant="primary" icon={SendHorizontal} loading={sending} disabled={!draft.trim()} aria-label="Envoyer" />
        </form>
      </div>
    </>
  );
}
