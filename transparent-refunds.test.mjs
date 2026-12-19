import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync,readFileSync } from 'node:fs';
import { reconcileTransparentRefund } from './transparent-refunds.mjs';

test('transparent refund claims once and reconciles a lost provider response',async()=>{
  const sql=new DatabaseSync(':memory:');
  try {
    for(const file of readdirSync('migrations-app').filter(f=>f.endsWith('.sql')).sort())
      sql.exec(readFileSync('migrations-app/'+file,'utf8'));
    const APP={prepare(query){return {bind(...args){return {
      async first(){return sql.prepare(query).get(...args)||null;},
      async run(){return {meta:{changes:sql.prepare(query).run(...args).changes}};},
    };}};},async batch(statements){sql.exec('BEGIN');try{for(const s of statements) await s.run();sql.exec('COMMIT');}
      catch(e){sql.exec('ROLLBACK');throw e;}}};
    const now='2026-12-17T00:00:00.000Z';
    sql.prepare("INSERT INTO transparent_billing_operation(id,organization_id,dev_mode,cycle_start,amount,reference,status,provider_charge_id,created_at,updated_at) VALUES ('op','org',1,?,9990,'ref','approved','card_one',?,?)").run(now,now,now);
    sql.exec("INSERT INTO organization(id,name,slug,createdAt) VALUES ('org','Org','org','2026')");
    sql.prepare("INSERT INTO financial_refund(provider,dev_mode,payment_id,organization_id,operation_id,status,reason,updated_at) VALUES ('abacatepay',1,'card_one','org','refund','requested','Pedido duplicado',?)").run(now);
    const row=sql.prepare('SELECT * FROM financial_refund').get();
    let posts=0, status='APPROVED';
    const fetcher=async (url,options)=>{
      if(options.method==='POST') {posts++;status='REFUNDED';throw Error('response lost');}
      return Response.json({success:true,data:{id:'card_one',amount:9990,currency:'BRL',devMode:true,status,updatedAt:now,metadata:{billingReference:'ref'}}});
    };
    const env={APP,ABACATEPAY_API_KEY_SANDBOX:'abc_dev_test'};
    assert.equal(await reconcileTransparentRefund(env,row,true,fetcher),'unknown');
    assert.equal(await reconcileTransparentRefund(env,row,true,fetcher),'succeeded');
    assert.equal(posts,1);
    assert.equal(sql.prepare('SELECT status FROM transparent_payment_incident').get().status,'refunded');
    await assert.rejects(reconcileTransparentRefund(env,{...row,organization_id:'other'},true,fetcher),/owner/);
  } finally {sql.close();}
});
