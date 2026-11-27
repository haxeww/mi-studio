// Password hashing (scrypt), cookie sessions, and route guards.
import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { User } from '../../shared/types.ts';
import { get, run } from '../db.ts';
import { env } from '../env.ts';
import { forbidden, HttpError, type AppEnv, type Ctx } from './http.ts';
import { bool, nowISO } from './util.ts';

export const SESSION_COOKIE = 'mi_session';
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, keylen: 64 };

function scryptAsync(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password.normalize('NFKC'), salt, SCRYPT.keylen, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: 128 * 1024 * 1024,
  });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, saltB64, keyB64] = stored.split('$');
  if (algo !== 'scrypt' || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scryptAsync(password.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: 128 * 1024 * 1024,
  });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** Constant-time dummy check so unknown e-mails take as long as wrong passwords. */
let dummyHash: string | null = null;
export async function burnPasswordCheck(password: string) {
  dummyHash ??= await hashPassword('dummy-password-for-timing');
  await verifyPassword(password, dummyHash);
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function clientIp(c: Ctx): string | null {
  if (env.trustProxy) {
    const fwd = c.req.header('x-forwarded-for');
    if (fwd) return fwd.split(',')[0].trim();
    const real = c.req.header('x-real-ip');
    if (real) return real;
  }
  try {
    return getConnInfo(c).remote.address ?? null;
  } catch {
    return null;
  }
}

export function isHttps(c: Ctx): boolean {
  if (env.trustProxy && c.req.header('x-forwarded-proto') === 'https') return true;
  return new URL(c.req.url).protocol === 'https:';
}

export function createSession(c: Ctx, userId: string) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + env.sessionDays * 86400_000);
  run(
    `INSERT INTO sessions (id, user_id, created_at, last_used_at, expires_at, ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    sha256(token),
    userId,
    now.toISOString(),
    now.toISOString(),
    expires.toISOString(),
    clientIp(c),
    (c.req.header('user-agent') ?? '').slice(0, 300),
  );
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isHttps(c),
    path: '/',
    maxAge: env.sessionDays * 86400,
  });
}

export function destroySession(c: Ctx) {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) run('DELETE FROM sessions WHERE id = ?', sha256(token));
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export function rowToUser(row: Record<string, unknown>): User {
  return {
    id: row.id as string,
    email: row.email as string,
    name: row.name as string,
    role: row.role as User['role'],
    color: row.color as string,
    active: bool(row.active),
    created_at: row.created_at as string,
    last_seen_at: (row.last_seen_at as string) ?? null,
  };
}

export const USER_COLUMNS = 'id, email, name, role, color, active, created_at, last_seen_at';

/** Resolves the session cookie; returns null when absent/expired. */
export function resolveSession(c: Ctx): { user: User; sessionId: string } | null {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token || token.length > 100) return null;
  const id = sha256(token);
  const row = get<Record<string, unknown>>(
    `SELECT s.id AS sid, s.expires_at, s.last_used_at, u.id, u.email, u.name, u.role, u.color, u.active, u.created_at, u.last_seen_at
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
    id,
  );
  if (!row) return null;
  if ((row.expires_at as string) < nowISO() || !bool(row.active)) {
    run('DELETE FROM sessions WHERE id = ?', id);
    return null;
  }
  // Sliding expiration, written at most every 10 minutes.
  if (Date.now() - Date.parse(row.last_used_at as string) > 10 * 60_000) {
    const now = new Date();
    run(
      'UPDATE sessions SET last_used_at = ?, expires_at = ? WHERE id = ?',
      now.toISOString(),
      new Date(now.getTime() + env.sessionDays * 86400_000).toISOString(),
      id,
    );
    run('UPDATE users SET last_seen_at = ? WHERE id = ?', now.toISOString(), row.id as string);
  }
  return { user: rowToUser(row), sessionId: id };
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = resolveSession(c);
  if (!session) throw new HttpError(401, 'Session expirée, reconnectez-vous');
  c.set('user', session.user);
  c.set('sessionId', session.sessionId);
  c.set('clientId', (c.req.header('x-mi-client') ?? c.req.query('client') ?? '').slice(0, 64) || null);
  await next();
};

export function requireOwner(c: Ctx) {
  if (c.get('user').role !== 'owner') throw forbidden('Réservé aux administrateurs du studio');
}

// Login throttling (in memory, per IP and per e-mail)
const attempts = new Map<string, { count: number; first: number }>();
const WINDOW = 15 * 60_000;
const MAX_ATTEMPTS = 8;

export function checkThrottle(keys: string[]) {
  const now = Date.now();
  for (const k of keys) {
    const a = attempts.get(k);
    if (a && now - a.first < WINDOW && a.count >= MAX_ATTEMPTS) {
      const wait = Math.ceil((WINDOW - (now - a.first)) / 60_000);
      throw new HttpError(429, `Trop de tentatives. Réessayez dans ${wait} min.`);
    }
  }
}
export function noteFailure(keys: string[]) {
  const now = Date.now();
  for (const k of keys) {
    const a = attempts.get(k);
    if (!a || now - a.first > WINDOW) attempts.set(k, { count: 1, first: now });
    else a.count++;
  }
}
export function clearFailures(keys: string[]) {
  for (const k of keys) attempts.delete(k);
}
setInterval(() => {
  const now = Date.now();
  for (const [k, a] of attempts) if (now - a.first > WINDOW) attempts.delete(k);
  run('DELETE FROM sessions WHERE expires_at < ?', nowISO());
}, 10 * 60_000).unref();
