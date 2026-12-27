import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { vitalRows, summarizeVitals, webVitalsApi } from './web-vitals-api.mjs';
import { checkBudgetAlerts, budgetSnapshot } from './budget-alerts.mjs';

test('vitals only accept known routes and bounded metrics without identifiers',()=>{
  assert.ok(vitalRows({route:'documentos',metrics:[{name:'CLS',value:.08},{name:'LCP',value:1900}]}));
  assert.equal(vitalRows({route:'https://example.com',metrics:[{name:'LCP',value:10}]}),null);
  assert.equal(vitalRows({route:'account',user:'x',metrics:[{name:'LCP',value:10}]}),null);
  assert.equal(vitalRows({route:'account',metrics:[{name:'LCP',value:-1}]}),null);
  assert.equal(vitalRows({route:'account',metrics:[{name:'LCP',value:1},{name:'LCP',value:2}]}),null);
  assert.deepEqual(summarizeVitals([{route:'account',metric:'CLS',bucket:50,samples:3},
    {route:'account',metric:'CLS',bucket:100,samples:1}]),[{route:'account',metric:'CLS',count:4,p75:.05}]);
});

test('budget alerts are deduplicated and email is opt-in',async()=>{
  const db=new DatabaseSync(':memory:');
  try {
    db.exec(readFileSync(new URL('./migrations-app/0034_observability.sql',import.meta.url),'utf8'));
    db.exec(`CREATE TABLE ai_cost_monthly(dev_mode INTEGER,month_utc TEXT,estimated_micro_brl INTEGER);
      CREATE TABLE service_monthly_usage(service TEXT,month_utc TEXT,requests INTEGER);
      INSERT INTO ai_cost_monthly VALUES(0,'2026-12',85);
      INSERT INTO service_monthly_usage VALUES('pagespeed','2026-12',100);`);
    const APP={prepare(sql){return {bind(...args){return {
      async first(){return db.prepare(sql).get(...args)||null;},
      async run(){return db.prepare(sql).run(...args);},
    };}};}};
    let sends=0;
    const env={APP,AI_MONTHLY_BUDGET_MICRO_BRL:100,SEO_MONTHLY_REQUEST_BUDGET:100,
      EMAIL:{async send(){sends++;}},AUTH_EMAIL_FROM:'from@example.com',PLATFORM_ADMIN_EMAIL:'admin@example.com'};
    const now=new Date('2026-12-20T12:00:00Z');
    assert.equal((await budgetSnapshot(env,now)).services[0].used,85);
    await checkBudgetAlerts(env,now); await checkBudgetAlerts(env,now);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM budget_alert').get().n,2);
    assert.equal(sends,0);
    env.BUDGET_ALERT_EMAIL_ENABLED='true';
    await checkBudgetAlerts(env,now); await checkBudgetAlerts(env,now);
    assert.equal(sends,2);
  } finally {db.close();}
});
