import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { validWorkspaceTimestamp, validPricingPolicy, validLeadPolicy, upsertWorkspaceChange, upsertWorkspaceDeletion } from './workspace-records.mjs';

test('lead policy requires integer weights totaling one hundred', () => {
  assert.equal(validLeadPolicy('default',{id:'default',fit:40,urgency:20,decision:20,budget:20}),true);
  for (const record of [{id:'default',fit:25,urgency:25,decision:25,budget:20},
    {id:'default',fit:-1,urgency:31,decision:30,budget:40},{id:'default',fit:'25',urgency:25,decision:25,budget:25}])
    assert.equal(validLeadPolicy('default',record),false);
});

test('pricing policy accepts only the workspace default and valid percentages', () => {
  assert.equal(validPricingPolicy('default',{id:'default',limit:0,floor:null}),true);
  assert.equal(validPricingPolicy('default',{id:'default',limit:100,floor:99.9}),true);
  for (const record of [{id:'other',limit:10,floor:null},{id:'default',limit:-1,floor:null},
    {id:'default',limit:101,floor:null},{id:'default',limit:'10',floor:null},{id:'default',limit:10,floor:100}])
    assert.equal(validPricingPolicy('default',record),false);
});

test('workspace timestamps must be canonical UTC and cannot poison future edits', () => {
  const now=Date.parse('2026-12-17T12:00:00.000Z');
  assert.equal(validWorkspaceTimestamp('2026-12-17T12:05:00.000Z',now),true);
  for(const value of ['2026-12-17T12:05:00.001Z','2026-12-17','2026-02-30T00:00:00.000Z','2026-12-17T12:00:00+00:00',null])
    assert.equal(validWorkspaceTimestamp(value,now),false);
});

test('equal-time deletes and edits converge regardless of delivery order', () => {
  const db=new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE commercial_record (organization_id TEXT, collection TEXT, record_id TEXT, user_id TEXT, payload TEXT, updated_at TEXT, deleted INTEGER, PRIMARY KEY(organization_id,collection,record_id))');
    const time='2026-12-17T12:00:00.000Z';
    const write=(sql,record,updatedAt=time)=>db.prepare(sql).run('org','leads','user',JSON.stringify([{id:'one',record,updatedAt}]));
    const row=()=>db.prepare('SELECT * FROM commercial_record').get();
    for(const order of [[upsertWorkspaceChange,upsertWorkspaceDeletion],[upsertWorkspaceDeletion,upsertWorkspaceChange]]) {
      db.exec('DELETE FROM commercial_record');
      for(const sql of order) write(sql,{name:'Ana'});
      assert.equal(row().deleted,1);
      write(upsertWorkspaceChange,{name:'Novo'},'2026-12-17T12:00:00.001Z');
      assert.equal(row().deleted,0);
    }
    for(const names of [['Ana','Bia'],['Bia','Ana']]) {
      db.exec('DELETE FROM commercial_record');
      for(const name of names) write(upsertWorkspaceChange,{name});
      assert.equal(JSON.parse(row().payload).name,'Bia');
    }
  } finally {db.close();}
});
