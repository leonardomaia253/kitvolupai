import test from 'node:test';
import assert from 'node:assert/strict';
import { checkBillingProvider, refreshBillingHealth, registerMissingProductionWebhook, registerTransparentWebhookSupplement, BILLING_WEBHOOK_EVENTS } from './billing-health.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const env = { APP_ORIGIN: 'https://kit.volupai.com', ABACATEPAY_API_KEY_SANDBOX: 'abc_dev_test', ABACATEPAY_WEBHOOK_SECRET_SANDBOX: 'secret', ABACATEPAY_PRO_PRODUCT_ID_SANDBOX: 'prod_test' };
const events = [...BILLING_WEBHOOK_EVENTS];
test('provider health checks product identity, price, environment and webhook events', async () => {
  let price = 9990, hooks = [{ endpoint: 'https://kit.volupai.com/api/webhooks/abacatepay', devMode: true, v2: true, events }];
  const fetcher = async (target, init) => {
    assert.equal(init.headers.Authorization, 'Bearer abc_dev_test');
    const url = new URL(target);
    if (url.pathname.endsWith('/products/get')) {
      assert.equal(url.searchParams.get('id'), 'prod_test');
      return Response.json({ success: true, data: { id: 'prod_test', devMode: true, status: 'ACTIVE', currency: 'BRL', price, cycle: 'MONTHLY' } });
    }
    return Response.json({ success: true, data: hooks });
  };
  assert.deepEqual(await checkBillingProvider(env, 'sandbox', fetcher), { product: 'ok', webhook: 'ok' });
  hooks[0].events=events.filter(event=>event!=='transparent.refunded');
  assert.deepEqual(await checkBillingProvider(env, 'sandbox', fetcher), { product: 'ok', webhook: 'missing_events', missingEvents:['transparent.refunded'] });
  price = 1; hooks = [];
  assert.deepEqual(await checkBillingProvider(env, 'sandbox', fetcher), { product: 'mismatch', webhook: 'missing' });
  assert.deepEqual(await checkBillingProvider(env, 'production', fetcher), { product: 'not_configured', webhook: 'not_configured' });
  assert.deepEqual(await checkBillingProvider(env, 'sandbox', async () => new Response('', { status: 403 })), { product: 'http_403', webhook: 'http_403' });
});

test('scheduled health checks claim each environment once and retry unhealthy checks sooner', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('migrations-app/0022_billing_provider_health.sql', 'utf8'));
  const APP = { prepare(sql) { return { bind(...args) { return { async first() { return db.prepare(sql).get(...args); }, async run() { return db.prepare(sql).run(...args); } }; } }; } };
  try {
    await refreshBillingHealth({ APP }); await refreshBillingHealth({ APP });
    const rows = db.prepare('SELECT * FROM billing_provider_health').all();
    assert.equal(rows.length, 2); assert.ok(rows.every(row => row.checked_at && JSON.parse(row.result).product === 'not_configured'));
    assert.ok(rows.every(row=>Date.parse(row.next_check_at)-Date.parse(row.checked_at)<=16*60000));
  } finally { db.close(); }
});

test('production webhook registration requires explicit flag and never repeats an uncertain POST', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('migrations-app/0022_billing_provider_health.sql', 'utf8'));
  db.exec(readFileSync('migrations-app/0023_webhook_registration.sql', 'utf8'));
  const APP = { prepare(sql) { return { bind(...args) { return { async first() { return db.prepare(sql).get(...args); }, async run() { return db.prepare(sql).run(...args); } }; } }; } };
  const prod = { APP, APP_ORIGIN: env.APP_ORIGIN, ABACATEPAY_API_KEY: 'abc_prod_test', ABACATEPAY_WEBHOOK_SECRET: 'x'.repeat(32), ABACATEPAY_PRO_PRODUCT_ID: 'prod_live' };
  let posts = 0;
  const fetcher = async (target, init) => {
    if (init.method === 'POST') { posts++; throw Error('response lost'); }
    return new URL(target).pathname.endsWith('/products/get')
      ? Response.json({ success: true, data: { id: 'prod_live', devMode: false, status: 'ACTIVE', currency: 'BRL', price: 9990, cycle: 'MONTHLY' } })
      : Response.json({ success: true, data: [] });
  };
  try {
    await registerMissingProductionWebhook(prod, fetcher); assert.equal(posts, 0);
    prod.REGISTER_KIT_PRODUCTION_WEBHOOK_ONCE = 'true';
    await registerMissingProductionWebhook(prod, fetcher); await registerMissingProductionWebhook(prod, fetcher);
    assert.equal(posts, 1); assert.equal(db.prepare('SELECT status FROM billing_webhook_registration').get().status, 'unknown');
  } finally { db.close(); }
});

test('transparent supplement preserves existing events and claims creation once', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('migrations-app/0022_billing_provider_health.sql','utf8'));
  db.exec(readFileSync('migrations-app/0036_webhook_supplement.sql','utf8'));
  const APP = { prepare(sql) { return { bind(...args) { return {
    async first() { return db.prepare(sql).get(...args); },
    async run() { return db.prepare(sql).run(...args); },
  }; } }; } };
  const config = { APP, APP_ORIGIN:env.APP_ORIGIN, ABACATEPAY_API_KEY:'abc_prod_test',
    ABACATEPAY_WEBHOOK_SECRET:'x'.repeat(32), ABACATEPAY_PRO_PRODUCT_ID:'prod_live',
    REGISTER_KIT_TRANSPARENT_WEBHOOK_ONCE:'production' };
  const hooks = [{ endpoint:env.APP_ORIGIN+'/api/webhooks/abacatepay', devMode:false, v2:true,
    events:events.filter(e=>!e.startsWith('transparent.')) }];
  let posts=0;
  const fetcher=async (target, init) => {
    if (init.method==='POST') {
      posts++;
      const body=JSON.parse(init.body);
      assert.deepEqual(body.events,events.filter(e=>e.startsWith('transparent.')));
      hooks.push({endpoint:body.endpoint,events:body.events,devMode:false,v2:true});
      return Response.json({success:true});
    }
    return new URL(target).pathname.endsWith('/products/get')
      ? Response.json({success:true,data:{id:'prod_live',devMode:false,status:'ACTIVE',currency:'BRL',price:9990,cycle:'MONTHLY'}})
      : Response.json({success:true,data:hooks});
  };
  try {
    await registerTransparentWebhookSupplement(config,'sandbox',fetcher);
    await registerTransparentWebhookSupplement(config,'production',fetcher);
    await registerTransparentWebhookSupplement(config,'production',fetcher);
    assert.equal(posts,1);
    assert.equal(db.prepare('SELECT status FROM billing_webhook_supplement').get().status,'confirmed');
    assert.equal((await checkBillingProvider(config,'production',fetcher)).webhook,'ok');
    hooks[1].events.push('subscription.completed');
    assert.equal((await checkBillingProvider(config,'production',fetcher)).webhook,'invalid_supplement');
  } finally { db.close(); }
});
