// In-process stand-ins for the Supabase services the API talks to, for tests only:
// a Postgres (PGlite) with the bits of the auth/realtime/storage schemas we rely on,
// and an HTTP server speaking the Auth admin, Storage and Realtime broadcast endpoints.
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';

const SUPABASE_SCHEMAS = `
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE SCHEMA auth;
  CREATE TABLE auth.sessions (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    refreshed_at timestamp,
    not_after timestamptz,
    ip inet,
    user_agent text
  );
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
    AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  CREATE SCHEMA realtime;
  CREATE TABLE realtime.messages (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, topic text, payload jsonb);
  ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
  CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('realtime.topic', true) $$;
  CREATE SCHEMA storage;
  CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, public boolean, file_size_limit bigint);
`;

interface AuthAccount {
  id: string;
  email: string;
  password: string;
  banned: boolean;
}

export async function startFakeSupabase() {
  // Postgres
  const db = await PGlite.create();
  await db.exec(SUPABASE_SCHEMAS);
  const pgPort = 20000 + Math.floor(Math.random() * 20000);
  const pg = new PGLiteSocketServer({ db, port: pgPort, host: '127.0.0.1' });
  await pg.start();

  // Keys
  const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'ES256', use: 'sig' };

  const accounts = new Map<string, AuthAccount>();
  const objects = new Map<string, { body: Buffer; type: string; at: string }>();
  const broadcasts: { event: string; payload: unknown }[] = [];
  /** Requests received by the fake push service (endpoints under /push/). */
  const pushes: { device: string; headers: http.IncomingHttpHeaders; body: Buffer }[] = [];
  /** Devices whose subscription the fake push service considers expired. */
  const expiredDevices = new Set<string>();
  let url = '';

  async function sign(account: AuthAccount, sessionId: string, key: CryptoKey = privateKey) {
    return new SignJWT({ role: 'authenticated', session_id: sessionId, email: account.email })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
      .setSubject(account.id)
      .setAudience('authenticated')
      .setIssuer(`${url}/auth/v1`)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(key);
  }

  /** Opens a session the way Supabase Auth does (a row in auth.sessions) and returns its token. */
  async function signIn(email: string, password: string): Promise<string | null> {
    const account = [...accounts.values()].find((a) => a.email === email.toLowerCase());
    if (!account || account.password !== password || account.banned) return null;
    const sessionId = randomUUID();
    await db.query('INSERT INTO auth.sessions (id, user_id, ip, user_agent) VALUES ($1, $2, $3, $4)', [sessionId, account.id, '127.0.0.1', 'smoke-test']);
    return sign(account, sessionId);
  }

  const userJson = (a: AuthAccount) => ({
    id: a.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: a.email,
    app_metadata: { provider: 'email' },
    user_metadata: {},
    created_at: new Date().toISOString(),
  });

  const readBody = (req: http.IncomingMessage) =>
    new Promise<Buffer>((resolve) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => resolve(Buffer.concat(chunks)));
    });

  const server = http.createServer(async (req, res) => {
    // Browsers (dev stack) call Auth directly from another origin.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return void res.writeHead(204).end();
    const u = new URL(req.url ?? '/', 'http://x');
    const raw = await readBody(req);
    const json = () => JSON.parse(raw.toString() || 'null');
    const send = (status: number, body?: unknown, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type });
      res.end(body === undefined ? '' : Buffer.isBuffer(body) ? body : JSON.stringify(body));
    };
    const p = u.pathname;
    const secret = req.headers.apikey === 'sb_secret_test';
    try {
      if (p === '/auth/v1/.well-known/jwks.json') return send(200, { keys: [jwk] });
      if (p === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') {
        const { email, password } = json();
        const token = await signIn(email, password);
        if (!token) return send(400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
        // Shaped like a real session, so supabase-js in a browser can sign in against this fake.
        const account = [...accounts.values()].find((a) => a.email === String(email).toLowerCase())!;
        return send(200, {
          access_token: token,
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          refresh_token: randomUUID(),
          user: userJson(account),
        });
      }
      if (p === '/auth/v1/user') {
        const id = JSON.parse(Buffer.from(String(req.headers.authorization ?? '').split('.')[1] ?? '', 'base64url').toString() || '{}').sub;
        const account = accounts.get(id);
        return account ? send(200, userJson(account)) : send(401, { msg: 'invalid token' });
      }
      if (p === '/auth/v1/logout') return send(204);
      const push = /^\/push\/([\w-]+)$/.exec(p);
      if (push && req.method === 'POST') {
        if (expiredDevices.has(push[1])) return send(410, {});
        pushes.push({ device: push[1], headers: req.headers, body: raw });
        return send(201);
      }
      if (p.startsWith('/auth/v1/admin/') && !secret) return send(401, { msg: 'bad key' });
      if (p === '/auth/v1/admin/users' && req.method === 'POST') {
        const { email, password } = json();
        if ([...accounts.values()].some((a) => a.email === email)) return send(422, { msg: 'A user with this email address has already been registered' });
        const account = { id: randomUUID(), email, password, banned: false };
        accounts.set(account.id, account);
        return send(200, { id: account.id, email });
      }
      const m = /^\/auth\/v1\/admin\/users\/([^/]+)$/.exec(p);
      if (m) {
        const account = accounts.get(m[1]);
        if (!account) return send(404, { msg: 'User not found' });
        if (req.method === 'DELETE') {
          accounts.delete(account.id);
          return send(200, {});
        }
        const patch = json();
        if (patch.email) account.email = patch.email;
        if (patch.password) account.password = patch.password;
        if (patch.ban_duration) account.banned = patch.ban_duration !== 'none';
        return send(200, { id: account.id, email: account.email });
      }
      const b = /^\/realtime\/v1\/api\/broadcast\/([^/]+)\/events\/([^/]+)$/.exec(p);
      if (b) {
        if (!secret || u.searchParams.get('private') !== 'true') return send(401, {});
        broadcasts.push({ event: decodeURIComponent(b[2]), payload: json() });
        return send(202);
      }
      if (p.startsWith('/storage/v1/') && !secret) return send(401, {});
      const list = /^\/storage\/v1\/object\/list\/([^/]+)$/.exec(p);
      if (list) {
        const prefix = `${list[1]}/`;
        const rows = [...objects.entries()]
          .filter(([k]) => k.startsWith(prefix))
          .map(([k, o]) => ({ name: k.slice(prefix.length), id: k, created_at: o.at, metadata: { size: o.body.length } }));
        return send(200, rows);
      }
      const bucketOnly = /^\/storage\/v1\/object\/([^/]+)$/.exec(p);
      if (bucketOnly && req.method === 'DELETE') {
        for (const key of json().prefixes as string[]) objects.delete(`${bucketOnly[1]}/${key}`);
        return send(200, []);
      }
      const obj = /^\/storage\/v1\/object\/([^/]+)\/(.+)$/.exec(p);
      if (obj) {
        const key = `${obj[1]}/${decodeURIComponent(obj[2])}`;
        if (req.method === 'POST') {
          if (objects.has(key)) return send(400, { statusCode: '409', error: 'Duplicate' });
          objects.set(key, { body: raw, type: String(req.headers['content-type']), at: new Date().toISOString() });
          return send(200, { Key: key });
        }
        const o = objects.get(key);
        if (!o) return send(400, { statusCode: '404', error: 'not_found' });
        res.writeHead(200, { 'content-type': o.type, 'content-length': o.body.length });
        return res.end(o.body);
      }
      send(404, { msg: `fake supabase: no route ${req.method} ${p}` });
    } catch (err) {
      send(500, { msg: String(err) });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    url,
    databaseUrl: `postgres://postgres:postgres@127.0.0.1:${pgPort}/postgres`,
    db,
    accounts,
    objects,
    broadcasts,
    pushes,
    expiredDevices,
    signIn,
    /** A token signed by a key the JWKS does not publish. */
    async forgedToken(email: string) {
      const account = [...accounts.values()].find((a) => a.email === email)!;
      const { privateKey: other } = await generateKeyPair('ES256');
      return sign(account, randomUUID(), other);
    },
    async stop() {
      server.close();
      await pg.stop();
      await db.close();
    },
  };
}
