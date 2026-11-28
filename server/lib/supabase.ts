// Server-side calls to Supabase services, authenticated with the secret key.
// New-format keys are not JWTs: they go in the `apikey` header only.
import { env } from '../env.ts';
import { HttpError } from './http.ts';

export async function supabaseFetch(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('apikey', env.secretKey);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(init.json);
  }
  return fetch(`${env.supabaseUrl}${path}`, { ...init, headers, body });
}

async function failure(res: Response, what: string): Promise<never> {
  const text = await res.text().catch(() => '');
  let message = text;
  try {
    const j = JSON.parse(text) as { msg?: string; message?: string; error_description?: string; error?: string };
    message = j.msg ?? j.message ?? j.error_description ?? j.error ?? text;
  } catch {
    /* not json */
  }
  console.error(`[supabase] ${what} failed: ${res.status} ${message}`);
  throw Object.assign(new HttpError(res.status >= 500 ? 502 : res.status, message || `${what} failed`), { upstream: res.status });
}

// Auth (admin API)
export interface AuthUser {
  id: string;
  email: string;
}

export const authAdmin = {
  async createUser(email: string, password: string, name: string): Promise<AuthUser> {
    const res = await supabaseFetch('/auth/v1/admin/users', {
      method: 'POST',
      json: { email, password, email_confirm: true, user_metadata: { name } },
    });
    if (res.status === 422 || res.status === 409) {
      const text = await res.text();
      if (/already|exists|registered/i.test(text)) {
        throw new HttpError(409, 'Un compte existe déjà avec cet e-mail', { email: 'Un compte existe déjà avec cet e-mail' });
      }
      if (/password/i.test(text)) throw new HttpError(422, 'Mot de passe refusé par le service', { password: 'Mot de passe trop faible' });
      throw new HttpError(422, 'Compte refusé par le service');
    }
    if (!res.ok) await failure(res, 'create user');
    const u = (await res.json()) as AuthUser;
    return { id: u.id, email: u.email };
  },

  async updateUser(id: string, patch: { email?: string; password?: string; ban_duration?: string; user_metadata?: Record<string, unknown> }) {
    const res = await supabaseFetch(`/auth/v1/admin/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      json: patch.email ? { ...patch, email_confirm: true } : patch,
    });
    if (res.status === 422 && patch.email) {
      throw new HttpError(409, 'Un compte existe déjà avec cet e-mail', { email: 'Un compte existe déjà avec cet e-mail' });
    }
    if (!res.ok) await failure(res, 'update user');
  },

  async deleteUser(id: string) {
    const res = await supabaseFetch(`/auth/v1/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) await failure(res, 'delete user');
  },

  /** Checks a password without keeping the session it opens. */
  async checkPassword(email: string, password: string): Promise<boolean> {
    const res = await fetch(`${env.supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: env.publishableKey, 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (res.status === 400 || res.status === 401) return false;
    if (!res.ok) await failure(res, 'password check');
    const { access_token } = (await res.json()) as { access_token: string };
    await fetch(`${env.supabaseUrl}/auth/v1/logout?scope=local`, {
      method: 'POST',
      headers: { apikey: env.publishableKey, authorization: `Bearer ${access_token}` },
    }).catch(() => {});
    return true;
  },
};

// Storage
const objectPath = (bucket: string, key: string) => `/storage/v1/object/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;

export const storage = {
  async put(bucket: string, key: string, body: BodyInit, contentType: string) {
    const res = await supabaseFetch(objectPath(bucket, key), {
      method: 'POST',
      headers: { 'content-type': contentType, 'x-upsert': 'false', 'cache-control': 'private, max-age=0' },
      body,
    });
    if (!res.ok) await failure(res, `upload ${bucket}`);
  },

  /** Streams an object; null when missing. */
  async get(bucket: string, key: string): Promise<Response | null> {
    const res = await supabaseFetch(objectPath(bucket, key));
    if (res.status === 404 || res.status === 400) {
      await res.body?.cancel();
      return null;
    }
    if (!res.ok) await failure(res, `download ${bucket}`);
    return res;
  },

  async remove(bucket: string, keys: string[]) {
    if (!keys.length) return;
    const res = await supabaseFetch(`/storage/v1/object/${bucket}`, { method: 'DELETE', json: { prefixes: keys } });
    if (!res.ok && res.status !== 404) await failure(res, `delete ${bucket}`);
  },

  async list(bucket: string, prefix = ''): Promise<{ name: string; size: number; created_at: string }[]> {
    const res = await supabaseFetch(`/storage/v1/object/list/${bucket}`, {
      method: 'POST',
      json: { prefix, limit: 1000, offset: 0, sortBy: { column: 'name', order: 'desc' } },
    });
    if (!res.ok) await failure(res, `list ${bucket}`);
    const rows = (await res.json()) as { name: string; id: string | null; created_at: string; metadata: { size?: number } | null }[];
    return rows.filter((r) => r.id).map((r) => ({ name: r.name, size: r.metadata?.size ?? 0, created_at: r.created_at }));
  },
};

// Realtime: server-originated broadcasts on the private "studio" channel.
export const REALTIME_TOPIC = 'studio';

export async function broadcast(event: string, payload: unknown) {
  let res = await supabaseFetch(`/realtime/v1/api/broadcast/${REALTIME_TOPIC}/events/${encodeURIComponent(event)}?private=true`, {
    method: 'POST',
    json: payload,
  });
  if (res.status === 404) {
    // Older Realtime servers only have the batch endpoint.
    await res.body?.cancel();
    res = await supabaseFetch('/realtime/v1/api/broadcast', {
      method: 'POST',
      json: { messages: [{ topic: REALTIME_TOPIC, event, payload, private: true }] },
    });
  }
  if (!res.ok) await failure(res, 'broadcast');
  await res.body?.cancel();
}
