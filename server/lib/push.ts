// Phone / desktop notifications through Web Push. VAPID keys are generated on first use and kept in
// settings (server-only), so there is nothing to configure.
import { all, get, getSetting, run } from '../db.ts';
import { nowISO } from './util.ts';
import { generateVapidKeys, sendPush, type VapidKeys } from './webpush.ts';

export interface PushMessage {
  title: string;
  body: string;
  /** Page to open when the notification is tapped. */
  url: string;
  /** Notifications with the same tag replace each other (e.g. one per conversation). */
  tag?: string;
}

/** Existing keys, or new ones when `subject` is given (only on subscribe, where the origin is known). */
export async function vapidKeys(subject?: string): Promise<VapidKeys | null> {
  const existing = await getSetting<VapidKeys>('vapid');
  if (existing || !subject) return existing;
  const keys = await generateVapidKeys(subject);
  // Two first subscriptions at once: the first write wins, both use it.
  await run('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING', 'vapid', JSON.stringify(keys), nowISO());
  return getSetting<VapidKeys>('vapid');
}

export async function subscribe(userId: string, sub: { endpoint: string; p256dh: string; auth: string }, userAgent: string | null) {
  await run(
    `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent`,
    sub.endpoint,
    userId,
    sub.p256dh,
    sub.auth,
    userAgent,
    nowISO(),
  );
}

/** Sends to every device of the given (active) users; drops subscriptions the push service forgot. */
export async function pushTo(userIds: string[], message: PushMessage): Promise<number> {
  if (!userIds.length) return 0;
  const keys = await vapidKeys();
  if (!keys) return 0;
  const targets = await all<{ endpoint: string; p256dh: string; auth: string }>(
    `SELECT s.endpoint, s.p256dh, s.auth FROM push_subscriptions s JOIN users u ON u.id = s.user_id
     WHERE u.active = 1 AND s.user_id IN (SELECT jsonb_array_elements_text(?::text::jsonb))`,
    JSON.stringify(userIds),
  );
  let sent = 0;
  for (const t of targets) {
    try {
      const status = await sendPush(t, message, keys);
      if (status === 404 || status === 410) await run('DELETE FROM push_subscriptions WHERE endpoint = ?', t.endpoint);
      else if (status < 300) sent++;
      else console.error(`[push] ${new URL(t.endpoint).host} answered ${status}`);
    } catch (err) {
      console.error('[push] send failed', err);
    }
  }
  return sent;
}

/** Everyone active except `userId` (for chat messages). */
export async function othersThan(userId: string): Promise<string[]> {
  return (await all<{ id: string }>('SELECT id FROM users WHERE active = 1 AND id <> ?', userId)).map((r) => r.id);
}

export async function activeUserIds(): Promise<string[]> {
  return (await all<{ id: string }>('SELECT id FROM users WHERE active = 1')).map((r) => r.id);
}

export async function hasSubscription(userId: string, endpoint: string): Promise<boolean> {
  return !!(await get('SELECT 1 FROM push_subscriptions WHERE user_id = ? AND endpoint = ?', userId, endpoint));
}
