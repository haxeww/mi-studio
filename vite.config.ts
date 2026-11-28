import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { pageHeaders } from './server/csp.ts';

const apiPort = process.env.PORT ?? '3000';

/** Public Supabase settings, kept in one place: the `vars` of wrangler.jsonc. */
function wranglerVars(): Record<string, string> {
  const text = fs.readFileSync(path.resolve(import.meta.dirname, 'wrangler.jsonc'), 'utf8');
  const json = JSON.parse(text.replace(/^\s*\/\/.*$/gm, '')) as { vars?: Record<string, string> };
  return json.vars ?? {};
}
const vars = wranglerVars();
const supabaseUrl = process.env.SUPABASE_URL ?? vars.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY ?? vars.SUPABASE_PUBLISHABLE_KEY;

/** dist/_headers: security headers for the static pages (Workers static assets). */
function staticHeaders(): Plugin {
  return {
    name: 'mi-static-headers',
    apply: 'build',
    generateBundle() {
      const lines = ['/*', ...Object.entries(pageHeaders(supabaseUrl)).map(([k, v]) => `  ${k}: ${v}`)];
      lines.push('/assets/*', '  Cache-Control: public, max-age=31536000, immutable');
      lines.push('/sw.js', '  Cache-Control: no-cache');
      this.emitFile({ type: 'asset', fileName: '_headers', source: lines.join('\n') + '\n' });
    },
  };
}

/**
 * Excalidraw's fonts, served from our origin at /fonts (the CSP blocks its CDN fallback).
 * Subsets are fetched on demand; see DrawingBoard.tsx for the CJK family.
 */
function excalidrawFonts(): Plugin {
  const root = path.resolve(import.meta.dirname, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts');
  const files = (fs.readdirSync(root, { recursive: true }) as string[])
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => f.endsWith('.woff2'));
  return {
    name: 'mi-excalidraw-fonts',
    configureServer(server) {
      server.middlewares.use('/fonts/', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '');
        if (!files.includes(rel)) return next();
        res.setHeader('Content-Type', 'font/woff2');
        fs.createReadStream(path.join(root, rel)).pipe(res);
      });
    },
    generateBundle() {
      for (const f of files) this.emitFile({ type: 'asset', fileName: `fonts/${f}`, source: fs.readFileSync(path.join(root, f)) });
    },
  };
}

/**
 * Emits dist/sw.js from web/sw.template.js with the list of files to precache
 * (app code, styles, Latin font subsets, icons) and a version derived from their hashes.
 */
function serviceWorker(): Plugin {
  return {
    name: 'mi-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      // App code only: the drawing editor (Excalidraw and what it loads, several MB) is fetched
      // the first time a drawing is opened instead of on every install.
      const chunks = Object.values(bundle).filter((c) => c.type === 'chunk');
      const heavy = (c: (typeof chunks)[number]) => Object.keys(c.modules).some((m) => m.includes('/components/DrawingBoard'));
      const keep = new Set<string>();
      const visit = (name: string) => {
        const c = bundle[name];
        if (!c || c.type !== 'chunk' || keep.has(name) || heavy(c)) return;
        keep.add(name);
        c.viteMetadata?.importedCss.forEach((css) => keep.add(css));
        [...c.imports, ...c.dynamicImports].forEach(visit);
      };
      chunks.filter((c) => c.isEntry).forEach((c) => visit(c.fileName));
      const files = Object.keys(bundle).filter((f) => {
        if (/\.(js|css)$/.test(f)) return keep.has(f);
        // Only the Latin subsets: French never needs the Cyrillic, Greek or Vietnamese files.
        return /-latin-wght-normal-.*\.woff2$/.test(f);
      });
      const statics = ['/index.html', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png', '/icons/apple-touch-icon.png'];
      const precache = [...statics, ...files.map((f) => `/${f}`)];
      const version = createHash('sha256').update(precache.join('|')).digest('hex').slice(0, 12);
      const template = fs.readFileSync(path.resolve(import.meta.dirname, 'web/sw.template.js'), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(precache, null, 2)),
      });
    },
  };
}

export default defineConfig({
  root: 'web',
  publicDir: 'public',
  plugins: [react(), serviceWorker(), staticHeaders(), excalidrawFonts()],
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(supabaseKey),
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: `http://localhost:${apiPort}`, changeOrigin: false },
    },
  },
});
