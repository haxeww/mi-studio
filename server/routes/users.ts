import { passwordResetSchema, userCreateSchema, userUpdateSchema } from '../../shared/schemas.ts';
import type { User } from '../../shared/types.ts';
import { all, get, insert, run, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { hashPassword, requireOwner, rowToUser, USER_COLUMNS } from '../lib/auth.ts';
import { body, forbidden, HttpError, notFound, router } from '../lib/http.ts';
import { hub } from '../lib/realtime.ts';
import { newId, nowISO } from '../lib/util.ts';
import { SWATCHES } from '../../shared/constants.ts';

export const userRoutes = router();

userRoutes.get('/', (c) => {
  const rows = all(`SELECT ${USER_COLUMNS} FROM users ORDER BY created_at`);
  return c.json<User[]>(rows.map(rowToUser));
});

userRoutes.post('/', async (c) => {
  requireOwner(c);
  const data = await body(c, userCreateSchema);
  if (get('SELECT 1 FROM users WHERE email = ?', data.email)) {
    throw new HttpError(409, 'Un compte existe déjà avec cet e-mail', { email: 'Un compte existe déjà avec cet e-mail' });
  }
  const { n } = get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!;
  const id = newId();
  insert('users', {
    id,
    email: data.email,
    name: data.name,
    password_hash: await hashPassword(data.password),
    role: data.role,
    color: SWATCHES[n % SWATCHES.length],
    created_at: nowISO(),
  });
  const user = rowToUser(get(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, id)!);
  record(c, { action: 'created', entity: 'user', id, label: user.name });
  return c.json(user, 201);
});

userRoutes.patch('/:id', async (c) => {
  const me = c.get('user');
  const id = c.req.param('id');
  const data = await body(c, userUpdateSchema);
  const target = get(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, id);
  if (!target) throw notFound('Utilisateur');
  const isSelf = id === me.id;
  if (!isSelf && me.role !== 'owner') throw forbidden();
  if ((data.role !== undefined || data.active !== undefined) && me.role !== 'owner') throw forbidden();
  if (isSelf && (data.role === 'member' || data.active === false)) {
    throw new HttpError(400, 'Vous ne pouvez pas retirer vos propres droits administrateur');
  }
  if (data.email && get('SELECT 1 FROM users WHERE email = ? AND id != ?', data.email, id)) {
    throw new HttpError(409, 'Un compte existe déjà avec cet e-mail', { email: 'Un compte existe déjà avec cet e-mail' });
  }
  update('users', id, {
    name: data.name,
    email: data.email,
    color: data.color,
    role: data.role,
    active: data.active,
  });
  if (data.active === false) {
    run('DELETE FROM sessions WHERE user_id = ?', id);
    hub.disconnectUser(id);
  }
  const user = rowToUser(get(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, id)!);
  record(c, { action: data.active === false ? 'deactivated' : 'updated', entity: 'user', id, label: user.name });
  return c.json(user);
});

userRoutes.post('/:id/password', async (c) => {
  requireOwner(c);
  const id = c.req.param('id');
  const data = await body(c, passwordResetSchema);
  const target = get<{ name: string }>('SELECT name FROM users WHERE id = ?', id);
  if (!target) throw notFound('Utilisateur');
  run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(data.password), id);
  if (id !== c.get('user').id) {
    run('DELETE FROM sessions WHERE user_id = ?', id);
    hub.disconnectUser(id);
  }
  record(c, { action: 'password_reset', entity: 'user', id, label: target.name });
  return c.json({ ok: true });
});
