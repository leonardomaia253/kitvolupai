import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {notifyPartners} from './partner-notifications.mjs';
import {partnerTemplate,emailHtml} from './email-templates.mjs';
test('partner outbox deduplicates, retries and uses the email binding',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
 sql.exec(`CREATE TABLE organization(id TEXT PRIMARY KEY); CREATE TABLE user(id TEXT PRIMARY KEY,email TEXT,emailVerified INTEGER);
 CREATE TABLE member(organizationId TEXT,userId TEXT);
 CREATE TABLE billing_transition(organization_id TEXT,dev_mode INTEGER,kind TEXT,operation_id TEXT,status TEXT,amount_delta_brl_cents INTEGER,recorded_at TEXT);
 `);
 for(const file of ['0043_partner_finance.sql','0044_partner_email.sql','0045_finance_controls.sql','0046_partner_portal.sql'])sql.exec(readFileSync('migrations-app/'+file,'utf8'));
 sql.exec(`INSERT INTO organization VALUES('org'); INSERT INTO user VALUES('u','p@example.test',1);
 INSERT INTO partner(id,name,rate_bps,pix_type,pix_cipher,pix_hash,created_at,email,beneficiary_verified_at,terms_version) VALUES('p','Teste',5000,'EMAIL','cipher','hash','2026-01-01','p@example.test','2026-01-01','partners-v1');
 INSERT INTO partner_attribution VALUES('org','p',5000,'2026-01-01');
 INSERT INTO billing_transition VALUES('org',0,'charge','op','approved',50000,'2026-01-02');
 INSERT INTO billing_transition VALUES('org',0,'charge','op','approved',50000,'2026-01-02');
 INSERT INTO billing_transition VALUES('org',0,'incident','op','refunded',-50000,'2026-01-03');`);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM partner_email_outbox').get().n,4);
 const APP={prepare(q){return {bind(...args){return {all:()=>({results:sql.prepare(q).all(...args)}),first:()=>sql.prepare(q).get(...args),run:async()=>sql.prepare(q).run(...args)}}}}};
 let fail=true;const sent=[];
 const env={APP,AUTH_EMAIL_FROM:'from@example.test',EMAIL:{async send(m){if(fail)throw Error('offline');sent.push(m)}}};
 const now=new Date('2026-01-04T00:00:00Z');
 await notifyPartners(env,now);fail=false;
 await notifyPartners(env,new Date(now.getTime()+3600001));
 assert.equal(sent.length,0);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM partner_email_outbox WHERE delivery_state='unknown'").get().n,4);
 sql.exec("UPDATE partner_email_outbox SET delivery_state='pending',attempted_at=NULL WHERE delivery_state='unknown'");
 await notifyPartners(env,new Date(now.getTime()+3600001));
 await notifyPartners(env,new Date(now.getTime()+7200002));
 assert.equal(sent.length,4);assert.ok(sent.every(m=>m.to==='p@example.test'&&m.html&&m.text));
 }finally{sql.close()}
});
test('templates escape HTML and do not render unknown events',()=>{
 assert.match(emailHtml('<script>'),/&lt;script&gt;/);
 assert.equal(partnerTemplate({kind:'unknown'}),null);
});
