import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
test('credential-free reads preserve signed-out contracts without a database lookup',async()=>{
 const env={APP:{},AUTH_SECRET:'local-test',PLATFORM_ADMIN_EMAIL:'admin@example.test'};
 for(const path of ['/api/auth/get-session','/api/workspace','/api/support','/api/admin/billing-mode']){
  const r=await worker.fetch(new Request('https://kit.volupai.com'+path),env);
  assert.equal(r.headers.get('Cache-Control'),'no-store');
  if(path.endsWith('get-session')) {assert.equal(r.status,200);assert.equal(await r.json(),null);}
  else {assert.equal(r.status,401);assert.ok((await r.json()).error);}
 }
});
