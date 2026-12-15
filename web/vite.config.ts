import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

const DEMO = process.env.VITE_DEMO === '1';

// index.html is emitted after this plugin runs, so it is listed by hand.
const PUBLIC_FILES = ['/index.html', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png'];

// Writes sw.js with the list of built files to cache, so the app opens offline. Only in production builds.
function serviceWorker(): Plugin {
  return {
    name: 'dict-service-worker',
    apply: (_config, env) => env.command === 'build' && !DEMO, // no service worker in the demo
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((f) => !f.endsWith('.map')).map((f) => `/${f}`);
      const files = [...new Set([...built, ...PUBLIC_FILES])].sort();
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      const source = readFileSync(new URL('./sw/sw.js', import.meta.url), 'utf8')
        .replace('__VERSION__', version)
        .replace('__PRECACHE__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// Demo page: describes itself for search and drops the install manifest (there is nothing to install).
function demoHtml(): Plugin {
  const about = 'Демо-версія особистого сайту для вивчення англійських слів. Словник зі словами, фразами й ідіомами, '
    + 'тренування в чотирьох режимах з інтервальним повторенням, налаштування мови й теми. '
    + 'Працює в браузері на прикладах слів, без сервера.';
  return {
    name: 'dict-demo-html',
    transformIndexHtml: (html) => html
      .replace('</title>', `</title>\n    <meta name="claude:search" content="${about}" />`)
      .replace(/\s*<link rel="manifest"[^>]*>/, ''),
  };
}

const api = { '/api': { target: process.env.DICT_API_TARGET ?? 'http://localhost:8090', changeOrigin: true } };

// /api is proxied to the C++ server (DICT_API_TARGET in Docker, localhost:8090 otherwise).
export default defineConfig({
  // The demo is one self-contained HTML file: it opens in a sandboxed frame with no server.
  plugins: DEMO ? [react(), demoHtml(), viteSingleFile()] : [react(), serviceWorker()],
  server: { port: 5190, strictPort: true, proxy: api },
  preview: { port: 4190, strictPort: true, proxy: api },
});
