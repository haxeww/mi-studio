// Team chat: one shared conversation. Messages are relayed live through the realtime "change"
// event and pushed to the other members' phones.
import { chatMessageSchema, chatReadSchema } from '../../shared/schemas.ts';
import type { ChatMessage, ChatPage } from '../../shared/types.ts';
import { all, background, get, insert, run } from '../db.ts';
import { notify } from '../lib/audit.ts';
import { body, forbidden, notFound, router, type Ctx } from '../lib/http.ts';
import { othersThan, pushTo } from '../lib/push.ts';
import { newId, nowISO } from '../lib/util.ts';

export const chatRoutes = router();

const PAGE = 60;

const mapMessage = (r: Record<string, unknown>): ChatMessage => ({
  id: r.id as string,
  user_id: (r.user_id as string) ?? null,
  body: r.body as string,
  created_at: r.created_at as string,
  edited_at: (r.edited_at as string) ?? null,
});

function changed(c: Ctx, action: string, message: ChatMessage | { id: string }) {
  notify({ entity: 'message', id: message.id, action, by: c.get('user').id, origin: c.get('clientId'), data: message });
}

/** Newest page first fetched; `before` pages back through history. Returned oldest first. */
chatRoutes.get('/', async (c) => {
  const before = c.req.query('before');
  const rows = before
    ? await all(`SELECT * FROM messages WHERE created_at < ? ORDER BY created_at DESC, id DESC LIMIT ${PAGE + 1}`, before)
    : await all(`SELECT * FROM messages ORDER BY created_at DESC, id DESC LIMIT ${PAGE + 1}`);
  const reads = await all<{ user_id: string; last_read_at: string }>('SELECT user_id, last_read_at FROM message_reads');
  return c.json<ChatPage>({
    messages: rows.slice(0, PAGE).reverse().map(mapMessage),
    has_more: rows.length > PAGE,
    reads: Object.fromEntries(reads.map((r) => [r.user_id, r.last_read_at])),
  });
});

chatRoutes.get('/unread', async (c) => {
  const user = c.get('user');
  const { n } = (await get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM messages m
     WHERE m.user_id IS DISTINCT FROM ? AND m.created_at > COALESCE((SELECT last_read_at FROM message_reads WHERE user_id = ?), '')`,
    user.id,
    user.id,
  ))!;
  return c.json({ count: n });
});

chatRoutes.post('/', async (c) => {
  const { body: text } = await body(c, chatMessageSchema);
  const user = c.get('user');
  const message: ChatMessage = { id: newId(), user_id: user.id, body: text, created_at: nowISO(), edited_at: null };
  await insert('messages', { ...message });
  // Writing a message means having read everything before it.
  await markRead(user.id, message.created_at);
  changed(c, 'created', message);
  background(
    othersThan(user.id).then((ids) =>
      pushTo(ids, { title: user.name, body: text.length > 180 ? `${text.slice(0, 177)}…` : text, url: '/chat', tag: 'chat' }),
    ),
  );
  return c.json(message, 201);
});

async function own(c: Ctx) {
  const row = await get('SELECT * FROM messages WHERE id = ?', c.req.param('id'));
  if (!row) throw notFound('Message');
  if (row.user_id !== c.get('user').id) throw forbidden('Vous ne pouvez modifier que vos propres messages');
  return mapMessage(row);
}

chatRoutes.patch('/:id', async (c) => {
  const { body: text } = await body(c, chatMessageSchema);
  const message = { ...(await own(c)), body: text, edited_at: nowISO() };
  await run('UPDATE messages SET body = ?, edited_at = ? WHERE id = ?', message.body, message.edited_at, message.id);
  changed(c, 'updated', message);
  return c.json(message);
});

chatRoutes.delete('/:id', async (c) => {
  const message = await own(c);
  await run('DELETE FROM messages WHERE id = ?', message.id);
  changed(c, 'deleted', { id: message.id });
  return c.json({ ok: true });
});

async function markRead(userId: string, at: string) {
  await run(
    `INSERT INTO message_reads (user_id, last_read_at) VALUES (?, ?)
     ON CONFLICT (user_id) DO UPDATE SET last_read_at = GREATEST(message_reads.last_read_at, excluded.last_read_at)`,
    userId,
    at,
  );
}

chatRoutes.post('/read', async (c) => {
  const { at } = await body(c, chatReadSchema);
  const user = c.get('user');
  const when = at && at < nowISO() ? at : nowISO();
  await markRead(user.id, when);
  notify({ entity: 'message_read', id: user.id, action: 'read', by: user.id, origin: c.get('clientId'), data: { user_id: user.id, at: when } });
  return c.json({ ok: true });
});
