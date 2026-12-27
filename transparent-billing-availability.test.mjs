import test from 'node:test';
import assert from 'node:assert/strict';
import { transparentCheckoutAvailable } from './transparent-billing-api.mjs';
import { BILLING_WEBHOOK_EVENTS } from './billing-health.mjs';

const env={TRANSPARENT_BILLING_ENABLED:'true',BILLING_VAULT_KEY:'fixture',
  ABACATEPAY_PUBLIC_KEY:'pk_prod123',ABACATEPAY_PUBLIC_KEY_SANDBOX:'pk_sandbox123',
  ABACATEPAY_API_KEY:'abc_prod_fixture',ABACATEPAY_API_KEY_SANDBOX:'abc_dev_fixture',
  ABACATEPAY_WEBHOOK_SECRET:'fixture',ABACATEPAY_WEBHOOK_SECRET_SANDBOX:'fixture',
  ABACATEPAY_PRO_PRODUCT_ID:'prod_test',ABACATEPAY_PRO_PRODUCT_ID_SANDBOX:'prod_test',
  APP_ORIGIN:'https://kit.volupai.com',APP:{prepare(sql){return {async first(){
    return sql.includes('billing_provider_health')
      ? {checked_at:new Date().toISOString(),result:JSON.stringify({product:'ok',webhook:'ok'})}
      : {value:'production'};
  }};}}};

test('transparent checkout requires environment-specific configuration and production authorization',async()=>{
  assert.equal(await transparentCheckoutAvailable(env,'sandbox'),true);
  assert.equal(await transparentCheckoutAvailable(env,'production'),false);
  const production={...env,TRANSPARENT_BILLING_PRODUCTION_ENABLED:'true'};
  const fetcher=async url=>new URL(url).pathname.endsWith('/products/get')
    ?Response.json({success:true,data:{id:'prod_test',devMode:false,status:'ACTIVE',currency:'BRL',price:9990,cycle:'MONTHLY'}})
    :Response.json({success:true,data:[]});
  assert.equal(await transparentCheckoutAvailable(production,'production',fetcher),false);
  const ready=async url=>new URL(url).pathname.endsWith('/products/get')
    ?fetcher(url):Response.json({success:true,data:[{endpoint:'https://kit.volupai.com/api/webhooks/abacatepay',devMode:false,v2:true,events:BILLING_WEBHOOK_EVENTS}]});
  assert.equal(await transparentCheckoutAvailable(production,'production',ready),true);
  assert.equal(await transparentCheckoutAvailable({...env,ABACATEPAY_PUBLIC_KEY_SANDBOX:''},'sandbox'),false);
  assert.equal(await transparentCheckoutAvailable({...env,ABACATEPAY_API_KEY_SANDBOX:env.ABACATEPAY_API_KEY},'sandbox'),false);
  assert.equal(await transparentCheckoutAvailable({...env,BILLING_VAULT_KEY:''},'sandbox'),false);
});
