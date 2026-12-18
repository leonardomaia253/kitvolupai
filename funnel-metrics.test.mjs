import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,readdirSync } from 'node:fs';
import { validFunnelEvent,storeFunnelEvent } from './funnel-metrics.mjs';
import { toolSeo,relatedTools } from './frontend/src/data/seo.mjs';

test('every catalog tool has unique search metadata and valid related links',()=>{
  const catalog=JSON.parse(readFileSync('frontend/src/data/catalog.json','utf8'));
  const slugs=catalog.map(tool=>tool.slug);
  assert.deepEqual(Object.keys(toolSeo).sort(),[...slugs].sort());
  assert.equal(new Set(Object.values(toolSeo).map(x=>x[0])).size,slugs.length);
  for(const slug of slugs) {
    assert.ok(toolSeo[slug][1].length>=70);
    assert.ok(relatedTools[slug].length>0);
    for(const related of relatedTools[slug]) assert.ok(slugs.includes(related) && related!==slug);
  }
});

test('funnel stores only allowed fields and deduplicates aggregate counts',async()=>{
  const sql=new DatabaseSync(':memory:');
  try {
    sql.exec(readFileSync('migrations-app/0028_funnel_metrics.sql','utf8'));
    const db={prepare(query){return {bind(...args){return {async run(){return sql.prepare(query).run(...args);}};}};}};
    const event={id:'12345678-1234-1234-1234-123456789abc',event:'tool_open',tool:'auditoria-seo'};
    assert.equal(validFunnelEvent({...event,email:'private@example.com'}),false);
    assert.equal(validFunnelEvent({...event,tool:'unknown'}),false);
    await storeFunnelEvent(db,event,'2026-12-18T00:00:00.000Z');
    await storeFunnelEvent(db,event,'2026-12-18T00:00:00.000Z');
    assert.equal(sql.prepare('SELECT total FROM funnel_daily').get().total,1);
  } finally {sql.close();}
});
