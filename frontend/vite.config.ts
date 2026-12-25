/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';

// Development server settings, set by `bin/dev`.
//
// YUEYUN_DEV_BASE is the URL prefix the browser sees.  Inside vigil-ui
// the app is shown at `/serve/~<entity-id>/yueyun/`, so every URL Vite
// writes into the page must carry that prefix.  Standalone it is `/`.
const DEV_BASE = process.env.YUEYUN_DEV_BASE ?? '/';
const DEV_PORT = Number(process.env.YUEYUN_DEV_PORT ?? '7600');
const BACKEND = process.env.YUEYUN_BACKEND ?? 'http://127.0.0.1:7601';

/**
 * Android phones without Google services can keep their factory web
 * engine.  Chrome 74 is the oldest one Yueyun supports.  This lowers JS
 * syntax; oldEngines.test.ts guards APIs and CSS that need hand-written
 * fallbacks.
 */
const OLDEST_ENGINE = 'chrome74';

/**
 * vigil-watch STRIPS `/serve/~<id>/<label>` before forwarding a request
 * to this server, but Vite only answers paths that start with `base`.
 * Put the prefix back on every incoming request and on the HMR
 * WebSocket upgrade, before Vite's own handlers see them.
 */
function restoreServePrefix(base: string): Plugin {
  const fix = (url: string | undefined): string | undefined =>
    url === undefined || url.startsWith(base) ? url : base + url.replace(/^\//, '');
  return {
    name: 'yueyun-restore-serve-prefix',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        req.url = fix(req.url);
        next();
      });
      server.httpServer?.prependListener('upgrade', (req) => {
        req.url = fix(req.url);
      });
    },
  };
}

export default defineConfig(({ command }) => ({
  build: { target: OLDEST_ENGINE },
  // The production build uses relative asset URLs, so the embedded app
  // works at any path prefix without rebuilding.
  base: command === 'serve' ? DEV_BASE : './',
  plugins: [vue(), ...(command === 'serve' && DEV_BASE !== '/' ? [restoreServePrefix(DEV_BASE)] : [])],
  server: {
    host: '127.0.0.1',
    port: DEV_PORT,
    strictPort: true,
    proxy: {
      // API calls go to the Rust backend, prefix removed.
      [`${DEV_BASE}api`]: {
        target: BACKEND,
        rewrite: (path: string) => path.slice(DEV_BASE.length - 1),
      },
    },
  },
  test: {
    environment: 'jsdom',
  },
}));
