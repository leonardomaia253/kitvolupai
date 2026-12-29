import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {timed,summary,markVerified} from './auth-latency.mjs';
test('latency excludes unsigned requests and redacts object ids and query strings',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec(readFileSync('migrations-app/0042_auth_latency.sql','utf8'));
 const APP={prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {run:()=>stmt.run(...args)}},all:()=>({results:stmt.all()})}}};
 const pending=[],ctx={waitUntil:p=>pending.push(p)};
 const req=new Request('https://kit.volupai.com/api/proposals/private-id?organizationId=private');
 const run=()=>timed(req,{APP},ctx,async()=>new Response(null,{status:503}));
 await run();assert.equal(pending.length,0);
 markVerified(req.headers);await run();await Promise.all(pending);
 const rows=await summary(APP);assert.equal(rows.length,1);assert.equal(rows[0].route,'GET /api/proposals/*');assert.equal(rows[0].errors,1);
 }finally{db.close()}
});
