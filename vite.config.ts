import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const apiPort = process.env.PORT ?? '3000';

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
  plugins: [react(), serviceWorker()],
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
