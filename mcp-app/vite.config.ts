import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  resolve: { dedupe: ['react', 'react-dom'] },
  plugins: [
    {
      // The SDK imports Zod as a namespace. Keep only English error messages.
      name: 'english-validation',
      load(id) {
        if (id.endsWith('/zod/v4/locales/index.js')) return 'export { default as en } from "./en.js";';
      },
    },
    viteSingleFile({ outputFileName: 'app.html' }),
  ],
  build: {
    target: 'es2022', modulePreload: false, sourcemap: false,
    rolldownOptions: { output: { charset: 'ascii' } },
  },
});
