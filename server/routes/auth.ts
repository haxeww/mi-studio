// Sign-in itself happens in the browser with Supabase Auth; these routes cover first-run setup,
// the app's view of the signed-in user, password changes and the session list.
import { passwordChangeSchema, setupSchema } from '../../shared/schemas.ts';
import type { AuthState, SessionInfo } from '../../shared/types.ts';
import { all, get, hasAuthSchema, insert, run, tx } from '../db.ts';
import { record } from '../lib/audit.ts';
import { endSessions, requireAuth, resolveUser, rowToUser, USER_COLUMNS } from '../lib/auth.ts';
import { body, HttpError, router } from '../lib/http.ts';
import { authAdmin } from '../lib/supabase.ts';
import { nowISO } from '../lib/util.ts';

export const authRoutes = router();

const SETUP_LOCK = 727102;

authRoutes.get('/state', async (c) => {
  const { n } = (await get<{ n: number }>('SELECT COUNT(*) AS n FROM users'))!;
  const resolved = n > 0 ? await resolveUser(c) : null;
  return c.json<AuthState>({ needsSetup: n === 0, user: resolved?.user ?? null });
});

/** First run only: creates the owner account. The browser then signs in normally. */
authRoutes.post('/setup', async (c) => {
  const data = await body(c, setupSchema);
  const user = await tx(async () => {
    await run(`SELECT pg_advisory_xact_lock(${SETUP_LOCK})`);
    const { n } = (await get<{ n: number }>('SELECT COUNT(*) AS n FROM users'))!;
    if (n > 0) throw new HttpError(409, "L'application est déjà configurée");
    const account = await authAdmin.createUser(data.email, data.password, data.name);
    try {
      await insert('users', { id: account.id, email: data.email, name: data.name, role: 'owner', color: '#6a4cff', created_at: nowISO() });
    } catch (err) {
      await authAdmin.deleteUser(account.id);
      throw err;
    }
    return rowToUser((await get(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, account.id))!);
  });
  c.set('user', user);
  await record(c, { action: 'setup', entity: 'user', id: user.id, label: user.name });
  return c.json({ ok: true });
});

authRoutes.use('/me', requireAuth);
authRoutes.get('/me', (c) => c.json(c.get('user')));

/** Called by the browser right after a successful sign-in (journal + last seen). */
authRoutes.use('/signed-in', requireAuth);
authRoutes.post('/signed-in', async (c) => {
  const user = c.get('user');
  await run('UPDATE users SET last_seen_at = ? WHERE id = ?', nowISO(), user.id);
  await record(c, { action: 'login', entity: 'user', id: user.id, label: user.name, coalesce: true });
  return c.json<AuthState>({ needsSetup: false, user });
});

authRoutes.use('/password', requireAuth);
authRoutes.post('/password', async (c) => {
  const data = await body(c, passwordChangeSchema);
  const user = c.get('user');
  if (!(await authAdmin.checkPassword(user.email, data.current))) {
    throw new HttpError(422, 'Mot de passe actuel incorrect', { current: 'Mot de passe actuel incorrect' });
  }
  await authAdmin.updateUser(user.id, { password: data.next });
  // Sign out every other device.
  await endSessions(user.id, c.get('sessionId'));
  await record(c, { action: 'password_changed', entity: 'user', id: user.id, label: user.name });
  return c.json({ ok: true });
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const iso = (v: unknown) => (v ? new Date(v as string | Date).toISOString() : null);

authRoutes.use('/sessions/*', requireAuth);
authRoutes.use('/sessions', requireAuth);
authRoutes.get('/sessions', async (c) => {
  if (!hasAuthSchema) return c.json<SessionInfo[]>([]);
  const user = c.get('user');
  const rows = await all<Record<string, unknown>>(
    `SELECT id::text AS id, created_at, COALESCE(refreshed_at::timestamptz, updated_at, created_at) AS last_used_at,
            not_after, host(ip) AS ip, user_agent
     FROM auth.sessions WHERE user_id = ?::uuid ORDER BY 3 DESC`,
    user.id,
  );
  const current = c.get('sessionId');
  return c.json<SessionInfo[]>(
    rows.map((r) => ({
      id: r.id as string,
      created_at: iso(r.created_at)!,
      last_used_at: iso(r.last_used_at)!,
      expires_at: iso(r.not_after),
      ip: (r.ip as string) ?? null,
      user_agent: (r.user_agent as string) ?? null,
      current: r.id === current,
    })),
  );
});
authRoutes.delete('/sessions/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  if (!UUID.test(id)) throw new HttpError(400, 'Session invalide');
  if (id === c.get('sessionId')) throw new HttpError(400, 'Utilisez « Se déconnecter » pour la session en cours');
  if (hasAuthSchema) await run('DELETE FROM auth.sessions WHERE id = ?::uuid AND user_id = ?::uuid', id, user.id);
  return c.json({ ok: true });
});
