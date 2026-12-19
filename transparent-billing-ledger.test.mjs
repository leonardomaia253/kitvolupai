import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { reserveTransparentCycle, claimTransparentSubmission, settleTransparentOperation } from './transparent-billing-ledger.mjs';
import { submitTransparentCycle } from './transparent-billing-submit.mjs';
import { openCardToken } from './billing-card-vault.mjs';
import { reconcileTransparentOperation } from './transparent-billing-reconcile.mjs';

function database() {
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(readFileSync('migrations-app/0025_transparent_billing_operations.sql','utf8'));
  sqlite.exec(readFileSync('migrations-app/0027_transparent_payment_incidents.sql','utf8'));
  sqlite.exec('CREATE TABLE abacate_subscription(id TEXT PRIMARY KEY,organization_id TEXT,dev_mode INTEGER,billing_kind TEXT,status TEXT,cancel_requested_at TEXT); CREATE TABLE transparent_subscription_profile(subscription_id TEXT PRIMARY KEY)');
  const db={prepare(sql){return {bind(...args){return {
    async run(){return {meta:{changes:sqlite.prepare(sql).run(...args).changes}}},
    async first(){return sqlite.prepare(sql).get(...args)||null},
  }}}}};
  return {sqlite,db};
}
const cycle={organizationId:'org-a',mode:'sandbox',cycleStart:'2026-12-01T00:00:00.000Z',amount:9990};

test('only one submission per organization and cycle, including after an unknown outcome',async()=>{
  const {sqlite,db}=database();
  try {
    const reservations=await Promise.all(Array.from({length:10},()=>reserveTransparentCycle(db,cycle)));
    assert.equal(reservations.filter(r=>r.created).length,1);
    const id=reservations[0].id;
    assert.equal((await Promise.all(Array.from({length:10},()=>claimTransparentSubmission(db,id)))).filter(Boolean).length,1);
    assert.equal(await settleTransparentOperation(db,id,'unknown'),true);
    assert.equal(await claimTransparentSubmission(db,id),false);
    assert.equal(await settleTransparentOperation(db,id,'approved','card_abc'),true);
    assert.equal(await settleTransparentOperation(db,id,'rejected'),false);
    await assert.rejects(reserveTransparentCycle(db,{...cycle,amount:10000}),/conflict/);
    assert.equal((await reserveTransparentCycle(db,{...cycle,mode:'production'})).created,true);
  } finally {sqlite.close();}
});

test('provider charge cannot settle two different cycles',async()=>{
  const {sqlite,db}=database();
  try {
    const a=await reserveTransparentCycle(db,cycle), b=await reserveTransparentCycle(db,{...cycle,organizationId:'org-b'});
    await claimTransparentSubmission(db,a.id); await claimTransparentSubmission(db,b.id);
    await settleTransparentOperation(db,a.id,'approved','card_shared');
    await assert.rejects(settleTransparentOperation(db,b.id,'approved','card_shared'));
  } finally {sqlite.close();}
});

test('retries require a confirmed rejection, a 24 hour delay and remain bounded',async()=>{
  const {sqlite,db}=database();
  try {
    let op=await reserveTransparentCycle(db,cycle);
    await claimTransparentSubmission(db,op.id); await settleTransparentOperation(db,op.id,'rejected');
    assert.equal((await reserveTransparentCycle(db,{...cycle,retryRejected:true})).created,false);
    sqlite.prepare("UPDATE transparent_billing_operation SET updated_at='2020-01-01T00:00:00.000Z' WHERE id=?").run(op.id);
    for(let i=0;i<2;i++) {
      op=await reserveTransparentCycle(db,{...cycle,retryRejected:true}); assert.equal(op.created,true);
      await claimTransparentSubmission(db,op.id); await settleTransparentOperation(db,op.id,'rejected');
      sqlite.prepare("UPDATE transparent_billing_operation SET updated_at='2020-01-01T00:00:00.000Z' WHERE id=?").run(op.id);
    }
    assert.equal((await reserveTransparentCycle(db,{...cycle,retryRejected:true})).created,false);
  } finally {sqlite.close();}
});

test('submission stores encrypted token and never charges twice after timeout or success',async()=>{
  const {sqlite,db}=database(), vaultSecret=btoa('k'.repeat(32));
  const input={...cycle,vaultSecret,apiKey:'abc_dev_test',token:'ctok_123456789',customer:{}};
  let calls=0;
  try {
    const charge=async()=>{calls++; return {id:'card_abc',status:'APPROVED',cardToken:'dev_card_4242'};};
    const results=await Promise.all(Array.from({length:5},()=>submitTransparentCycle(db,input,charge)));
    assert.equal(calls,1); assert.equal(results.filter(r=>r.submitted).length,1);
    const row=sqlite.prepare('SELECT * FROM transparent_billing_operation').get();
    assert.equal(row.status,'approved'); assert.ok(!row.card_token_cipher.includes('dev_card_4242'));
    assert.equal(await openCardToken(vaultSecret,'org-a','sandbox',row.card_token_cipher),'dev_card_4242');
    const next={...input,cycleStart:'2027-01-01T00:00:00.000Z'};
    const timeout=async()=>{calls++; throw Error('timeout');};
    assert.equal((await submitTransparentCycle(db,next,timeout)).status,'unknown');
    assert.equal((await submitTransparentCycle(db,next,timeout)).submitted,false); assert.equal(calls,2);
  } finally {sqlite.close();}
});

test('reconciliation verifies every page and never approves ambiguous or mismatched charges',async()=>{
  const {sqlite,db}=database(), vaultSecret=btoa('k'.repeat(32));
  try {
    const op=await reserveTransparentCycle(db,cycle); await claimTransparentSubmission(db,op.id);
    await settleTransparentOperation(db,op.id,'unknown');
    const charge={id:'card_abc',amount:9990,currency:'BRL',devMode:true,status:'APPROVED',cardToken:'dev_card_4242',metadata:{billingReference:op.reference}};
    const config={id:op.id,apiKey:'abc_dev_test',vaultSecret};
    const duplicate=async url=>Response.json({success:true,data:[new URL(url).searchParams.has('after')?{...charge,id:'card_other'}:charge],pagination:new URL(url).searchParams.has('after')?{hasMore:false}:{hasMore:true,next:'cursor'}});
    assert.equal((await reconcileTransparentOperation(db,config,duplicate)).status,'unknown');
    assert.equal((await reconcileTransparentOperation(db,config,async()=>Response.json({success:true,data:[{...charge,amount:1}],pagination:{hasMore:false}}))).status,'unknown');
    assert.equal((await reconcileTransparentOperation(db,config,async()=>Response.json({success:true,data:[charge],pagination:{hasMore:false}}))).status,'approved');
    const row=sqlite.prepare('SELECT card_token_cipher FROM transparent_billing_operation WHERE id=?').get(op.id);
    assert.equal(await openCardToken(vaultSecret,'org-a','sandbox',row.card_token_cipher),'dev_card_4242');
  } finally {sqlite.close();}
});

test('reconciliation settles only verified paid or failed card charges',async()=>{
  const {sqlite,db}=database(), vaultSecret=btoa('k'.repeat(32));
  try {
    for(const status of ['PAID','FAILED']) {
      const op=await reserveTransparentCycle(db,{...cycle,organizationId:'org-'+status});
      await claimTransparentSubmission(db,op.id);
      const charge={id:'card_'+status,amount:9990,currency:'BRL',devMode:true,status,
        cardToken:'dev_card_4242',metadata:{billingReference:op.reference}};
      const config={id:op.id,apiKey:'abc_dev_test',vaultSecret};
      const response=async data=>Response.json({success:true,data:[data],pagination:{hasMore:false}});
      assert.equal((await reconcileTransparentOperation(db,config,()=>response({...charge,devMode:false}))).status,'unknown');
      assert.equal((await reconcileTransparentOperation(db,config,()=>response(charge))).status,status==='PAID'?'approved':'rejected');
      assert.equal(sqlite.prepare('SELECT provider_charge_id FROM transparent_billing_operation WHERE id=?').get(op.id).provider_charge_id,charge.id);
    }
  } finally {sqlite.close();}
});
