import { defineConfig, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Optional: point `/api` at a running FastAPI backend during local dev or preview.
// Without it, the app silently serves the deterministic in-browser mock engine.
const apiTarget = process.env.AEGIS_API_PROXY;
const proxy = apiTarget ? { '/api': { target: apiTarget, changeOrigin: true } } : undefined;

/**
 * With no backend attached, answer `/api/*` with 204 No Content. The client treats any
 * non-JSON answer as "no backend" and falls back to the mock engine, and the browser logs
 * no failed-resource console error (a 404 would).
 */
function noBackendStub(): Plugin {
  const handler: Connect.NextHandleFunction = (req, res, next) => {
    if (!req.url?.startsWith('/api/')) return next();
    res.statusCode = 204;
    res.setHeader('X-Aegis-Backend', 'none');
    res.setHeader('Cache-Control', 'no-store');
    res.end();
  };
  return {
    name: 'aegis-no-backend-stub',
    configureServer(server) {
      if (!apiTarget) server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      if (!apiTarget) server.middlewares.use(handler);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), noBackendStub()],
  server: { host: '127.0.0.1', port: 8133, strictPort: true, proxy },
  preview: { host: '127.0.0.1', port: 8133, strictPort: true, proxy },
  build: { outDir: 'dist', sourcemap: false, target: 'es2022', chunkSizeWarningLimit: 900 },
});
