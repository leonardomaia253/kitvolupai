import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { findEntitlement } from './entitlements.mjs';

test('production access survives sandbox mode and sandbox access never grants production benefits', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE billing_entitlement(id TEXT,organization_id TEXT,current_period_start TEXT,access_until TEXT,dev_mode INTEGER,created_at TEXT);
      INSERT INTO billing_entitlement VALUES
      ('paid','both','2026-01-01','2026-03-01',0,'2026-01-01'),
      ('test','both','2026-01-01','2026-03-01',1,'2026-02-01'),
      ('sandbox','test-only','2026-01-01','2026-03-01',1,'2026-01-01'),
      ('future','future','2026-03-01','2026-04-01',0,'2026-01-01');`);
    const env = { APP: { prepare(sql) { return { bind(...args) { return { async first() { return db.prepare(sql).get(...args); } }; } }; } } };
    const now = '2026-02-01T00:00:00.000Z';
    assert.equal((await findEntitlement(env, 'both', 'sandbox', now)).id, 'paid');
    assert.equal((await findEntitlement(env, 'both', 'production', now)).id, 'paid');
    assert.equal((await findEntitlement(env, 'test-only', 'sandbox', now)).id, 'sandbox');
    assert.equal(await findEntitlement(env, 'test-only', 'production', now), undefined);
    assert.equal(await findEntitlement(env, 'future', 'sandbox', now), undefined);
  } finally { db.close(); }
});
