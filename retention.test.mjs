import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { retentionSummary } from './retention.mjs';

test('retention counts production workspaces and only closed following months', async () => {
  const db=new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE organization(id TEXT PRIMARY KEY);
      CREATE TABLE usage_ledger(organization_id TEXT,created_at TEXT,dev_mode INTEGER);
      INSERT INTO organization VALUES ('a'),('b'),('c');
      INSERT INTO usage_ledger VALUES ('a','2026-01-01',0),('b','2026-01-02',0);`);
    db.exec(readFileSync('migrations-app/0038_workspace_activity.sql','utf8'));
    db.exec("INSERT INTO usage_ledger VALUES ('a','2026-02-01',0),('c','2026-02-03',1),('b','2026-03-01',0)");
    const adapter={prepare(sql){return {bind(...args){return {
      async all(){return {results:db.prepare(sql).all(...args)};}
    };}};}};
    assert.deepEqual(await retentionSummary(adapter,new Date('2026-04-01T00:00:00Z')),[
      {month:'2026-01',organizations:2,retained:1}
    ]);
    assert.deepEqual(await retentionSummary(adapter,new Date('2026-02-15T00:00:00Z')),[
      {month:'2026-01',organizations:2,retained:null}
    ]);
  } finally { db.close(); }
});
