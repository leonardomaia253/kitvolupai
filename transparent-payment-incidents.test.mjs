import test from 'node:test';
import {createHmac} from 'node:crypto';
import {abacateWebhook} from './billing.mjs';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync,readFileSync } from 'node:fs';
import { recordTransparentIncident } from './transparent-payment-incidents.mjs';
import { claimTransparentSubmission } from './transparent-billing-ledger.mjs';
import { reconcileTransparentCompletion } from './transparent-subscription.mjs';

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
    const reference='kit_11111111-1111-4111-8111-111111111111';
    sql.prepare("UPDATE transparent_billing_operation SET reference=? WHERE id='op'").run(reference);
    const completion={devMode:true,data:{transparent:{id:'card_one',amount:9990,devMode:true,status:'PAID',metadata:{billingReference:reference}}}};
    assert.equal(await reconcileTransparentCompletion({APP},completion),'confirmed');
    assert.equal(await reconcileTransparentCompletion({APP},{...completion,devMode:false}),'review');
    assert.equal(await reconcileTransparentCompletion({APP},{...completion,data:{transparent:{...completion.data.transparent,amount:1}}}),'review');
    sql.prepare("UPDATE transparent_billing_operation SET reference='ref' WHERE id='op'").run();
    const event=(event,status,updatedAt,overrides={})=>({event,devMode:true,data:{transparent:{id:'card_one',amount:9990,devMode:true,status,updatedAt,metadata:{billingReference:'ref'},...overrides}}});
    assert.equal((await recordTransparentIncident(APP,event('transparent.disputed','UNDER_DISPUTE',now,{amount:1}))).matched,false);
    await recordTransparentIncident(APP,event('transparent.disputed','UNDER_DISPUTE',now));
    assert.equal(await claimTransparentSubmission(APP,'next','sub'),false);
    await recordTransparentIncident(APP,event('transparent.disputed','PAID','2026-12-18T00:00:00.000Z'));
    assert.equal(await claimTransparentSubmission(APP,'next','sub'),true);
    const url=new URL('https://example.test/api/webhooks/abacatepay');
    const deliver=async payload=>{
      const body=JSON.stringify({apiVersion:2,id:'evt_loss',...payload});
      const signature=createHmac('sha256','t9dXRhHHo3yDEj5pVDYz0frf7q6bMKyMRmxxCPIPp3RCplBfXRxqlC6ZpiWmOqj4L63qEaeUOtrCI8P0VMUgo6iIga2ri9ogaHFs0WIIywSMg0q7RmBfybe1E5XJcfC4IW3alNqym0tXoAKkzvfEjZxV6bE0oG2zJrNNYmUCKZyV0KZ3JS8Votf9EAWWYdiDkMkpbMdPggfh1EqHlVkMiTady6jOR3hyzGEHrIz2Ret0xHKMbiqkr9HS1JhNHDX9').update(body).digest('base64');
      const req=new Request(url,{method:'POST',body,headers:{'X-Webhook-Secret':'local-secret','X-Webhook-Signature':signature}});
      return (await abacateWebhook(req,{APP,ABACATEPAY_API_KEY_SANDBOX:'abc_dev_test',ABACATEPAY_WEBHOOK_SECRET_SANDBOX:'local-secret'},url)).status;
    };
    const at='2026-12-19T00:00:00.000Z';
    assert.equal(await deliver(event('transparent.refunded','REFUNDED',at,{refundedAmount:1200})),503);
    const balance=()=>sql.prepare("SELECT SUM(amount_delta_brl_cents) AS total FROM billing_transition WHERE operation_id='op'").get().total;
    assert.equal(balance(),9990);
    for(const type of ['transparent.lost','transparent.lost','transparent.refunded'])
      assert.equal(await deliver(event(type,'REFUNDED',at)),200);
    assert.equal(balance(),0);
    assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM billing_transition WHERE amount_delta_brl_cents=-9990").get().n,1);
    await recordTransparentIncident(APP,event('transparent.disputed','PAID','2026-12-18T00:00:00.000Z'));
    assert.equal(sql.prepare("SELECT status FROM transparent_payment_incident").get().status,'refunded');
    assert.equal(sql.prepare("SELECT status FROM abacate_subscription WHERE id='sub'").get().status,'cancelled');
    assert.equal(sql.prepare("SELECT cancel_at_period_end FROM abacate_subscription WHERE id='sub'").get().cancel_at_period_end,0);
  } finally {sql.close();}
});
