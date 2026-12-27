import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { organizationPlanUsage } from './pricing-usage.mjs';
import { publicPricing, TOOL_LIMITS, PLAN_PRICE_CENTS } from './pricing-catalog.mjs';

test('public pricing reflects the authoritative limits',()=>{
  const catalog=publicPricing();
  assert.equal(catalog.proPriceCents,PLAN_PRICE_CENTS);
  for(const [key,[free,pro]] of Object.entries(TOOL_LIMITS)) {
    assert.deepEqual(catalog.tools[key],{free,pro}); assert.ok(pro>=free && free>0);
  }
});

test('usage is scoped to organization, period and environment',async()=>{
  const sql=new DatabaseSync(':memory:');
  try {
    sql.exec(`CREATE TABLE platform_setting(id TEXT,value TEXT);
      CREATE TABLE billing_entitlement(id TEXT,organization_id TEXT,current_period_start TEXT,access_until TEXT,dev_mode INTEGER,created_at TEXT);
      CREATE TABLE usage_ledger(organization_id TEXT,feature TEXT,units INTEGER,dev_mode INTEGER,created_at TEXT);
      CREATE TABLE ai_cost_reservation(organization_id TEXT,dev_mode INTEGER,created_at TEXT,estimated_micro_brl INTEGER);
      INSERT INTO billing_entitlement VALUES ('s','a','2026-12-10T00:00:00.000Z','2027-01-10T00:00:00.000Z',0,'2026-12-10');
      INSERT INTO usage_ledger VALUES ('a','ai',3,0,'2026-12-12T00:00:00.000Z'),('a','ai',7,1,'2026-12-12T00:00:00.000Z'),('b','ai',8,0,'2026-12-12T00:00:00.000Z'),('a','tool:proposal',2,0,'2026-12-01T00:00:00.000Z');`);
    const APP={prepare(query){return {async first(){return sql.prepare(query).get()||null;},bind(...args){return {
      async first(){return sql.prepare(query).get(...args)||null;},
      async all(){return {results:sql.prepare(query).all(...args)};}
    };}};}};
    const now=new Date('2026-12-15T00:00:00.000Z');
    const paid=await organizationPlanUsage({APP},'a',now);
    assert.equal(paid.tier,'pro');
    assert.deepEqual(paid.items.find(x=>x.key==='ai'),{key:'ai',used:3,limit:100,remaining:97,renewsAt:'2027-01-10T00:00:00.000Z'});
    assert.equal(paid.items.find(x=>x.key==='proposal').used,0);
    const free=await organizationPlanUsage({APP},'b',now);
    assert.equal(free.tier,'free'); assert.equal(free.items.find(x=>x.key==='ai').limit,0);
  } finally { sql.close(); }
});
