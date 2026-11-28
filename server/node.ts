// Local entry: `npm run dev` (behind Vite) or `npm start` (serves dist/ too). Same API as the Worker.
import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { app } from './app.ts';
import { pageHeaders } from './csp.ts';
import { createClient, ensureSchema, withScope } from './db.ts';
import { configure, env, type Bindings } from './env.ts';

configure(process.env as Partial<Bindings>);
const sql = createClient(env.databaseUrl, 5);
const distDir = path.resolve(import.meta.dirname, '..', 'dist');
const port = Number(process.env.PORT ?? 3000);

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

const server = new Hono();
server.all('/api/*', (c) =>
  withScope(sql, (task) => void task, async () => {
    await ensureSchema();
    return app.fetch(c.req.raw);
  }),
);
server.get('*', async (c) => {
  if (!fs.existsSync(distDir)) return c.text('Frontend not built. Run "npm run build", or "npm run dev" for development.', 503);
  const rel = decodeURIComponent(new URL(c.req.url).pathname);
  const target = path.normalize(path.join(distDir, rel));
  for (const [k, v] of Object.entries(pageHeaders(env.supabaseUrl))) if (k !== 'Strict-Transport-Security') c.header(k, v);
  if (target.startsWith(distDir + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile()) {
    c.header('Content-Type', MIME[path.extname(target).toLowerCase()] ?? 'application/octet-stream');
    c.header('Cache-Control', rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    return c.body(await fs.promises.readFile(target));
  }
  if (path.extname(rel)) return c.text('Not found', 404);
  c.header('Content-Type', MIME['.html']);
  c.header('Cache-Control', 'no-cache');
  return c.body(await fs.promises.readFile(path.join(distDir, 'index.html')));
});

const http = serve({ fetch: server.fetch, port, hostname: process.env.HOST || undefined }, (info) => {
  console.log(`Listening on http://${process.env.HOST ?? 'localhost'}:${info.port}`);
});

async function shutdown() {
  http.close();
  await sql.end({ timeout: 5 });
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
