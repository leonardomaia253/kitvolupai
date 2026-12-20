import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { pricingApprovals } from './pricing-approvals.mjs';

test('pricing approvals enforce policy, tenancy, separation of duties and replay',async()=>{
  const sql=new DatabaseSync(':memory:');
  try {
    sql.exec("CREATE TABLE organization (id TEXT PRIMARY KEY); INSERT INTO organization VALUES ('org'),('other')");
    sql.exec(readFileSync('migrations-app/0031_pricing_approvals.sql','utf8'));
    sql.exec("CREATE TABLE commercial_record (organization_id TEXT,collection TEXT,record_id TEXT,payload TEXT,deleted INTEGER)");
    sql.exec("CREATE TABLE user (id TEXT,name TEXT)");
    sql.prepare("INSERT INTO commercial_record VALUES ('org','pricing-policy','default',?,0)").run(JSON.stringify({id:'default',limit:10,floor:null}));
    const APP={prepare(query){return {bind(...args){return {
      async first(){return sql.prepare(query).get(...args)||null;},
      async all(){return {results:sql.prepare(query).all(...args)};},
      async run(){return {meta:{changes:sql.prepare(query).run(...args).changes}};}
    };}};}};
    const call=async({org='org',role='member',user='requester',path='',body,method='POST'}={})=>{
      const url=new URL('https://kit.test/api/pricing/approvals'+path);
      const request=new Request(url,{method,...(body?{body:JSON.stringify(body)}:{})});
      const response=await pricingApprovals(request,{APP},url,{id:org,role},user);
      return {status:response.status,data:await response.json()};
    };
    const payload={requestKey:crypto.randomUUID(),context:'Acme',referenceCents:100000,discountBps:1500,reason:'Contrato anual'};
    assert.equal((await call({body:{...payload,discountBps:1000}})).status,409);
    const created=await call({body:payload}); assert.equal(created.status,201);
    const replay=await call({body:payload}); assert.equal(replay.data.id,created.data.id);
    assert.equal((await call({body:{...payload,reason:'Outro'}})).status,409);
    const path='/'+created.data.id+'/decision', body={decision:'approved',reason:'Margem validada'};
    assert.equal((await call({path,body,user:'requester',role:'owner'})).status,403);
    assert.equal((await call({path,body,user:'other',role:'member'})).status,403);
    assert.equal((await call({path,body,user:'other',role:'admin',org:'other'})).status,404);
    assert.equal((await call({path,body,user:'other',role:'admin'})).status,200);
    assert.equal((await call({path,body,user:'other',role:'admin'})).status,200);
    assert.equal((await call({path,body:{decision:'rejected',reason:'Mudou'},user:'other',role:'admin'})).status,409);
    const list=await call({method:'GET',user:'other',role:'admin'});
    assert.equal(list.data.requests.length,1); assert.equal(list.data.requests[0].status,'approved');
    assert.equal((await call({method:'GET',user:'other',role:'member'})).data.requests.length,0);
  } finally { sql.close(); }
});
