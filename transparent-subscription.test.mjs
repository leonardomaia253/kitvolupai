import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { createTransparentSubscription, renewTransparentSubscription, applyTransparentPeriod, recoverAbandonedTransparentSignup, reconcileTransparentSubscription } from './transparent-subscription.mjs';
import { claimTransparentSubmission } from './transparent-billing-ledger.mjs';

function fixture() {
  const sql=new DatabaseSync(':memory:');
  for(const file of readdirSync('migrations-app').filter(f=>f.endsWith('.sql')).sort()) sql.exec(readFileSync('migrations-app/'+file,'utf8'));
  sql.exec("INSERT INTO organization (id,name,slug,createdAt) VALUES ('org','Org','org','2026')");
  const APP={prepare(query){return {bind(...args){return {query,args,async first(){return sql.prepare(query).get(...args)||null;},async run(){return {meta:{changes:sql.prepare(query).run(...args).changes}};}}}};},
    async batch(statements){sql.exec('BEGIN');try {const out=[];for(const s of statements) out.push(await s.run());sql.exec('COMMIT');return out;} catch(e){sql.exec('ROLLBACK');throw e;}}};
  return {sql,env:{APP,BILLING_VAULT_KEY:btoa('k'.repeat(32)),ABACATEPAY_API_KEY_SANDBOX:'abc_dev_test'}};
}

test('transparent subscription activates only after payment and renews once',async()=>{
  const {sql,env}=fixture(); let calls=0;
  const charge=async()=>({id:'card_'+(++calls),status:'APPROVED',cardToken:'dev_card_4242'});
  try {
    const sub=await createTransparentSubscription(env,{organizationId:'org',userId:'user',mode:'sandbox',consent:true,
      customer:{name:'Maria',email:'maria@example.com',taxId:'52998224725',cellphone:'11999999999'},token:'ctok_123456789'},charge);
    assert.equal(sub.status,'approved');
    const row=sql.prepare('SELECT * FROM abacate_subscription WHERE id=?').get(sub.id);
    assert.equal(row.status,'active'); assert.ok(Date.parse(row.period_end)>Date.now());
    sql.prepare('UPDATE abacate_subscription SET period_end=? WHERE id=?').run(new Date(Date.now()-60000).toISOString(),sub.id);
    await Promise.all([renewTransparentSubscription(env,sub.id,charge),renewTransparentSubscription(env,sub.id,charge)]);
    assert.equal(calls,2);
    sql.prepare("UPDATE abacate_subscription SET status='cancelled' WHERE id=?").run(sub.id);
    const op=sql.prepare('SELECT id FROM transparent_billing_operation LIMIT 1').get();
    assert.equal(await applyTransparentPeriod(env,sub.id,op.id),false);
  } finally {sql.close();}
});

test('abandoned signups release the slot without retrying a possibly submitted payment',async()=>{
  const {sql,env}=fixture();
  try {
    const sub=await createTransparentSubscription(env,{organizationId:'org',userId:'user',mode:'sandbox',consent:true,
      customer:{name:'Maria',email:'maria@example.com',taxId:'52998224725',cellphone:'11999999999'},token:'ctok_123456789'},
      async()=>({id:'card_123',status:'APPROVED',cardToken:'dev_card_4242'}));
    const op=sql.prepare('SELECT id FROM transparent_billing_operation').get();
    const old=new Date(Date.now()-20*60000).toISOString();
    sql.prepare("UPDATE abacate_subscription SET status='creating',created_at=? WHERE id=?").run(old,sub.id);
    assert.equal(await recoverAbandonedTransparentSignup(env,sub.id),false);
    sql.prepare("UPDATE transparent_billing_operation SET status='unknown' WHERE id=?").run(op.id);
    assert.equal(await recoverAbandonedTransparentSignup(env,sub.id),false);
    sql.prepare("UPDATE transparent_billing_operation SET status='reserved' WHERE id=?").run(op.id);
    assert.equal(await recoverAbandonedTransparentSignup(env,sub.id),true);
    assert.equal(await claimTransparentSubmission(env.APP,op.id,sub.id),false);
    assert.equal(sql.prepare('SELECT status FROM abacate_subscription WHERE id=?').get(sub.id).status,'failed');
  } finally {sql.close();}
});

test('a pending signup that later fails releases the subscription slot',async()=>{
  const {sql,env}=fixture();
  try {
    const sub=await createTransparentSubscription(env,{organizationId:'org',userId:'user',mode:'sandbox',consent:true,
      customer:{name:'Maria',email:'maria@example.com',taxId:'52998224725',cellphone:'11999999999'},token:'ctok_123456789'},
      async()=>{throw Error('network timeout');});
    assert.equal(sub.status,'unknown');
    const op=sql.prepare('SELECT reference FROM transparent_billing_operation').get();
    const result=await reconcileTransparentSubscription(env,sub.id,async()=>Response.json({success:true,pagination:{hasMore:false},
      data:[{id:'card_failed',amount:9990,currency:'BRL',devMode:true,status:'FAILED',metadata:{billingReference:op.reference}}]}));
    assert.equal(result.status,'rejected');
    assert.equal(sql.prepare('SELECT status FROM abacate_subscription WHERE id=?').get(sub.id).status,'failed');
  } finally {sql.close();}
});
