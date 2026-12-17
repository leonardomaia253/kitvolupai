import test from 'node:test';
import assert from 'node:assert/strict';
import { transparentCheckoutAvailable } from './transparent-billing-api.mjs';

const env={TRANSPARENT_BILLING_ENABLED:'true',BILLING_VAULT_KEY:'fixture',
  ABACATEPAY_PUBLIC_KEY:'pk_prod123',ABACATEPAY_PUBLIC_KEY_SANDBOX:'pk_sandbox123',
  ABACATEPAY_API_KEY:'abc_prod_fixture',ABACATEPAY_API_KEY_SANDBOX:'abc_dev_fixture',
  ABACATEPAY_WEBHOOK_SECRET:'fixture',ABACATEPAY_WEBHOOK_SECRET_SANDBOX:'fixture',
  ABACATEPAY_PRO_PRODUCT_ID:'prod_test',ABACATEPAY_PRO_PRODUCT_ID_SANDBOX:'prod_test',
  APP:{prepare(){return {async first(){return {value:'production'};}};}}};

test('transparent checkout requires environment-specific configuration and production authorization',async()=>{
  assert.equal(await transparentCheckoutAvailable(env,'sandbox'),true);
  assert.equal(await transparentCheckoutAvailable(env,'production'),false);
  assert.equal(await transparentCheckoutAvailable({...env,TRANSPARENT_BILLING_PRODUCTION_ENABLED:'true'},'production'),true);
  assert.equal(await transparentCheckoutAvailable({...env,ABACATEPAY_PUBLIC_KEY_SANDBOX:''},'sandbox'),false);
  assert.equal(await transparentCheckoutAvailable({...env,ABACATEPAY_API_KEY_SANDBOX:env.ABACATEPAY_API_KEY},'sandbox'),false);
  assert.equal(await transparentCheckoutAvailable({...env,BILLING_VAULT_KEY:''},'sandbox'),false);
});
