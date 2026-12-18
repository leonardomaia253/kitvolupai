import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync,readFileSync } from 'node:fs';
import { recordTransparentIncident } from './transparent-payment-incidents.mjs';
import { claimTransparentSubmission } from './transparent-billing-ledger.mjs';

test('verified incidents pause charges, resolve disputes and revoke refunded access idempotently',async()=>{
  const sql=new DatabaseSync(':memory:');
  try {
    for(const file of readdirSync('migrations-app').filter(f=>f.endsWith('.sql')).sort())
      sql.exec(readFileSync('migrations-app/'+file,'utf8'));
    const APP={prepare(query){return {bind(...args){return {
      async first(){return sql.prepare(query).get(...args)||null;},
      async run(){return {meta:{changes:sql.prepare(query).run(...args).changes}};},
    };}};},async batch(statements){sql.exec('BEGIN');try{for(const s of statements) await s.run();sql.exec('COMMIT');}
      catch(e){sql.exec('ROLLBACK');throw e;}}};
    sql.exec("INSERT INTO organization(id,name,slug,createdAt) VALUES ('org','Org','org','2026')");
    const cycle='2026-12-01T00:00:00.000Z', now='2026-12-17T00:00:00.000Z';
    sql.prepare("INSERT INTO abacate_subscription(id,organization_id,external_id,status,dev_mode,billing_kind,cycle,amount,created_at,updated_at,current_period_start,period_end) VALUES ('sub','org','ext','active',1,'transparent','MONTHLY',9990,?,?,?,?)")
      .run(now,now,cycle,'2027-01-01T00:00:00.000Z');
    sql.prepare("INSERT INTO transparent_subscription_profile(subscription_id,customer_cipher,consent_user_id,consent_at,consent_amount,initial_cycle_start,updated_at) VALUES ('sub','cipher','user',?,9990,?,?)").run(now,cycle,now);
    sql.prepare("INSERT INTO transparent_billing_operation(id,organization_id,dev_mode,cycle_start,amount,reference,status,provider_charge_id,created_at,updated_at) VALUES ('op','org',1,?,9990,'ref','approved','card_one',?,?)").run(cycle,now,now);
    sql.prepare("INSERT INTO transparent_billing_operation(id,organization_id,dev_mode,cycle_start,amount,reference,status,created_at,updated_at) VALUES ('next','org',1,'2027-01-01T00:00:00.000Z',9990,'nextref','reserved',?,?)").run(now,now);
    const event=(event,status,updatedAt,overrides={})=>({event,devMode:true,data:{transparent:{id:'card_one',amount:9990,devMode:true,status,updatedAt,metadata:{billingReference:'ref'},...overrides}}});
    assert.equal((await recordTransparentIncident(APP,event('transparent.disputed','UNDER_DISPUTE',now,{amount:1}))).matched,false);
    await recordTransparentIncident(APP,event('transparent.disputed','UNDER_DISPUTE',now));
    assert.equal(await claimTransparentSubmission(APP,'next','sub'),false);
    await recordTransparentIncident(APP,event('transparent.disputed','PAID','2026-12-18T00:00:00.000Z'));
    assert.equal(await claimTransparentSubmission(APP,'next','sub'),true);
    await recordTransparentIncident(APP,event('transparent.refunded','REFUNDED','2026-12-19T00:00:00.000Z'));
    await recordTransparentIncident(APP,event('transparent.disputed','PAID','2026-12-18T00:00:00.000Z'));
    assert.equal(sql.prepare("SELECT status FROM transparent_payment_incident").get().status,'refunded');
    assert.equal(sql.prepare("SELECT status FROM abacate_subscription WHERE id='sub'").get().status,'cancelled');
    assert.equal(sql.prepare("SELECT cancel_at_period_end FROM abacate_subscription WHERE id='sub'").get().cancel_at_period_end,0);
  } finally {sql.close();}
});
