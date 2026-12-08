// The API, independent of where it runs (Cloudflare Worker in production, Node for local work).
import { Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { requireAuth } from './lib/auth.ts';
import { HttpError, type AppEnv } from './lib/http.ts';
import { authRoutes } from './routes/auth.ts';
import { categoryRoutes } from './routes/categories.ts';
import { chatRoutes } from './routes/chat.ts';
import { clientRoutes } from './routes/clients.ts';
import { documentRoutes } from './routes/documents.ts';
import { drawingRoutes } from './routes/drawings.ts';
import { eventRoutes } from './routes/events.ts';
import { insightRoutes } from './routes/insights.ts';
import { invoiceRoutes } from './routes/invoices.ts';
import { quoteRoutes } from './routes/quotes.ts';
import { stickyRoutes } from './routes/stickies.ts';
import { timeRoutes } from './routes/time.ts';
import { noteRoutes } from './routes/notes.ts';
import { projectRoutes } from './routes/projects.ts';
import { pushRoutes } from './routes/push.ts';
import { sheetRoutes } from './routes/sheets.ts';
import { systemRoutes } from './routes/system.ts';
import { userRoutes } from './routes/users.ts';
import { vaultRoutes } from './routes/vault.ts';

export const app = new Hono<AppEnv>();

// Security headers (set only when a handler did not set its own). Pages get theirs from
// web/public/_headers (generated at build time, see server/csp.ts).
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
  set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'self'");
  if (new URL(c.req.url).protocol === 'https:') set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
});

// CSRF: state-changing API calls must come from our own pages
app.use('/api/*', async (c, next) => {
  const method = c.req.method;
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    if (c.req.header('x-mi-request') !== '1') throw new HttpError(403, 'Requête refusée');
    const origin = c.req.header('origin');
    if (origin) {
      let originHost = '';
      try {
        originHost = new URL(origin).host;
      } catch {
        /* invalid origin */
      }
      if (originHost !== (c.req.header('host') ?? new URL(c.req.url).host)) throw new HttpError(403, 'Origine refusée');
    }
  }
  c.header('Cache-Control', 'no-store');
  await next();
});

app.get('/api/health', (c) => c.json({ ok: true }));
app.route('/api/auth', authRoutes);
app.use('/api/*', async (c, next) => (c.req.path.startsWith('/api/auth/') ? next() : requireAuth(c, next)));
app.route('/api/users', userRoutes);
app.route('/api/clients', clientRoutes);
app.route('/api/categories', categoryRoutes);
app.route('/api/projects', projectRoutes);
app.route('/api/invoices', invoiceRoutes);
app.route('/api/quotes', quoteRoutes);
app.route('/api/time', timeRoutes);
app.route('/api/notes', noteRoutes);
app.route('/api/stickies', stickyRoutes);
app.route('/api/sheets', sheetRoutes);
app.route('/api/drawings', drawingRoutes);
app.route('/api/chat', chatRoutes);
app.route('/api/push', pushRoutes);
app.route('/api/events', eventRoutes);
app.route('/api/documents', documentRoutes);
app.route('/api/vault', vaultRoutes);
app.route('/api', insightRoutes);
app.route('/api', systemRoutes);
app.all('/api/*', (c) => c.json({ error: { message: 'Route inconnue' } }, 404));

// Errors
app.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: { message: err.message, fields: err.fields } }, err.status as ContentfulStatusCode);
  }
  const code = (err as { code?: string }).code;
  if (code === '23503') {
    return c.json({ error: { message: 'Élément lié introuvable ou encore utilisé ailleurs' } }, 409);
  }
  if (code === '23505') {
    return c.json({ error: { message: 'Cet élément existe déjà' } }, 409);
  }
  console.error(`[error] ${c.req.method} ${c.req.path}`, err);
  return c.json({ error: { message: 'Erreur interne du serveur' } }, 500);
});
