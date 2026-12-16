import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
import { directToolPages } from './tool-routes.mjs';

test('direct tool URLs use the catalog asset without redirecting the browser', async () => {
  for (const slug of directToolPages) {
    let target;
    const env = { ASSETS: { async fetch(request) { target = new URL(request.url); return new Response('catalog', { headers: { 'Content-Type': 'text/html' } }); } } };
    const response = await worker.fetch(new Request(`https://kit.volupai.com/ferramentas/${slug}/`), env);
    assert.equal(response.status, 200, slug);
    assert.equal(target.pathname, '/ferramentas/', slug);
  }
});

test('static files are served by the asset binding and missing bindings fail closed', async () => {
  const request = new Request('https://kit.volupai.com/static/tool-covers/cnpj.jpg');
  const response = await worker.fetch(request, { ASSETS: { async fetch(target) {
    assert.equal(new URL(target.url).pathname, '/static/tool-covers/cnpj.jpg');
    return new Response('image', { headers: { 'Content-Type': 'image/jpeg' } });
  } } });
  assert.equal(response.headers.get('Content-Type'), 'image/jpeg');
  assert.equal((await worker.fetch(request, {})).status, 503);
});
