// Thin fetch wrapper: JSON in/out, access token, CSRF header, per-tab client id, typed errors.
import { accessToken } from './supabase.ts';

/** Identifies this browser tab, so realtime echoes of our own changes can be skipped. */
export const CLIENT_ID = (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 36);

export class ApiError extends Error {
  status: number;
  fields: Record<string, string>;
  data: unknown;
  constructor(message: string, status: number, fields: Record<string, string> = {}, data: unknown = null) {
    super(message);
    this.status = status;
    this.fields = fields;
    this.data = data;
  }
}

type Listener = () => void;
const unauthorizedListeners = new Set<Listener>();
export function onUnauthorized(fn: Listener) {
  unauthorizedListeners.add(fn);
  return () => {
    unauthorizedListeners.delete(fn);
  };
}

export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal; keepalive?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = { 'x-mi-request': '1', 'x-mi-client': CLIENT_ID };
  const token = await accessToken();
  if (token) headers.authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (init.body instanceof FormData) body = init.body;
  else if (init.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(init.body);
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: init.method ?? 'GET', headers, body, credentials: 'same-origin', signal: init.signal, keepalive: init.keepalive });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError('Connexion au serveur impossible. Vérifiez votre réseau.', 0);
  }
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
  }
  if (!res.ok) {
    const err = (json as { error?: { message?: string; fields?: Record<string, string> } })?.error;
    if (res.status === 401 && !path.startsWith('/auth/')) unauthorizedListeners.forEach((fn) => fn());
    throw new ApiError(err?.message ?? `Erreur ${res.status}`, res.status, err?.fields ?? {}, json);
  }
  return json as T;
}

export const http = {
  get: <T>(path: string, signal?: AbortSignal) => api<T>(path, { signal }),
  post: <T>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: body ?? {} }),
  patch: <T>(path: string, body: unknown) => api<T>(path, { method: 'PATCH', body }),
  put: <T>(path: string, body: unknown) => api<T>(path, { method: 'PUT', body }),
  del: <T>(path: string, body?: unknown) => api<T>(path, { method: 'DELETE', body }),
};

/** Upload with progress (fetch has no upload progress events). */
export async function upload<T>(path: string, form: FormData, onProgress?: (ratio: number) => void): Promise<T> {
  const token = await accessToken();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api${path}`);
    xhr.setRequestHeader('x-mi-request', '1');
    xhr.setRequestHeader('x-mi-client', CLIENT_ID);
    if (token) xhr.setRequestHeader('authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      let json: unknown = null;
      try {
        json = JSON.parse(xhr.responseText);
      } catch {
        /* not json */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(json as T);
      else {
        const err = (json as { error?: { message?: string } })?.error;
        reject(new ApiError(err?.message ?? `Erreur ${xhr.status}`, xhr.status));
      }
    };
    xhr.onerror = () => reject(new ApiError('Envoi interrompu', 0));
    xhr.send(form);
  });
}

export function fileUrl(documentId: string, download = false) {
  return `/api/documents/${documentId}/file${download ? '?download=1' : ''}`;
}
