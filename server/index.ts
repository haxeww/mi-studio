import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { db } from './db.ts';
import { env } from './env.ts';
import { isHttps, requireAuth } from './lib/auth.ts';
import { scheduleBackups } from './lib/backup.ts';
import { HttpError, type AppEnv } from './lib/http.ts';
import { authRoutes } from './routes/auth.ts';
import { categoryRoutes } from './routes/categories.ts';
import { clientRoutes } from './routes/clients.ts';
import { documentRoutes } from './routes/documents.ts';
import { eventRoutes } from './routes/events.ts';
import { insightRoutes } from './routes/insights.ts';
import { invoiceRoutes } from './routes/invoices.ts';
import { noteRoutes } from './routes/notes.ts';
import { projectRoutes } from './routes/projects.ts';
import { sheetRoutes } from './routes/sheets.ts';
import { systemRoutes } from './routes/system.ts';
import { userRoutes } from './routes/users.ts';
import { vaultRoutes } from './routes/vault.ts';

const app = new Hono<AppEnv>();

// Security headers (set only when a handler did not set its own)
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

app.use('*', async (c, next) => {
  await next();
  const h = c.res.headers;
  const set = (k: string, v: string) => {
    if (!h.has(k)) h.set(k, v);
  };
  set('X-Content-Type-Options', 'nosniff');
  set('Referrer-Policy', 'same-origin');
  set('X-Frame-Options', 'SAMEORIGIN');
  set('Cross-Origin-Opener-Policy', 'same-origin');
  set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  set('Content-Security-Policy', CSP);
  if (isHttps(c)) set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
});

const gzip = compress();
app.use('*', (c, next) => (c.req.path === '/api/realtime' || c.req.path.endsWith('/file') ? next() : gzip(c, next)));

// CSRF: state-changing API calls must come from our own pages
app.use('/api/*', async (c, next) => {
  const method = c.req.method;
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    if (c.req.header('x-mi-request') !== '1') throw new HttpError(403, 'Requête refusée');
    const origin = c.req.header('origin');
    if (origin) {
      const host = (env.trustProxy && c.req.header('x-forwarded-host')) || c.req.header('host');
      let originHost = '';
      try {
        originHost = new URL(origin).host;
      } catch {
        /* invalid origin */
      }
      if (originHost !== host) throw new HttpError(403, 'Origine refusée');
    }
  }
  c.header('Cache-Control', 'no-store');
  await next();
});

// API
app.get('/api/health', (c) => c.json({ ok: true }));
app.route('/api/auth', authRoutes);
app.use('/api/*', async (c, next) => (c.req.path.startsWith('/api/auth/') ? next() : requireAuth(c, next)));
app.route('/api/users', userRoutes);
app.route('/api/clients', clientRoutes);
app.route('/api/categories', categoryRoutes);
app.route('/api/projects', projectRoutes);
app.route('/api/invoices', invoiceRoutes);
app.route('/api/notes', noteRoutes);
app.route('/api/sheets', sheetRoutes);
app.route('/api/events', eventRoutes);
app.route('/api/documents', documentRoutes);
app.route('/api/vault', vaultRoutes);
app.route('/api', insightRoutes);
app.route('/api', systemRoutes);
app.all('/api/*', (c) => c.json({ error: { message: 'Route inconnue' } }, 404));

// Interface (built SPA)
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

app.get('*', async (c) => {
  if (!fs.existsSync(env.distDir)) {
    return c.text('Frontend not built. Run "npm run build", or "npm run dev" for development.', 503);
  }
  let rel: string;
  try {
    rel = decodeURIComponent(new URL(c.req.url).pathname);
  } catch {
    return c.text('Bad request', 400);
  }
  const target = path.normalize(path.join(env.distDir, rel));
  const inside = target.startsWith(env.distDir + path.sep);
  if (inside && fs.existsSync(target) && fs.statSync(target).isFile()) {
    const ext = path.extname(target).toLowerCase();
    c.header('Content-Type', MIME[ext] ?? 'application/octet-stream');
    c.header('Cache-Control', rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    return c.body(await fs.promises.readFile(target));
  }
  if (path.extname(rel)) return c.text('Not found', 404);
  c.header('Content-Type', MIME['.html']);
  c.header('Cache-Control', 'no-cache');
  return c.body(await fs.promises.readFile(path.join(env.distDir, 'index.html')));
});

// Errors
app.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: { message: err.message, fields: err.fields } }, err.status as ContentfulStatusCode);
  }
  const msg = String((err as Error)?.message ?? '');
  if (/FOREIGN KEY constraint failed/.test(msg)) {
    return c.json({ error: { message: 'Élément lié introuvable ou encore utilisé ailleurs' } }, 409);
  }
  if (/UNIQUE constraint failed/.test(msg)) {
    return c.json({ error: { message: 'Cet élément existe déjà' } }, 409);
  }
  console.error(`[error] ${c.req.method} ${c.req.path}`, err);
  return c.json({ error: { message: 'Erreur interne du serveur' } }, 500);
});

// Boot
scheduleBackups();
const server = serve({ fetch: app.fetch, port: env.port, hostname: env.host }, (info) => {
  console.log(`Listening on http://${env.host ?? 'localhost'}:${info.port}`);
  console.log(`Data directory: ${env.dataDir}`);
});

function shutdown() {
  console.log('Shutting down');
  server.close();
  try {
    db.close();
  } catch {
    /* already closed */
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
