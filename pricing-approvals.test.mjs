import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { pricingApprovals, verifyProposalPricing,consumePricingApproval } from './pricing-approvals.mjs';

test('pricing approvals enforce policy, tenancy, separation of duties and replay',async()=>{
  const sql=new DatabaseSync(':memory:');
  try {
    sql.exec("CREATE TABLE organization (id TEXT PRIMARY KEY); INSERT INTO organization VALUES ('org'),('other')");
    sql.exec(readFileSync('migrations-app/0031_pricing_approvals.sql','utf8'));
    sql.exec('ALTER TABLE pricing_approval ADD COLUMN consumed_at TEXT; ALTER TABLE pricing_approval ADD COLUMN consumed_reference TEXT;');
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
    const proposal={client:'Acme',subtotal:1000,discount:15,currency:'BRL'};
    await verifyProposalPricing({APP},'org','requester',proposal,created.data.id);
    assert.equal(proposal.pricingApprovalId,created.data.id);
    for (const [org,user,changes,id] of [
      ['org','requester',{},''], ['org','other',{},created.data.id],
      ['org','requester',{client:'Outro'},created.data.id],
      ['org','requester',{subtotal:1001},created.data.id],
      ['org','requester',{discount:16},created.data.id],
      ['org','requester',{currency:'USD'},created.data.id],
    ]) await assert.rejects(()=>verifyProposalPricing({APP},org,user,{...proposal,...changes},id),{status:409});
    await verifyProposalPricing({APP},'org','requester',{...proposal,discount:10},'');
    await consumePricingApproval({APP},'org','requester',proposal,'one');
    await assert.rejects(()=>consumePricingApproval({APP},'org','requester',proposal,'two'),{status:409});
    await assert.rejects(()=>verifyProposalPricing({APP},'org','requester',{...proposal},created.data.id),{status:409});
    sql.prepare("UPDATE commercial_record SET payload=? WHERE organization_id='org'").run(JSON.stringify({id:'default',limit:10,floor:30}));
    await assert.rejects(()=>verifyProposalPricing({APP},'org','requester',{...proposal,discount:0,cost:800},''),{status:409});
    await verifyProposalPricing({APP},'org','requester',{...proposal,discount:0,cost:600},'');
    sql.prepare("UPDATE commercial_record SET payload=? WHERE organization_id='org'").run(JSON.stringify({id:'default',limit:5,floor:null}));
    await assert.rejects(()=>verifyProposalPricing({APP},'org','requester',{...proposal,discount:10},''),{status:409});
  } finally { sql.close(); }
});
