import { defineConfig } from 'astro/config';
import { directToolPages } from './tool-routes.mjs';

export default defineConfig({
  srcDir: './frontend/src',
  publicDir: './frontend/public',
  outDir: './frontend/dist',
  output: 'static',
  trailingSlash: 'always',
  vite: {
    plugins: [{
      name: 'kit-tool-routes',
      configureServer(server) {
        server.middlewares.use((request, _response, next) => {
          const url = new URL(request.url || '/', 'http://localhost');
          const parts = url.pathname.split('/').filter(Boolean);
          if (parts.length === 2 && parts[0] === 'ferramentas' && directToolPages.has(parts[1])) {
            request.url = '/ferramentas/' + url.search;
          }
          next();
        });
      },
    }],
    server: {
      proxy: {
        '/api': 'http://localhost:8080',
        '/proposta': 'http://localhost:8080',
        '/r': 'http://localhost:8080',
      },
    },
  },
});
