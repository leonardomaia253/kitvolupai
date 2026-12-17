import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { BILLING_BATCH_SIZE, BILLING_CONCURRENCY, reconcileScheduled, recordBillingSchedulerHealth } from './billing-scheduler.mjs';

test('scheduled reconciliation drains batches without duplicate provider calls and bounds concurrency', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE abacate_subscription (
    id TEXT PRIMARY KEY, status TEXT, last_reconciled_at TEXT, created_at TEXT,
    period_end TEXT, dev_mode INTEGER, external_id TEXT, checkout_state TEXT, updated_at TEXT, checkout_url TEXT, checkout_id TEXT
  )`);
  const APP = { prepare(sql) { return { bind(...args) { return {
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async first() { return db.prepare(sql).get(...args) || null; },
    async run() { const result = db.prepare(sql).run(...args); return { meta: { changes: result.changes } }; },
  }; } }; } };
  const now = new Date().toISOString();
  const insert = db.prepare('INSERT INTO abacate_subscription (id,status,last_reconciled_at,created_at,period_end,dev_mode,external_id,checkout_state,updated_at) VALUES (?,?,NULL,?,?,1,?,?,?)');
  for (let i = 0; i < BILLING_BATCH_SIZE + 3; i++) insert.run('id' + i, 'pending', now, null, 'external' + i, 'ready', now);
  db.exec("ALTER TABLE abacate_subscription ADD COLUMN billing_kind TEXT DEFAULT 'hosted'");
  const env = { APP, ABACATEPAY_API_KEY_SANDBOX: 'abc_dev_test', ABACATEPAY_WEBHOOK_SECRET_SANDBOX: 'test', ABACATEPAY_PRO_PRODUCT_ID_SANDBOX: 'prod_test' };
  const original = globalThis.fetch, calls = new Set();
  let active = 0, peak = 0, duplicates = 0;
  globalThis.fetch = async target => {
    const id = new URL(target).searchParams.get('externalId');
    if (calls.has(id)) duplicates++;
    calls.add(id); peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
    return Response.json({ success: true, data: [{ id: 'bill_' + id, externalId: id, devMode: true, status: 'PENDING', url: 'https://app.abacatepay.com/pay/bill_' + id }] });
  };
  try {
    await Promise.all([reconcileScheduled(env, { includeRefunds: false }), reconcileScheduled(env, { includeRefunds: false })]);
    await reconcileScheduled(env, { includeRefunds: false });
    assert.equal(calls.size, BILLING_BATCH_SIZE + 3);
    assert.equal(duplicates, 0);
    assert.ok(peak <= 2 * BILLING_CONCURRENCY);
    assert.equal(db.prepare('SELECT count(*) AS n FROM abacate_subscription WHERE last_reconciled_at IS NULL').get().n, 0);
    db.exec('UPDATE abacate_subscription SET last_reconciled_at=NULL'); calls.clear(); peak = 0;
    await reconcileScheduled(env, { includeRefunds: false });
    assert.ok(peak <= BILLING_CONCURRENCY);
  } finally { globalThis.fetch = original; db.close(); }
});

test('active subscriptions near renewal are checked promptly while recent stable ones wait', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE abacate_subscription (id TEXT PRIMARY KEY,status TEXT,last_reconciled_at TEXT,created_at TEXT,period_end TEXT,dev_mode INTEGER)');
  const now = Date.now(), iso = offset => new Date(now + offset).toISOString();
  const insert = db.prepare('INSERT INTO abacate_subscription VALUES (?,\'active\',?,?,?,0)');
  insert.run('near', iso(-11 * 60000), iso(-86400000), iso(30 * 60000));
  insert.run('stable', iso(-11 * 60000), iso(-86400000), iso(5 * 86400000));
  const APP = { prepare(sql) { return { bind(...args) { return {
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { return { meta: { changes: db.prepare(sql).run(...args).changes } }; },
  }; } }; } };
  db.exec("ALTER TABLE abacate_subscription ADD COLUMN billing_kind TEXT DEFAULT 'hosted'");
  try {
    await reconcileScheduled({ APP }, { includeRefunds: false });
    const rows = db.prepare('SELECT id,last_reconciled_at FROM abacate_subscription').all();
    assert.ok(Date.parse(rows.find(r => r.id === 'near').last_reconciled_at) >= now);
    assert.equal(rows.find(r => r.id === 'stable').last_reconciled_at, iso(-11 * 60000));
  } finally { db.close(); }
});

test('an older overlapping scheduler completion cannot overwrite newer health', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE billing_scheduler_health (id TEXT PRIMARY KEY,scheduled_at TEXT,completed_at TEXT,processed INTEGER,review_required INTEGER)");
  const APP = { prepare(sql) { return { bind(...args) { return { async run() { return db.prepare(sql).run(...args); } }; } }; } };
  try {
    const now = Date.now();
    await recordBillingSchedulerHealth({ APP }, now, { processed: 12, reviewRequired: 1 });
    await recordBillingSchedulerHealth({ APP }, now - 60000, { processed: 3, reviewRequired: 0 });
    const row = db.prepare('SELECT * FROM billing_scheduler_health').get();
    assert.equal(row.processed, 12); assert.equal(row.review_required, 1);
  } finally { db.close(); }
});

test('urgent checks retain capacity when stable subscriptions have a backlog', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE abacate_subscription (id TEXT PRIMARY KEY,status TEXT,last_reconciled_at TEXT,created_at TEXT,period_end TEXT,dev_mode INTEGER)');
  const iso = offset => new Date(Date.now() + offset).toISOString();
  const insert = db.prepare('INSERT INTO abacate_subscription VALUES (?,?,?,?,?,0)');
  for (let i = 0; i < 20; i++) insert.run('stable' + i, 'active', iso(-25 * 3600000), iso(-48 * 3600000), iso(5 * 86400000));
  insert.run('urgent', 'pending', iso(-11 * 60000), iso(-3600000), null);
  const APP = { prepare(sql) { return { bind(...args) { return {
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { return { meta: { changes: db.prepare(sql).run(...args).changes } }; },
  }; } }; } };
  db.exec("ALTER TABLE abacate_subscription ADD COLUMN billing_kind TEXT DEFAULT 'hosted'");
  try {
    const result = await reconcileScheduled({ APP }, { includeRefunds: false });
    assert.equal(result.processed, BILLING_BATCH_SIZE);
    assert.ok(Date.parse(db.prepare("SELECT last_reconciled_at FROM abacate_subscription WHERE id='urgent'").get().last_reconciled_at) > Date.now() - 60000);
  } finally { db.close(); }
});
