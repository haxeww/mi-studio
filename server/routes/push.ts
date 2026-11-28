// Registering devices for push notifications.
import { z } from 'zod';
import { pushSubscriptionSchema } from '../../shared/schemas.ts';
import { run } from '../db.ts';
import { body, router } from '../lib/http.ts';
import { pushTo, subscribe, vapidKeys } from '../lib/push.ts';

export const pushRoutes = router();

/** The public key browsers need to subscribe (created on first call). */
pushRoutes.get('/key', async (c) => {
  const keys = await vapidKeys(new URL(c.req.url).origin);
  return c.json({ publicKey: keys!.publicKey });
});

pushRoutes.post('/subscription', async (c) => {
  const { endpoint, keys } = await body(c, pushSubscriptionSchema);
  await subscribe(c.get('user').id, { endpoint, p256dh: keys.p256dh, auth: keys.auth }, (c.req.header('user-agent') ?? '').slice(0, 300) || null);
  return c.json({ ok: true });
});

pushRoutes.delete('/subscription', async (c) => {
  const { endpoint } = await body(c, z.object({ endpoint: z.string().max(1000) }));
  await run('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?', endpoint, c.get('user').id);
  return c.json({ ok: true });
});

/** Sends a test notification to all of the caller's devices. */
pushRoutes.post('/test', async (c) => {
  const user = c.get('user');
  const sent = await pushTo([user.id], { title: 'MI Studio', body: 'Les notifications fonctionnent sur cet appareil.', url: '/settings?tab=appearance', tag: 'test' });
  return c.json({ sent });
});
