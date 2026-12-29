import './scripts/build-styles.cjs';
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';

export default defineConfig({
  srcDir: './frontend/src',
  publicDir: './frontend/public',
  outDir: './frontend/dist',
  output: 'static',
  build: { inlineStylesheets: 'never' },
  integrations: [react()],
  trailingSlash: 'always',
  vite: {
    server: {
      proxy: {
        '/api': 'http://localhost:8080',
        '/proposta': 'http://localhost:8080',
        '/r': 'http://localhost:8080',
      },
    },
  },
});
