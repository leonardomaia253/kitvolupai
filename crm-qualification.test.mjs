import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { exportQualification } from './crm-qualification.mjs';

function setup() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec("CREATE TABLE organization(id TEXT PRIMARY KEY); INSERT INTO organization VALUES ('org'); CREATE TABLE usage_ledger(id TEXT PRIMARY KEY, organization_id TEXT, user_id TEXT, feature TEXT, units INTEGER, idempotency_key TEXT, created_at TEXT, dev_mode INTEGER, UNIQUE(organization_id,idempotency_key))");
  sqlite.exec(readFileSync('migrations-app/0021_crm_qualification_export.sql', 'utf8'));
  const db = { prepare(sql) { return { bind(...args) { return {
    async first() { return sqlite.prepare(sql).get(...args); },
    async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }; }
  }; } }; } };
  return { sqlite, db, organizationId: 'org', provider: 'hubspot', connectionAt: 'connected', userId: 'user', quota: { devMode: 0, periodStart: '2000-01-01T00:00:00.000Z', limit: 20 },
    input: { dealId: '123', score: 75, need: '<script>', nextStep: 'Agendar reunião' } };
}
test('qualification sends once and replays the confirmed note', async () => {
  const fixture = setup(); let calls = 0;
  try {
    const send = async (url, init) => {
      calls++; assert.match(url, /hubapi/);
      const payload = JSON.parse(init.body);
      assert.equal(payload.associations[0].to.id, '123');
      assert.match(payload.properties.hs_note_body, /&lt;script&gt;/);
      return Response.json({ id: '456' });
    };
    const first = await exportQualification({ ...fixture, send });
    const second = await exportQualification({ ...fixture, send });
    assert.equal(first.noteId, '456'); assert.equal(second.replay, true); assert.equal(calls, 1);
  } finally { fixture.sqlite.close(); }
});

test('CRM quota is enforced before sending and retries do not consume a second unit', async () => {
  const fixture = setup(); let calls = 0;
  try {
    fixture.quota.limit = 1;
    const send = async () => { calls++; return new Response('', { status: 403 }); };
    assert.equal((await exportQualification({ ...fixture, send })).status, 502);
    assert.equal((await exportQualification({ ...fixture, send })).status, 502);
    assert.equal((await exportQualification({ ...fixture, input: { ...fixture.input, dealId: '124' }, send })).status, 429);
    assert.equal(calls, 2);
    assert.equal(fixture.sqlite.prepare('SELECT COUNT(*) AS n FROM usage_ledger').get().n, 1);
  } finally { fixture.sqlite.close(); }
});
test('unknown outcomes and concurrent requests never create duplicate notes', async () => {
  const fixture = setup(); let calls = 0;
  try {
    const send = async () => { calls++; throw Error('connection lost'); };
    const results = await Promise.all([exportQualification({ ...fixture, send }), exportQualification({ ...fixture, send })]);
    assert.equal(calls, 1); assert.ok(results.some(x => x.status === 409));
    assert.equal((await exportQualification({ ...fixture, send })).status, 409);
    assert.equal(calls, 1);
  } finally { fixture.sqlite.close(); }
});
test('definite rejection can be retried and Pipedrive receives a linked note', async () => {
  const fixture = setup(); fixture.provider = 'pipedrive'; let calls = 0;
  try {
    const send = async (url, init) => {
      assert.match(url, /api\/v1\/notes/);
      assert.equal(JSON.parse(init.body).deal_id, 123);
      return ++calls === 1 ? new Response('', { status: 403 }) : Response.json({ success: true, data: { id: 42 } });
    };
    assert.equal((await exportQualification({ ...fixture, send })).status, 502);
    assert.equal((await exportQualification({ ...fixture, send })).noteId, '42');
    assert.equal((await exportQualification({ ...fixture, input: { ...fixture.input, dealId: '../bad' }, send })).status, 400);
  } finally { fixture.sqlite.close(); }
});
