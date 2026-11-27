import { loginSchema, passwordChangeSchema, setupSchema } from '../../shared/schemas.ts';
import type { AuthState, SessionInfo } from '../../shared/types.ts';
import { all, get, insert, run } from '../db.ts';
import { record } from '../lib/audit.ts';
import {
  burnPasswordCheck,
  checkThrottle,
  clearFailures,
  clientIp,
  createSession,
  destroySession,
  hashPassword,
  noteFailure,
  requireAuth,
  resolveSession,
  rowToUser,
  verifyPassword,
} from '../lib/auth.ts';
import { body, HttpError, router } from '../lib/http.ts';
import { newId, nowISO } from '../lib/util.ts';

export const authRoutes = router();

authRoutes.get('/state', (c) => {
  const { n } = get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!;
  const session = n > 0 ? resolveSession(c) : null;
  return c.json<AuthState>({ needsSetup: n === 0, user: session?.user ?? null });
});

/** First-run only: creates the owner account. */
authRoutes.post('/setup', async (c) => {
  const data = await body(c, setupSchema);
  const { n } = get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!;
  if (n > 0) throw new HttpError(409, "L'application est déjà configurée");
  const id = newId();
  insert('users', {
    id,
    email: data.email,
    name: data.name,
    password_hash: await hashPassword(data.password),
    role: 'owner',
    color: '#6a4cff',
    created_at: nowISO(),
  });
  createSession(c, id);
  const user = rowToUser(get('SELECT * FROM users WHERE id = ?', id)!);
  c.set('user', user);
  record(c, { action: 'setup', entity: 'user', id, label: user.name });
  return c.json<AuthState>({ needsSetup: false, user });
});

authRoutes.post('/login', async (c) => {
  const data = await body(c, loginSchema);
  const keys = [`ip:${clientIp(c) ?? 'unknown'}`, `email:${data.email}`];
  checkThrottle(keys);
  const row = get<Record<string, unknown>>('SELECT * FROM users WHERE email = ?', data.email);
  if (!row) {
    await burnPasswordCheck(data.password);
    noteFailure(keys);
    throw new HttpError(401, 'E-mail ou mot de passe incorrect');
  }
  const ok = await verifyPassword(data.password, row.password_hash as string);
  if (!ok || !row.active) {
    noteFailure(keys);
    throw new HttpError(401, !ok ? 'E-mail ou mot de passe incorrect' : 'Ce compte est désactivé');
  }
  clearFailures(keys);
  createSession(c, row.id as string);
  run('UPDATE users SET last_seen_at = ? WHERE id = ?', nowISO(), row.id as string);
  const user = rowToUser(row);
  c.set('user', user);
  record(c, { action: 'login', entity: 'user', id: user.id, label: user.name, coalesce: true });
  return c.json<AuthState>({ needsSetup: false, user });
});

authRoutes.post('/logout', (c) => {
  destroySession(c);
  return c.json({ ok: true });
});

authRoutes.use('/me', requireAuth);
authRoutes.get('/me', (c) => c.json(c.get('user')));

authRoutes.use('/password', requireAuth);
authRoutes.post('/password', async (c) => {
  const data = await body(c, passwordChangeSchema);
  const user = c.get('user');
  const row = get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', user.id)!;
  if (!(await verifyPassword(data.current, row.password_hash))) {
    throw new HttpError(422, 'Mot de passe actuel incorrect', { current: 'Mot de passe actuel incorrect' });
  }
  run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(data.next), user.id);
  // Sign out every other device.
  run('DELETE FROM sessions WHERE user_id = ? AND id != ?', user.id, c.get('sessionId'));
  record(c, { action: 'password_changed', entity: 'user', id: user.id, label: user.name });
  return c.json({ ok: true });
});

authRoutes.use('/sessions/*', requireAuth);
authRoutes.use('/sessions', requireAuth);
authRoutes.get('/sessions', (c) => {
  const user = c.get('user');
  const rows = all<Record<string, string | null>>(
    'SELECT id, created_at, last_used_at, expires_at, ip, user_agent FROM sessions WHERE user_id = ? ORDER BY last_used_at DESC',
    user.id,
  );
  const current = c.get('sessionId');
  // Session ids are hashes; expose only a short prefix as a handle.
  return c.json<SessionInfo[]>(
    rows.map((r) => ({
      id: (r.id as string).slice(0, 16),
      created_at: r.created_at as string,
      last_used_at: r.last_used_at as string,
      expires_at: r.expires_at as string,
      ip: r.ip,
      user_agent: r.user_agent,
      current: r.id === current,
    })),
  );
});
authRoutes.delete('/sessions/:id', (c) => {
  const user = c.get('user');
  const prefix = c.req.param('id');
  if (!/^[a-f0-9]{16}$/.test(prefix)) throw new HttpError(400, 'Session invalide');
  run("DELETE FROM sessions WHERE user_id = ? AND substr(id, 1, 16) = ? AND id != ?", user.id, prefix, c.get('sessionId'));
  return c.json({ ok: true });
});
