import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { reserveSeoQuota } from "./seo-quota.mjs";
import worker from "./worker.mjs";

function serviceDb(sqlite) {
  sqlite.exec("CREATE TABLE IF NOT EXISTS service_monthly_usage(service TEXT,month_utc TEXT,requests INTEGER,PRIMARY KEY(service,month_utc))");
  return {prepare(sql){return {bind(...args){return {async first(){return sqlite.prepare(sql).get(...args);}};}};}};
}

test("failed SEO reservations restore both windows without bypassing limits", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec("CREATE TABLE durable_rate_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, hits INTEGER NOT NULL CHECK(hits>=0))");
    const db = { prepare(sql) { return { bind(...args) { return { async first() { return sqlite.prepare(sql).get(...args); }, async run() { return sqlite.prepare(sql).run(...args); } }; } }; } };
    const first = await reserveSeoQuota(db, "a", 2, 2, 1000);
    assert.ok(first);
    assert.ok(await reserveSeoQuota(db, "a", 2, 2, 1000));
    assert.equal(await reserveSeoQuota(db, "a", 2, 2, 1000), null);
    await first.release();
    await first.release();
    assert.ok(await reserveSeoQuota(db, "a", 2, 2, 1000));
    assert.equal(await reserveSeoQuota(db, "a", 2, 2, 3601000), null);
    assert.equal(sqlite.prepare("SELECT hits FROM durable_rate_limits WHERE key='pagespeed-quota-hour:a'").get().hits, 0);
    assert.ok(await reserveSeoQuota(db, "b", 2, 2, 1000));
  } finally { sqlite.close(); }
});

test("Google rate limits do not exhaust the personal SEO quota", async () => {
  const sqlite = new DatabaseSync(":memory:"), originalFetch = globalThis.fetch, originalCaches = globalThis.caches;
  try {
    sqlite.exec("CREATE TABLE durable_rate_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, hits INTEGER NOT NULL)");
    const LINKS = { prepare(sql) { return { bind(...args) { return { async first() { return sqlite.prepare(sql).get(...args); }, async run() { return sqlite.prepare(sql).run(...args); } }; } }; } };
    const APP=serviceDb(sqlite);
    globalThis.caches = { default: { async match() { return null; }, async put() {} } };
    let calls = 0;
    globalThis.fetch = async () => ++calls <= 4 ? Response.json({ error: "rate limited" }, { status: 429 }) : Response.json({ lighthouseResult: { categories: {}, audits: {} } });
    for (let i = 0; i < 5; i++) {
      const response = await worker.fetch(new Request("https://kit.volupai.com/api/seo/pagespeed?url=https%3A%2F%2Fexample.com", { headers: { "CF-Connecting-IP": "192.0.2.1" } }), { LINKS, APP });
      assert.equal(response.status, i < 4 ? 503 : 200);
    }
    assert.equal(calls, 5);
  } finally { globalThis.fetch = originalFetch; globalThis.caches = originalCaches; sqlite.close(); }
});

test("SEO free quota follows the IP across browser cookies and isolates other IPs",async()=>{
  const sqlite=new DatabaseSync(':memory:'), originalFetch=globalThis.fetch, originalCaches=globalThis.caches;
  try {
    sqlite.exec('CREATE TABLE durable_rate_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, hits INTEGER NOT NULL)');
    const LINKS={prepare(sql){return {bind(...args){return {async first(){return sqlite.prepare(sql).get(...args);},async run(){return sqlite.prepare(sql).run(...args);}};}};}};
    const APP=serviceDb(sqlite);
    globalThis.caches={default:{async match(){return null;},async put(){}}};
    globalThis.fetch=async()=>Response.json({lighthouseResult:{categories:{},audits:{}}});
    const call=(ip,cookie)=>worker.fetch(new Request('https://kit.volupai.com/api/seo/pagespeed?url=https%3A%2F%2Fexample.com',
      {headers:{'CF-Connecting-IP':ip,Cookie:cookie}}),{LINKS,APP});
    for(let i=0;i<3;i++) assert.equal((await call('192.0.2.5','kit_seo_client='+i)).status,200);
    const blocked=await call('192.0.2.5','kit_seo_client=new');
    assert.equal(blocked.status,429); assert.equal((await blocked.json()).code,'rate_limited');
    assert.equal((await call('192.0.2.6','')).status,200);
  } finally {globalThis.fetch=originalFetch;globalThis.caches=originalCaches;sqlite.close();}
});
