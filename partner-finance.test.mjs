import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {reservePayout,financialSummary,validPix,localDay} from './partner-finance.mjs';
function fixture(){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(`CREATE TABLE organization(id TEXT PRIMARY KEY);
 CREATE TABLE billing_transition(organization_id TEXT,dev_mode INTEGER,kind TEXT,operation_id TEXT,status TEXT,amount_delta_brl_cents INTEGER,recorded_at TEXT);
 CREATE TABLE transparent_payment_incident(operation_id TEXT,status TEXT,dev_mode INTEGER);
 CREATE TABLE abacate_subscription(dev_mode INTEGER,status TEXT,cycle TEXT,amount INTEGER,created_at TEXT,canceled_at TEXT);`);
 sqlite.exec(readFileSync('migrations-app/0043_partner_finance.sql','utf8'));
 const db={prepare(sql){const stmt=sqlite.prepare(sql);return {
  bind(...args){return {run:()=>({meta:{changes:Number(stmt.run(...args).changes)}}),first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)})}},
  run:()=>({meta:{changes:Number(stmt.run().changes)}}),first:()=>stmt.get(),all:()=>({results:stmt.all()})
 }}};
 sqlite.exec(`INSERT INTO organization VALUES('org');
 INSERT INTO partner VALUES('p','Parceiro',5000,'EMAIL','cipher','hash','2020-01-01');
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
test('Pix format and timezone',()=>{
 assert.equal(validPix('EMAIL','partner@example.com'),true);
 assert.equal(validPix('CPF','abc'),false);
 assert.equal(localDay(new Date('2026-01-01T01:00:00Z')),'2025-12-31');
});
