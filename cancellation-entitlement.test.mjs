import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { markVoluntaryCancellation } from './billing.mjs';

test('voluntary cancellation preserves only the prepaid period, including on retry', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    for (const file of readdirSync('migrations-app').filter(f => f.endsWith('.sql')).sort()) db.exec(readFileSync('migrations-app/' + file, 'utf8'));
    db.exec("INSERT INTO organization (id,name,slug,createdAt) VALUES ('a','A','a','2026'); INSERT INTO abacate_subscription (id,organization_id,external_id,status,dev_mode,current_period_start,period_end,created_at,updated_at) VALUES ('s','a','ext','active',0,'2026-01-01T00:00:00.000Z','2026-02-01T00:00:00.000Z','2026','2026')");
    const APP = { prepare(sql) { return { bind(...args) { return { async run() { return db.prepare(sql).run(...args); } }; } }; } };
    await markVoluntaryCancellation({ APP }, 's', '2026-01-15T00:00:00.000Z');
    await markVoluntaryCancellation({ APP }, 's', '2026-01-16T00:00:00.000Z');
    const row = db.prepare('SELECT status,cancel_at_period_end,access_until FROM billing_entitlement WHERE id=?').get('s');
    assert.equal(row.status, 'cancelled'); assert.equal(row.cancel_at_period_end, 1);
    assert.equal(row.access_until, '2026-02-01T00:00:00.000Z');
    assert.equal(db.prepare('SELECT canceled_at FROM abacate_subscription WHERE id=?').get('s').canceled_at, '2026-01-15T00:00:00.000Z');
  } finally { db.close(); }
});

test('past due entitlement remains available through grace and paid renewal resets it',()=>{
  const db=new DatabaseSync(':memory:');
  try {
    for(const file of readdirSync('migrations-app').filter(f=>f.endsWith('.sql')).sort()) db.exec(readFileSync('migrations-app/'+file,'utf8'));
    db.exec("INSERT INTO organization(id,name,slug,createdAt) VALUES ('a','A','a','2026'); INSERT INTO abacate_subscription(id,organization_id,external_id,status,dev_mode,current_period_start,period_end,payment_grace_until,payment_failure_at,created_at,updated_at) VALUES ('s','a','ext','past_due',0,'2026-01-01T00:00:00.000Z','2026-02-01T00:00:00.000Z','2026-02-08T00:00:00.000Z','2026-02-01T00:00:00.000Z','2026','2026')");
    const entitlement=at=>Boolean(db.prepare("SELECT id FROM billing_entitlement WHERE id='s' AND current_period_start<=? AND access_until>? ").get(at,at));
    assert.equal(entitlement('2026-02-07T23:59:59.000Z'),true);
    assert.equal(entitlement('2026-02-08T00:00:00.000Z'),false);
    db.exec("UPDATE abacate_subscription SET status='active',current_period_start='2026-02-01T00:00:00.000Z',period_end='2026-03-01T00:00:00.000Z',payment_grace_until=NULL,payment_failure_at=NULL WHERE id='s'");
    assert.equal(entitlement('2026-02-08T00:00:00.000Z'),true);
    assert.equal(entitlement('2026-03-01T00:00:00.000Z'),false);
  } finally {db.close();}
});
