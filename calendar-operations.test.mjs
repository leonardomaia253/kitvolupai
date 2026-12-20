import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { calendarOperation } from "./calendar-operations.mjs";

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE organization(id TEXT PRIMARY KEY); INSERT INTO organization VALUES ('org')");
  db.exec("CREATE TABLE usage_ledger(id TEXT PRIMARY KEY,organization_id TEXT,user_id TEXT,feature TEXT,units INTEGER,idempotency_key TEXT,created_at TEXT,dev_mode INTEGER,UNIQUE(organization_id,idempotency_key))");
  db.exec(readFileSync("migrations-app/0020_calendar_operations.sql", "utf8"));
  const APP = { prepare(sql) { return { bind(...args) { return {
    async first() { return db.prepare(sql).get(...args); },
    async run() { return { meta: { changes: Number(db.prepare(sql).run(...args).changes) } }; },
  }; } }; } };
  return { db, env: { APP }, input: { organizationId: "org", provider: "google", operationId: crypto.randomUUID(), userId: "user", connectionAt: "connected", payload: { subject: "Meeting" }, quota: { devMode: 0, periodStart: "2020-01-01T00:00:00.000Z", limit: 5 } } };
}

test("calendar retries reuse the provider id after an unknown outcome", async () => {
  const { db, env, input } = database();
  try {
    let providerId, calls = 0;
    const send = async id => {
      calls++;
      assert.match(id, /^[a-f0-9]{64}$/);
      if (!providerId) { providerId = id; throw new Error("response lost"); }
      assert.equal(id, providerId);
      return { id, url: "https://calendar.example/event" };
    };
    assert.equal((await calendarOperation(env, input, send)).status, 503);
    const recovered = await calendarOperation(env, input, send);
    assert.equal(recovered.id, providerId);
    assert.deepEqual(await calendarOperation(env, input, send), recovered);
    assert.equal(calls, 2);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM usage_ledger").get().n, 1);
    assert.equal((await calendarOperation(env, { ...input, payload: { subject: "Changed" } }, send)).status, 409);
    assert.equal((await calendarOperation(env, { ...input, connectionAt: "reconnected" }, send)).status, 409);
    assert.equal((await calendarOperation(env, { ...input, userId: "other" }, send)).status, 409);
  } finally { db.close(); }
});

test("concurrent calendar requests cannot both send", async () => {
  const { db, env, input } = database();
  try {
    let calls = 0;
    const send = async id => { calls++; await new Promise(resolve => setTimeout(resolve, 50)); return { id }; };
    const results = await Promise.all([calendarOperation(env, input, send), calendarOperation(env, input, send)]);
    assert.equal(calls, 1);
    assert.ok(results.some(result => result.created));
    assert.ok(results.some(result => result.status === 409));
    assert.equal((await calendarOperation(env, { ...input, operationId: "bad" }, send)).status, 400);
  } finally { db.close(); }
});

test("calendar operations enforce quota and retries do not consume it twice", async () => {
  const { db, env, input } = database();
  try {
    input.quota.limit = 1;
    const send = async id => ({ id });
    assert.ok((await calendarOperation(env, input, send)).created);
    assert.ok((await calendarOperation(env, input, send)).created);
    const another = await calendarOperation(env, { ...input, operationId: crypto.randomUUID() }, send);
    assert.equal(another.status, 429);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM usage_ledger").get().n, 1);
  } finally { db.close(); }
});
