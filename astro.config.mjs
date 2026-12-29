import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import './scripts/build-styles.cjs';
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';

export default defineConfig({
  srcDir: './frontend/src',
  publicDir: './frontend/public',
  outDir: './frontend/dist',
  output: 'static',
  build: { inlineStylesheets: 'never' },
  integrations: [react(),{name:'preload-document-editor',hooks:{'astro:build:done':({dir})=>{
    const editor=readdirSync(new URL('_astro/',dir)).find(name=>/^DocumentRuntime[.].+[.]js$/.test(name));
    if(!editor) throw Error('Document editor bundle missing');
    const page=new URL('ferramentas/documentos/index.html',dir);
    writeFileSync(page,readFileSync(page,'utf8').replace('<head>','<head><link rel="modulepreload" href="/_astro/'+editor+'">'));
  }}}],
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
