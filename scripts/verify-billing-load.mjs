import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { BILLING_BATCH_SIZE, BILLING_CONCURRENCY, reconcileScheduled } from '../billing-scheduler.mjs';

// Local synthetic workload. No provider requests or customer data are used.
const count = 10000, db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE abacate_subscription (id TEXT PRIMARY KEY,status TEXT,last_reconciled_at TEXT,
  created_at TEXT,period_end TEXT,dev_mode INTEGER,external_id TEXT,checkout_state TEXT,
  updated_at TEXT,checkout_url TEXT,checkout_id TEXT,
  billing_kind TEXT NOT NULL DEFAULT 'hosted' CHECK(billing_kind IN ('hosted','transparent')));
  CREATE INDEX schedule_idx ON abacate_subscription(status,last_reconciled_at,created_at)`);
const insert = db.prepare("INSERT INTO abacate_subscription (id,status,created_at,dev_mode,external_id,checkout_state) VALUES (?,'pending',?,1,?,'ready')");
const now = new Date().toISOString();
db.exec('BEGIN');
for (let i = 0; i < count; i++) insert.run('id' + i, now, 'external' + i);
db.exec('COMMIT');
const APP = { prepare(sql) { return { bind(...args) { return {
  async all() { return { results: db.prepare(sql).all(...args) }; },
  async first() { return db.prepare(sql).get(...args) || null; },
  async run() { return { meta: { changes: db.prepare(sql).run(...args).changes } }; },
}; } }; } };
const env = { APP, ABACATEPAY_API_KEY_SANDBOX: 'abc_dev_fixture', ABACATEPAY_WEBHOOK_SECRET_SANDBOX: 'fixture', ABACATEPAY_PRO_PRODUCT_ID_SANDBOX: 'prod_fixture' };
const seen = new Set(), original = globalThis.fetch;
let concurrent = 0, peak = 0, processed = 0, reviewRequired = 0, rounds = 0;
globalThis.fetch = async target => {
  const url = new URL(target);
  assert.equal(url.hostname, 'api.abacatepay.com');
  assert.equal(url.pathname, '/v2/subscriptions/checkouts/list');
  const id = url.searchParams.get('externalId');
  assert.ok(id && !seen.has(id), 'duplicate provider lookup');
  seen.add(id); peak = Math.max(peak, ++concurrent);
  await Promise.resolve(); concurrent--;
  return Response.json({ success: true, data: [{ id: 'bill_' + id, externalId: id, devMode: true, status: 'PENDING', url: 'https://app.abacatepay.com/pay/bill_' + id }] });
};
const start = Date.now();
try {
  while (rounds < Math.ceil(count / BILLING_BATCH_SIZE) + 1) {
    const stats = await reconcileScheduled(env, { includeRefunds: false });
    rounds++; processed += stats.processed; reviewRequired += stats.reviewRequired;
    if (!stats.processed) break;
  }
  assert.equal(processed, count); assert.equal(seen.size, count);
  assert.equal(reviewRequired, 0); assert.ok(peak <= BILLING_CONCURRENCY);
  console.log(JSON.stringify({ syntheticSubscriptions: count, processed, providerLookups: seen.size, peakConcurrency: peak, rounds, elapsedMs: Date.now() - start }));
} finally { globalThis.fetch = original; db.close(); }
