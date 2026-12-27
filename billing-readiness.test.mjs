import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { productionCheckoutAllowed } from './billing.mjs';

test('production checkout requires authorization and recent healthy provider evidence', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE platform_setting(id TEXT PRIMARY KEY,value TEXT); CREATE TABLE billing_provider_health(mode TEXT PRIMARY KEY,checked_at TEXT,result TEXT)");
  const APP = { prepare(sql) { return { async first() { return db.prepare(sql).get() || null; } }; } };
  const env = { APP, ABACATEPAY_API_KEY:'abc_prod_test', ABACATEPAY_WEBHOOK_SECRET:'test', ABACATEPAY_PRO_PRODUCT_ID:'prod_test' };
  try {
    assert.equal(await productionCheckoutAllowed(env), false);
    db.exec("INSERT INTO platform_setting VALUES('billing_production_authorized','production')");
    assert.equal(await productionCheckoutAllowed(env), false);
    const save = db.prepare("INSERT OR REPLACE INTO billing_provider_health VALUES('production',?,?)");
    save.run(new Date().toISOString(), JSON.stringify({ product:'ok', webhook:'missing_events' }));
    assert.equal(await productionCheckoutAllowed(env), false);
    save.run(new Date(Date.now()-27*3600000).toISOString(), JSON.stringify({ product:'ok', webhook:'ok' }));
    assert.equal(await productionCheckoutAllowed(env), false);
    save.run(new Date().toISOString(), JSON.stringify({ product:'ok', webhook:'ok' }));
    assert.equal(await productionCheckoutAllowed(env), true);
    save.run(new Date().toISOString(), '{');
    assert.equal(await productionCheckoutAllowed(env), false);
  } finally { db.close(); }
});
