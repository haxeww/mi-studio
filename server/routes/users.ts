import { passwordResetSchema, userCreateSchema, userUpdateSchema } from '../../shared/schemas.ts';
import type { User } from '../../shared/types.ts';
import { SWATCHES } from '../../shared/constants.ts';
import { all, background, get, insert, update } from '../db.ts';
import { record } from '../lib/audit.ts';
import { endSessions, requireOwner, rowToUser, USER_COLUMNS } from '../lib/auth.ts';
import { body, forbidden, HttpError, notFound, router } from '../lib/http.ts';
import { authAdmin, broadcast } from '../lib/supabase.ts';
import { nowISO } from '../lib/util.ts';

export const userRoutes = router();

// Accounts are Supabase Auth users; this table holds the studio's view of them (role, colour, active).
const EMAIL_TAKEN = { email: 'Un compte existe déjà avec cet e-mail' };

async function signOutEverywhere(userId: string) {
  await endSessions(userId);
  background(broadcast('logout', { user_id: userId }));
}

userRoutes.get('/', async (c) => {
  const rows = await all(`SELECT ${USER_COLUMNS} FROM users ORDER BY created_at`);
  return c.json<User[]>(rows.map(rowToUser));
});

userRoutes.post('/', async (c) => {
  requireOwner(c);
  const data = await body(c, userCreateSchema);
  if (await get('SELECT 1 FROM users WHERE lower(email) = ?', data.email)) {
    throw new HttpError(409, EMAIL_TAKEN.email, EMAIL_TAKEN);
  }
  const { n } = (await get<{ n: number }>('SELECT COUNT(*) AS n FROM users'))!;
  const account = await authAdmin.createUser(data.email, data.password, data.name);
  try {
    await insert('users', {
      id: account.id,
      email: data.email,
      name: data.name,
      role: data.role,
      color: SWATCHES[n % SWATCHES.length],
      created_at: nowISO(),
    });
  } catch (err) {
    await authAdmin.deleteUser(account.id);
    throw err;
  }
  const user = rowToUser((await get(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, account.id))!);
  await record(c, { action: 'created', entity: 'user', id: user.id, label: user.name });
  return c.json(user, 201);
});

userRoutes.patch('/:id', async (c) => {
  const me = c.get('user');
  const id = c.req.param('id');
  const data = await body(c, userUpdateSchema);
  const target = await get(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, id);
  if (!target) throw notFound('Utilisateur');
  const isSelf = id === me.id;
  if (!isSelf && me.role !== 'owner') throw forbidden();
  if ((data.role !== undefined || data.active !== undefined) && me.role !== 'owner') throw forbidden();
  if (isSelf && (data.role === 'member' || data.active === false)) {
    throw new HttpError(400, 'Vous ne pouvez pas retirer vos propres droits administrateur');
  }
  const emailChanged = !!data.email && data.email !== String(target.email).toLowerCase();
  if (emailChanged && (await get('SELECT 1 FROM users WHERE lower(email) = ? AND id <> ?', data.email!, id))) {
    throw new HttpError(409, EMAIL_TAKEN.email, EMAIL_TAKEN);
  }
  const deactivated = data.active === false && !!target.active;
  const reactivated = data.active === true && !target.active;
  // Auth first: if it refuses (e.g. e-mail taken there), nothing changes here.
  if (emailChanged || deactivated || reactivated) {
    await authAdmin.updateUser(id, {
      email: emailChanged ? data.email! : undefined,
      // A banned user cannot sign in or refresh a session.
      ban_duration: deactivated ? '876000h' : reactivated ? 'none' : undefined,
    });
  }
  await update('users', id, {
    name: data.name,
    email: emailChanged ? data.email : undefined,
    color: data.color,
    role: data.role,
    active: data.active,
  });
  if (deactivated) await signOutEverywhere(id);
  const user = rowToUser((await get(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, id))!);
  await record(c, { action: deactivated ? 'deactivated' : 'updated', entity: 'user', id, label: user.name });
  return c.json(user);
});

userRoutes.post('/:id/password', async (c) => {
  requireOwner(c);
  const id = c.req.param('id');
  const data = await body(c, passwordResetSchema);
  const target = await get<{ name: string }>('SELECT name FROM users WHERE id = ?', id);
  if (!target) throw notFound('Utilisateur');
  await authAdmin.updateUser(id, { password: data.password });
  if (id !== c.get('user').id) await signOutEverywhere(id);
  await record(c, { action: 'password_reset', entity: 'user', id, label: target.name });
  return c.json({ ok: true });
});
