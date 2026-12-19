import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { saveConnection, currentConnection, refreshConnection, providerTarget, integrationReadiness, dealList } from "./integrations.mjs";

test("integration readiness requires valid encryption and provider credentials", () => {
  const env = { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret", INTEGRATION_ENCRYPTION_KEY: "invalid" };
  assert.equal(integrationReadiness(env).find(p => p.id === "google").configured, false);
  env.INTEGRATION_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  const status = integrationReadiness(env);
  assert.equal(status.find(p => p.id === "google").configured, true);
  assert.equal(status.find(p => p.id === "hubspot").configured, false);
  assert.ok(!JSON.stringify(status).includes("secret"));
});

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE organization(id TEXT PRIMARY KEY); INSERT INTO organization VALUES ('org')");
  for (const file of ["0002_external_integrations.sql", "0019_integration_refresh_lease.sql"]) {
    db.exec(readFileSync("migrations-app/" + file, "utf8"));
  }
  const APP = { prepare(sql) { return { bind(...args) { return {
    async first() { return db.prepare(sql).get(...args); },
    async run() { return { meta: { changes: Number(db.prepare(sql).run(...args).changes) } }; },
  }; } }; } };
  return { db, env: { APP, INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"), GOOGLE_CLIENT_ID: "test", GOOGLE_CLIENT_SECRET: "test" } };
}

test("CRM pagination preserves provider cursors and deal names", async () => {
  const { db, env } = database(), original = globalThis.fetch;
  try {
    await saveConnection(env, 'org', 'hubspot', { access_token: 'test' }, {}, 'owner');
    await saveConnection(env, 'org', 'pipedrive', { access_token: 'test', api_domain: 'https://company.pipedrive.com' }, {}, 'owner');
    globalThis.fetch = async target => {
      const url = new URL(target);
      if (url.hostname === 'api.hubapi.com') {
        assert.equal(url.searchParams.get('after'), '123');
        return Response.json({ results: [{ id: '1', properties: { dealname: 'Hub deal' } }], paging: { next: { after: '456' } } });
      }
      assert.equal(url.searchParams.get('cursor'), 'a+b/=');
      return Response.json({ data: [{ id: 2, title: 'Pipe deal', person_name: 'Contact' }], additional_data: { pagination: { next_cursor: 'next' } } });
    };
    assert.deepEqual((await dealList(env, 'org', 'hubspot', '123')).nextCursor, '456');
    const pipe = await dealList(env, 'org', 'pipedrive', 'a+b/=');
    assert.equal(pipe.nextCursor, 'next'); assert.equal(pipe.deals[0].name, 'Pipe deal');
  } finally { globalThis.fetch = original; db.close(); }
});

test("concurrent token refresh rotates once and preserves owner and refresh token", async () => {
  const { db, env } = database(), original = globalThis.fetch;
  try {
    await saveConnection(env, "org", "google", { access_token: "old", refresh_token: "refresh" }, { account: "user" }, "owner");
    const connection = await currentConnection(env, "org", "google");
    connection.tokens.expiresAt = 0;
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      await new Promise(resolve => setTimeout(resolve, 50));
      return Response.json({ access_token: "new", expires_in: 3600 });
    };
    const [a, b] = await Promise.all([
      refreshConnection(env, "org", "google", connection),
      refreshConnection(env, "org", "google", connection),
    ]);
    assert.equal(calls, 1);
    for (const result of [a, b]) {
      assert.equal(result.tokens.accessToken, "new");
      assert.equal(result.tokens.refreshToken, "refresh");
      assert.equal(result.row.connected_by, "owner");
    }
  } finally { globalThis.fetch = original; db.close(); }
});

test("a reconnect during refresh cannot be overwritten", async () => {
  const { db, env } = database(), original = globalThis.fetch;
  try {
    await saveConnection(env, "org", "google", { access_token: "old", refresh_token: "refresh" }, {}, "owner");
    const connection = await currentConnection(env, "org", "google");
    connection.tokens.expiresAt = 0;
    globalThis.fetch = async () => {
      await saveConnection(env, "org", "google", { access_token: "reconnected", refresh_token: "new-refresh" }, {}, "new-owner");
      return Response.json({ access_token: "stale", refresh_token: "stale-refresh" });
    };
    const result = await refreshConnection(env, "org", "google", connection);
    assert.equal(result.tokens.accessToken, "reconnected");
    assert.equal(result.row.connected_by, "new-owner");
  } finally { globalThis.fetch = original; db.close(); }
});

test("Pipedrive credentials are only sent to HTTPS Pipedrive domains", () => {
  const url = "https://api.pipedrive.com/v1/deals?limit=10";
  assert.equal(providerTarget("pipedrive", url, "https://company.pipedrive.com"), "https://company.pipedrive.com/v1/deals?limit=10");
  for (const domain of ["http://company.pipedrive.com", "https://pipedrive.com.evil.test", "https://evil.test", "https://user@company.pipedrive.com"]) {
    assert.throws(() => providerTarget("pipedrive", url, domain));
  }
});
