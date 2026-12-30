import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import catalog from './frontend/src/data/catalog.json' with { type: 'json' };
import { getToolSeo, relatedTools } from './frontend/src/data/seo.mjs';

test('cada ferramenta pública tem orientação e links relacionados válidos', () => {
  const slugs = new Set(catalog.map(tool => tool.slug));
  for (const slug of slugs) {
    const seo = getToolSeo(slug);
    assert.ok(seo.title && seo.description && seo.guidance);
    const related = relatedTools[slug];
    assert.ok(Array.isArray(related) && related.length > 0);
    for (const destination of related) {
      assert.ok(slugs.has(destination), `${slug}: destino inválido ${destination}`);
      assert.notEqual(destination, slug);
    }
  }
});

test('página inicial declara identidade e tarefas com destinos públicos', () => {
  const home = readFileSync('frontend/src/pages/index.astro', 'utf8');
  assert.match(home, /"@type":"WebSite"/);
  assert.match(home, /rel="canonical" href="https:\/\/kit\.volupai\.com\/"/);
  for (const [, slug] of home.matchAll(/href="\/ferramentas\/([a-z0-9-]+)\/"/g)) {
    assert.ok(catalog.some(tool => tool.slug === slug), slug);
  }
});
