// Supabase Auth access tokens, verified locally against the project's JWKS, and route guards.
// The browser signs in with supabase-js and sends its access token as a Bearer header; plain
// GET navigations (<img>, <iframe>, downloads) carry it in the `mi_at` cookie instead.
import { createLocalJWKSet, decodeJwt, jwtVerify, type JSONWebKeySet, type JWTPayload } from 'jose';
import type { MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import type { User } from '../../shared/types.ts';
import { background, get, hasAuthSchema, run } from '../db.ts';
import { env } from '../env.ts';
import { forbidden, HttpError, type AppEnv, type Ctx } from './http.ts';
import { bool, nowISO } from './util.ts';

export const TOKEN_COOKIE = 'mi_at';

interface Jwks {
  verify: ReturnType<typeof createLocalJWKSet>;
  empty: boolean;
  at: number;
}
let jwks: Jwks | null = null;

async function loadJwks(force = false): Promise<Jwks> {
  if (jwks && !force && Date.now() - jwks.at < 3600_000) return jwks;
  const res = await fetch(`${env.supabaseUrl}/auth/v1/.well-known/jwks.json`, { headers: { apikey: env.publishableKey } });
  if (!res.ok) {
    if (jwks) return jwks;
    throw new Error(`JWKS fetch failed: ${res.status}`);
  }
  const set = (await res.json()) as JSONWebKeySet;
  jwks = { verify: createLocalJWKSet(set), empty: !set.keys?.length, at: Date.now() };
  return jwks;
}

export interface TokenClaims {
  sub: string;
  sessionId: string | null;
}

const claimsOf = (p: JWTPayload): TokenClaims | null =>
  typeof p.sub === 'string' && p.role === 'authenticated'
    ? { sub: p.sub, sessionId: typeof p.session_id === 'string' ? p.session_id : null }
    : null;

export async function verifyAccessToken(token: string): Promise<TokenClaims | null> {
  if (!token || token.length > 4096) return null;
  let keys = await loadJwks();
  if (!keys.empty) {
    const opts = { issuer: `${env.supabaseUrl}/auth/v1`, audience: 'authenticated' };
    try {
      return claimsOf((await jwtVerify(token, keys.verify, opts)).payload);
    } catch (err) {
      // Signing keys were rotated since we cached them: refresh once.
      if ((err as { code?: string }).code !== 'ERR_JWKS_NO_MATCHING_KEY' || Date.now() - keys.at < 60_000) return null;
      keys = await loadJwks(true);
      try {
        return claimsOf((await jwtVerify(token, keys.verify, opts)).payload);
      } catch {
        return null;
      }
    }
  }
  // Projects still on a shared JWT secret publish no keys: ask Auth to validate the token.
  const res = await fetch(`${env.supabaseUrl}/auth/v1/user`, {
    headers: { apikey: env.publishableKey, authorization: `Bearer ${token}` },
  });
  await res.body?.cancel();
  if (!res.ok) return null;
  try {
    return claimsOf(decodeJwt(token));
  } catch {
    return null;
  }
}

export function readToken(c: Ctx): string | null {
  const header = c.req.header('authorization');
  if (header?.startsWith('Bearer ')) return header.slice(7).trim();
  // The cookie only authenticates reads: writes always need the header (and the CSRF header).
  if (c.req.method === 'GET' || c.req.method === 'HEAD') return getCookie(c, TOKEN_COOKIE) ?? null;
  return null;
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

/** Resolves the request's token to an active user with a live session; null otherwise. */
export async function resolveUser(c: Ctx): Promise<{ user: User; sessionId: string | null } | null> {
  const token = readToken(c);
  if (!token) return null;
  const claims = await verifyAccessToken(token);
  if (!claims) return null;
  // A revoked session (sign-out elsewhere, password change, deactivation) stops working at once,
  // not when its access token expires.
  const row = hasAuthSchema
    ? await get(
        `SELECT ${USER_COLUMNS}, EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id = ?::uuid AND s.user_id = ?::uuid) AS live
         FROM users WHERE id = ?`,
        claims.sessionId,
        claims.sub,
        claims.sub,
      )
    : await get(`SELECT ${USER_COLUMNS}, true AS live FROM users WHERE id = ?`, claims.sub);
  if (!row || !bool(row.active) || !row.live) return null;
  const lastSeen = row.last_seen_at as string | null;
  if (!lastSeen || Date.now() - Date.parse(lastSeen) > 10 * 60_000) {
    background(run('UPDATE users SET last_seen_at = ? WHERE id = ?', nowISO(), claims.sub));
  }
  return { user: rowToUser(row), sessionId: claims.sessionId };
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const resolved = await resolveUser(c);
  if (!resolved) throw new HttpError(401, 'Session expirée, reconnectez-vous');
  c.set('user', resolved.user);
  c.set('sessionId', resolved.sessionId);
  c.set('clientId', (c.req.header('x-mi-client') ?? '').slice(0, 64) || null);
  await next();
};

export function requireOwner(c: Ctx) {
  if (c.get('user').role !== 'owner') throw forbidden('Réservé aux administrateurs du studio');
}

/** Ends every Supabase session of a user (optionally keeping one). */
export async function endSessions(userId: string, keep: string | null = null) {
  if (!hasAuthSchema) return;
  if (keep) await run('DELETE FROM auth.sessions WHERE user_id = ?::uuid AND id <> ?::uuid', userId, keep);
  else await run('DELETE FROM auth.sessions WHERE user_id = ?::uuid', userId);
}
