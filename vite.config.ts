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
 * Emits dist/sw.js from web/sw.template.js with the list of files to precache
 * (app code, styles, Latin font subsets, icons) and a version derived from their hashes.
 */
function serviceWorker(): Plugin {
  return {
    name: 'mi-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((f) => {
        if (/\.(js|css)$/.test(f)) return true;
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
  plugins: [react(), serviceWorker(), staticHeaders()],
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
