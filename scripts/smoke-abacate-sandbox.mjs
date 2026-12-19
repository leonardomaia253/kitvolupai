import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { getPlatformProxy } from 'wrangler';
import { createAuth } from '../auth.mjs';
import worker from '../worker.mjs';

// Isolated local D1. Submission requires a fresh sandbox SDK token and explicit opt-in.
const key=process.env.ABACATEPAY_API_KEY_SANDBOX;
if(!key?.startsWith('abc_dev_')) throw new Error('Informe uma chave exclusivamente sandbox.');
const submit=process.argv.includes('--submit');
const token=process.env.ABACATEPAY_SANDBOX_CARD_TOKEN;
if(submit && !/^ctok_[A-Za-z0-9_-]{8,200}$/.test(token || '')) throw new Error('Informe um token SDK sandbox novo para --submit.');
const root=await mkdtemp(join(tmpdir(),'kit-abacate-smoke-'));
let proxy, submitted=false, confirmed=false;
try {
  execFileSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','d1','migrations','apply','kitvolupai-app','--local','--persist-to',root],{stdio:'pipe',env:{...process.env,CI:'true'}});
  proxy=await getPlatformProxy({configPath:resolve('wrangler.jsonc'),persist:{path:join(root,'v3')},remoteBindings:false,envFiles:[]});
  const env={...proxy.env,AUTH_SECRET:'local-sandbox-smoke-secret-32-characters',ACCOUNT_EMAIL_ENABLED:'false',
    ABACATEPAY_API_KEY_SANDBOX:key,ABACATEPAY_WEBHOOK_SECRET_SANDBOX:'local-smoke-webhook-secret',
    ABACATEPAY_PRO_PRODUCT_ID_SANDBOX:'prod_cgxu2UE3424S3AzfkjHpRtCu',
    TRANSPARENT_BILLING_ENABLED:'true',BILLING_VAULT_KEY:btoa('k'.repeat(32))};
  const auth=createAuth(env);
  const signup=await auth.api.signUpEmail({body:{name:'Sandbox smoke',email:'sandbox-smoke@example.test',password:'local-smoke-password-123'},asResponse:true});
  assert.equal(signup.status,200);
  const user=(await signup.json()).user;
  const cookie=signup.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ');
  const now=new Date().toISOString();
  await env.APP.batch([
    env.APP.prepare("INSERT INTO organization (id,name,slug,createdAt) VALUES ('smoke-org','Smoke','smoke-org',?)").bind(now),
    env.APP.prepare("INSERT INTO member (id,organizationId,userId,role,createdAt) VALUES ('smoke-member','smoke-org',?,'owner',?)").bind(user.id,now),
    env.APP.prepare("UPDATE platform_setting SET value='sandbox' WHERE id='billing_mode'")
  ]);
  const origin='https://kit.volupai.com';
  const call=(path,body)=>worker.fetch(new Request(origin+path,{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({organizationId:'smoke-org',...body})}),env);
  const config=await call('/api/billing/transparent/config',{});
  const data=await config.json();
  assert.equal(config.status,200); assert.equal(data.enabled,true); assert.equal(data.mode,'sandbox');
  if(submit) {
    submitted=true;
    const response=await call('/api/billing/transparent/submit',{token,acceptLegal:true,acceptRecurring:true,
      customer:{name:'Maria Silva',email:'maria@example.com',taxId:'52998224725',cellphone:'11999999999'}});
    const result=await response.json();
    assert.equal(result.status,'approved','Sandbox payment was not approved; inspect provider and local ledger before retrying.');
    const row=await env.APP.prepare("SELECT status FROM abacate_subscription WHERE organization_id='smoke-org'").first();
    assert.equal(row?.status,'active');
    const cancel=await call('/api/billing/cancel',{});
    assert.equal(cancel.status,200);
    confirmed=true;
    console.log('Cobrança sandbox confirmada e assinatura local cancelada.');
  } else console.log('Configuração sandbox validada localmente. Nenhuma cobrança enviada.');
} finally {
  if(proxy) await proxy.dispose();
  if(submitted && !confirmed) console.error('D1 local preservado para conciliação:',root);
  else if(dirname(resolve(root))===resolve(tmpdir())) await rm(root,{recursive:true,force:true});
}
