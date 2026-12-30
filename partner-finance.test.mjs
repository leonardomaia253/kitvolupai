import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {reservePayout,financialSummary,validPix,localDay,claimApprovedPayout,financeApprover,recentFinanceSession,runAutomaticPartnerPayout,partnerPayoutReady} from './partner-finance.mjs';
import {sealBillingCustomer} from './billing-card-vault.mjs';
function fixture(){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(`CREATE TABLE organization(id TEXT PRIMARY KEY); CREATE TABLE user(id TEXT PRIMARY KEY,email TEXT,emailVerified INTEGER);
 CREATE TABLE member(organizationId TEXT,userId TEXT,role TEXT);
 CREATE TABLE billing_transition(organization_id TEXT,dev_mode INTEGER,kind TEXT,operation_id TEXT,status TEXT,amount_delta_brl_cents INTEGER,recorded_at TEXT);
 CREATE TABLE transparent_payment_incident(operation_id TEXT,status TEXT,dev_mode INTEGER);
 CREATE TABLE ai_cost_reservation(id TEXT PRIMARY KEY,dev_mode INTEGER,month_utc TEXT,estimated_micro_brl INTEGER);
 CREATE TABLE ai_cost_monthly(dev_mode INTEGER,month_utc TEXT,estimated_micro_brl INTEGER);
 CREATE TABLE abacate_subscription(dev_mode INTEGER,status TEXT,cycle TEXT,amount INTEGER,created_at TEXT,canceled_at TEXT);`);
 for(const f of ['0043_partner_finance.sql','0044_partner_email.sql','0045_finance_controls.sql','0046_partner_portal.sql','0047_automatic_partner_payouts.sql'])sqlite.exec(readFileSync('migrations-app/'+f,'utf8'));
 for(const f of ['0031_pricing_approvals.sql','0048_security_commercial_controls.sql'])sqlite.exec(readFileSync('migrations-app/'+f,'utf8'));
 const db={prepare(sql){const stmt=sqlite.prepare(sql);return {
  bind(...args){return {run:()=>({meta:{changes:Number(stmt.run(...args).changes)}}),first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)})}},
  run:()=>({meta:{changes:Number(stmt.run().changes)}}),first:()=>stmt.get(),all:()=>({results:stmt.all()})
 }}};
 db.batch=async statements=>statements.map(s=>s.run());
 sqlite.exec(`INSERT INTO organization VALUES('org');
 INSERT INTO partner(id,name,rate_bps,pix_type,pix_cipher,pix_hash,created_at) VALUES('p','Parceiro',5000,'EMAIL','cipher','hash','2020-01-01');
 UPDATE partner SET beneficiary_verified_at='2020-01-01',email='p@example.test',terms_version='partners-v1';
 INSERT INTO partner_attribution VALUES('org','p',5000,'2020-01-01');`);
 return {sqlite,db};
}
test('production earnings, retention, refund and deduplication',async()=>{
 const {sqlite,db}=fixture();
 try{
 sqlite.exec(`INSERT INTO billing_transition VALUES('org',1,'charge','sandbox','approved',50000,'2020-01-02');
 INSERT INTO billing_transition VALUES('org',0,'charge','op','approved',50000,'2020-01-02');
 INSERT INTO billing_transition VALUES('org',0,'charge','op','approved',50000,'2020-01-02');`);
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM partner_entry').get().n,1);
 assert.equal(sqlite.prepare('SELECT cents FROM partner_entry').get().cents,25000);
 assert.ok(sqlite.prepare('SELECT available_at FROM partner_entry').get().available_at.startsWith('2020-01-07'));
 assert.equal(await reservePayout(db,'p',9999),null);
 const id=await reservePayout(db,'p',10000);
 assert.ok(id);assert.equal(await reservePayout(db,'p',10000),null);
 sqlite.exec(`INSERT INTO billing_transition VALUES('org',0,'incident','op','refunded',-50000,'2020-01-09');`);
 assert.equal(sqlite.prepare('SELECT SUM(cents) n FROM partner_entry').get().n,0);
 assert.equal(await reservePayout(db,'p',10000,'2099-01-01'),null);
 assert.equal((await financialSummary(db)).history.length,12);
 }finally{sqlite.close()}
});
test('payout requires independent approval, verified beneficiary and unchanged balance',async()=>{
 const {sqlite,db}=fixture();
 try{
  sqlite.exec("INSERT INTO billing_transition VALUES('org',0,'charge','op','approved',50000,'2020-01-02')");
  const id=await reservePayout(db,'p',10000,'2026-12-30');
  sqlite.prepare('INSERT INTO partner_payout_approval(payout_id,requested_by) VALUES(?,?)').run(id,'requester');
  sqlite.exec("UPDATE partner SET beneficiary_verified_at=NULL");
  assert.equal(await claimApprovedPayout(db,id,'approver','2026-12-30T12:00:00.000Z','2026-12-30'),false);
  sqlite.exec("UPDATE partner SET beneficiary_verified_at='2026-12-30'");
  assert.equal(await claimApprovedPayout(db,id,'requester','2026-12-30T12:00:00.000Z','2026-12-30'),false);
  assert.equal(await claimApprovedPayout(db,id,'approver','2026-12-30T12:00:00.000Z','2026-12-30'),true);
  assert.equal(await claimApprovedPayout(db,id,'approver','2026-12-30T12:00:00.000Z','2026-12-30'),false);
 }finally{sqlite.close();}
});
test('finance roles and recent sessions fail closed',()=>{
 const env={PLATFORM_ADMIN_EMAIL:'owner@example.test',PLATFORM_FINANCE_APPROVER_EMAILS:'owner@example.test,finance@example.test'};
 assert.equal(financeApprover(env,'owner@example.test'),false);
 assert.equal(financeApprover(env,'FINANCE@example.test'),true);
 assert.equal(recentFinanceSession({session:{createdAt:'invalid'}}),false);
 assert.equal(recentFinanceSession({session:{createdAt:'2026-01-01T00:00:00Z'}},Date.parse('2026-01-01T00:16:00Z')),false);
 assert.equal(validPix('CPF','11111111111'),false);
});
test('Pix format and timezone',()=>{
 assert.equal(validPix('EMAIL','partner@example.com'),true);
 assert.equal(validPix('CPF','abc'),false);
 assert.equal(localDay(new Date('2026-01-01T01:00:00Z')),'2025-12-31');
});
test('automatic transfers require consent and send once with an idempotency key',async t=>{
 const {sqlite,db}=fixture(),key=btoa('x'.repeat(32));
 const env={APP:db,PARTNER_PAYOUT_ENABLED:'true',ABACATEPAY_API_KEY:'abc_prod_test',BILLING_VAULT_KEY:key};
 let calls=0;
 t.mock.method(globalThis,'fetch',async(_url,options)=>{
  calls++;const body=JSON.parse(options.body);
  return Response.json({success:true,data:{id:'tran_test123',externalId:body.externalId,devMode:false,amount:body.amount,platformFee:80,status:'COMPLETE'}});
 });
 try{
  sqlite.exec("INSERT INTO billing_transition VALUES('org',0,'charge','op','approved',50000,'2020-01-02')");
  sqlite.prepare('UPDATE partner SET pix_cipher=?,user_id=? WHERE id=?').run(await sealBillingCustomer(key,'p','production',{key:'p@example.test'}),null,'p');
  assert.equal(partnerPayoutReady(env),true);
  await runAutomaticPartnerPayout(env);assert.equal(calls,0);
  sqlite.exec("INSERT INTO user VALUES('u','p@example.test',1); UPDATE partner SET user_id='u',automatic_payout_consent_at='2026-01-01' WHERE id='p'");
  await runAutomaticPartnerPayout(env);await runAutomaticPartnerPayout(env);
  assert.equal(calls,1);
  assert.equal(sqlite.prepare('SELECT status FROM partner_payout').get().status,'complete');
  assert.equal(sqlite.prepare('SELECT approved_by FROM partner_payout_approval').get().approved_by,'system:policy');
 }finally{sqlite.close();}
});
test('failed automatic transfers block further payouts until review',async t=>{
 const {sqlite,db}=fixture(),key=btoa('x'.repeat(32));
 const env={APP:db,PARTNER_PAYOUT_ENABLED:'true',ABACATEPAY_API_KEY:'abc_prod_test',BILLING_VAULT_KEY:key};
 t.mock.method(globalThis,'fetch',async(_url,options)=>{
  const body=JSON.parse(options.body);
  return Response.json({success:true,data:{id:'tran_failed123',externalId:body.externalId,devMode:false,amount:body.amount,platformFee:80,status:'FAILED'}});
 });
 try{
  sqlite.exec("INSERT INTO user VALUES('u','p@example.test',1); INSERT INTO billing_transition VALUES('org',0,'charge','op','approved',50000,'2020-01-02')");
  sqlite.prepare("UPDATE partner SET pix_cipher=?,user_id='u',automatic_payout_consent_at='2026-01-01' WHERE id='p'").run(await sealBillingCustomer(key,'p','production',{key:'p@example.test'}));
  await runAutomaticPartnerPayout(env);
  const p=sqlite.prepare('SELECT automatic_payout_blocked_at,automatic_payout_consent_at FROM partner').get();
  assert.ok(p.automatic_payout_blocked_at);assert.equal(p.automatic_payout_consent_at,null);
 }finally{sqlite.close();}
});
test('monthly payout budget includes fees and holds risky referrals',async()=>{
 const {sqlite,db}=fixture();
 try{
  sqlite.exec("INSERT INTO billing_transition VALUES('org',0,'charge','op','approved',50000,'2020-01-02')");
  assert.equal(await reservePayout(db,'p',10000,'2026-12-01',null,10079),null);
  assert.ok(await reservePayout(db,'p',10000,'2026-12-01',null,10080));
  assert.equal(await reservePayout(db,'p',10000,'2026-12-02',null,10080),null);
  sqlite.exec("INSERT INTO partner_risk_review(partner_id,reason,created_at) VALUES('p','test','2026-12-01')");
  assert.equal(await reservePayout(db,'p',10000,'2027-01-01',null,1000000),null);
 }finally{sqlite.close();}
});
