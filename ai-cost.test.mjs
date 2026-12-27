import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { reserveAiCost, reserveServiceRequest } from './ai-cost.mjs';

test('cost and service budgets enforce atomic monthly limits and isolate environments',async()=>{
  const db=new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE ai_cost_reservation(id TEXT PRIMARY KEY,organization_id TEXT,dev_mode INTEGER,month_utc TEXT,estimated_micro_brl INTEGER,created_at TEXT);
      CREATE TABLE service_monthly_usage(service TEXT,month_utc TEXT,requests INTEGER,PRIMARY KEY(service,month_utc));
      CREATE TABLE usage_ledger(organization_id TEXT,dev_mode INTEGER,created_at TEXT,feature TEXT);
      CREATE TABLE guest_document_usage(subject TEXT,month_utc TEXT);`);
    db.exec(readFileSync(new URL('./migrations-app/0033_metering_performance.sql', import.meta.url),'utf8'));
    const APP={prepare(sql){return {bind(...args){return {
      async run(){return {meta:{changes:Number(db.prepare(sql).run(...args).changes)}};},
      async first(){return db.prepare(sql).get(...args)||null;}
    };}};}};
    const env={APP,AI_ESTIMATED_COST_MICRO_BRL:50,AI_MONTHLY_BUDGET_MICRO_BRL:100};
    const now=new Date('2026-12-20T00:00:00Z');
    assert.equal(await reserveAiCost(env,'a','org-a',0,now),true);
    assert.equal(await reserveAiCost(env,'b','org-b',0,now),true);
    assert.equal(await reserveAiCost(env,'c','org-a',0,now),false);
    assert.equal(await reserveAiCost(env,'d','org-a',1,now),true);
    assert.equal(await reserveAiCost(env,'e','org-a',0,new Date('2027-01-01T00:00:00Z')),true);
    assert.equal(await reserveServiceRequest(env,'pagespeed',1,now),true);
    assert.equal(await reserveServiceRequest(env,'pagespeed',1,now),false);
  } finally {db.close();}
});
