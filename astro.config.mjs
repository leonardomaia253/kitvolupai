import { defineConfig } from 'astro/config';

export default defineConfig({
  srcDir: './frontend/src',
  publicDir: './frontend/public',
  outDir: './frontend/dist',
  output: 'static',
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
