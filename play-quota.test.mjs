import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.mjs';

test('falhas do GitHub devolvem a cota sem duplicar reservas', async () => {
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE durable_rate_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, hits INTEGER NOT NULL)');
  const LINKS={prepare(sql){return {bind(...args){return {
    async first(){return db.prepare(sql).get(...args);},
    async run(){return db.prepare(sql).run(...args);}
  };}};}};
  const original=globalThis.fetch;
  const sha='a'.repeat(40);
  const request=()=>new Request('https://kit.example/api/play/audit',{method:'POST',
    headers:{'Content-Type':'application/json',Origin:'https://kit.example','CF-Connecting-IP':'192.0.2.1'},
    body:JSON.stringify({repository:'owner/repo'})});
  try {
    globalThis.fetch=async()=>new Response('',{status:403});
    for(let i=0;i<4;i++) assert.equal((await worker.fetch(request(),{LINKS})).status,429);
    globalThis.fetch=async url=>Response.json(url.includes('/git/trees/')?{tree:[]}:
      url.includes('/commits/')?{sha,commit:{tree:{sha}}}:{default_branch:'main',private:false});
    const response=await worker.fetch(request(),{LINKS});
    assert.equal(response.status,200);
    assert.equal((await response.json()).quota.used,1);
  } finally {globalThis.fetch=original; db.close();}
});

test('continuação assinada não cobra nova análise e rejeita cursor adulterado',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE durable_rate_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, hits INTEGER NOT NULL)');
  const LINKS={prepare(sql){return {bind(...args){return {
    async first(){return db.prepare(sql).get(...args);}, async run(){return db.prepare(sql).run(...args);}
  };}};}};
  const original=globalThis.fetch, sha='a'.repeat(40);
  const env={LINKS,AUTH_SECRET:'test-secret-with-sufficient-length'};
  const request=body=>new Request('https://kit.example/api/play/audit',{method:'POST',
    headers:{'Content-Type':'application/json',Origin:'https://kit.example','CF-Connecting-IP':'192.0.2.2'},body:JSON.stringify(body)});
  try {
    globalThis.fetch=async url=>{
      if(url.startsWith('https://raw.githubusercontent.com/')) return new Response('android.permission.CAMERA');
      if(url.includes('/git/trees/')) return Response.json({tree:Array.from({length:25},(_,i)=>({type:'blob',size:10,sha,path:'src/file'+i+'.kt'}))});
      if(url.includes('/commits/')) return Response.json({sha,commit:{tree:{sha}}});
      return Response.json({default_branch:'main',private:false});
    };
    const first=await (await worker.fetch(request({repository:'owner/repo'}),env)).json();
    assert.equal(first.quota.used,1); assert.ok(first.nextCursor);
    assert.equal((await worker.fetch(request({repository:'owner/repo',cursor:first.nextCursor+'x'}),env)).status,400);
    const second=await (await worker.fetch(request({repository:'owner/repo',cursor:first.nextCursor}),env)).json();
    assert.equal(second.scanned,1); assert.equal(second.nextCursor,null);
    assert.equal(db.prepare("SELECT hits FROM durable_rate_limits WHERE key LIKE 'tool-quota:play:%'").get().hits,1);
  } finally {globalThis.fetch=original; db.close();}
});
