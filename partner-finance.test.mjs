import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {reservePayout,financialSummary,validPix,localDay,claimApprovedPayout,financeApprover,recentFinanceSession} from './partner-finance.mjs';
function fixture(){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(`CREATE TABLE organization(id TEXT PRIMARY KEY); CREATE TABLE user(id TEXT PRIMARY KEY,email TEXT,emailVerified INTEGER);
 CREATE TABLE member(organizationId TEXT,userId TEXT);
 CREATE TABLE billing_transition(organization_id TEXT,dev_mode INTEGER,kind TEXT,operation_id TEXT,status TEXT,amount_delta_brl_cents INTEGER,recorded_at TEXT);
 CREATE TABLE transparent_payment_incident(operation_id TEXT,status TEXT,dev_mode INTEGER);
 CREATE TABLE abacate_subscription(dev_mode INTEGER,status TEXT,cycle TEXT,amount INTEGER,created_at TEXT,canceled_at TEXT);`);
 for(const f of ['0043_partner_finance.sql','0044_partner_email.sql','0045_finance_controls.sql','0046_partner_portal.sql'])sqlite.exec(readFileSync('migrations-app/'+f,'utf8'));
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
