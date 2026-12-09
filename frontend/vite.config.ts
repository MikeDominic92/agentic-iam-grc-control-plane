import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

/*
 * The browser build never calls /api (see src/api/client.ts). For local work against FastAPI, run
 * with AEGIS_API_PROXY=http://127.0.0.1:8000 and open the app with ?backend=live.
 */
const apiTarget = process.env.AEGIS_API_PROXY;
const proxy = apiTarget ? { '/api': { target: apiTarget, changeOrigin: true } } : undefined;
const repoRoot = fileURLToPath(new URL('..', import.meta.url));

/* Same CSP as netlify.toml, so Playwright runs the preview build under production rules. */
const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'";

export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 8133, strictPort: true, proxy, fs: { allow: [repoRoot] } },
  preview: { host: '127.0.0.1', port: 8133, strictPort: true, proxy, headers: apiTarget ? undefined : { 'Content-Security-Policy': CSP } },
  build: { outDir: 'dist', sourcemap: false, target: 'es2022', chunkSizeWarningLimit: 900 },
});
