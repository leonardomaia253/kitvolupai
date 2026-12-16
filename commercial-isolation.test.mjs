import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { stripeStatus, stripeWebhook } from "./stripe-billing.mjs";
import { recordPaidPeriod, abacateRefundCheckout, subscriptionStatusForProvider } from "./billing.mjs";

test("migrations enforce one open provider per tenant and isolate entitlements", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync("migrations-app").filter(f => f.endsWith(".sql")).sort()) db.exec(readFileSync("migrations-app/" + file, "utf8"));
    db.exec("INSERT INTO organization (id,name,slug,createdAt) VALUES ('a','A','a','2026'),('b','B','b','2026')");
    db.exec("INSERT INTO stripe_subscription (id,organization_id,status,dev_mode,created_at,updated_at) VALUES ('s','a','active',0,'2026','2026')");
    const insert = db.prepare("INSERT INTO abacate_subscription (id,organization_id,external_id,status,dev_mode,created_at,updated_at) VALUES (?,?,?,'active',0,'2026','2026')");
    assert.throws(() => insert.run("x", "a", "x"), /subscription_already_open/);
    insert.run("y", "b", "y");
    assert.deepEqual(db.prepare("SELECT provider FROM billing_subscription WHERE organization_id=? AND status='active'").all("a").map(r => r.provider), ["stripe"]);
    assert.deepEqual(db.prepare("SELECT provider FROM billing_subscription WHERE organization_id=? AND status='active'").all("b").map(r => r.provider), ["abacatepay"]);
    db.exec("UPDATE stripe_subscription SET status='cancelled' WHERE id='s'");
    insert.run("z", "a", "z");
    assert.throws(() => db.exec("UPDATE stripe_subscription SET status='active' WHERE id='s'"), /subscription_already_open/);
  } finally { db.close(); }
});
test("Stripe entitlement requires a paid invoice", () => {
  assert.equal(stripeStatus({ status: "active", latest_invoice: { paid: true } }), "active");
  assert.equal(stripeStatus({ status: "active", latest_invoice: { paid: false } }), "pending");
  assert.equal(stripeStatus({ status: "past_due" }), "past_due");
  assert.equal(stripeStatus({ status: "canceled" }), "cancelled");
});
test("paid Abacate events advance periods once and never revive cancelled subscriptions", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE abacate_subscription(id TEXT PRIMARY KEY,status TEXT,cycle TEXT,current_period_start TEXT,period_end TEXT,updated_at TEXT); CREATE TABLE abacate_billing_event(event_id TEXT PRIMARY KEY,event_type TEXT,received_at TEXT); INSERT INTO abacate_subscription VALUES ('s','active',NULL,NULL,NULL,NULL)");
    const APP = { prepare(sql) { return { bind(...args) { return { sql, args }; } }; }, async batch(statements) { db.exec("BEGIN"); try { for (const s of statements) db.prepare(s.sql).run(...s.args); db.exec("COMMIT"); } catch (error) { db.exec("ROLLBACK"); throw error; } } };
    const event = { id: "evt", event: "subscription.renewed", createdAt: "2026-01-31T10:00:00.000Z" };
    await recordPaidPeriod({ APP }, { id: "s" }, event, { frequency: "MONTHLY" }, {});
    assert.equal(db.prepare("SELECT period_end FROM abacate_subscription").get().period_end, "2026-02-28T10:00:00.000Z");
    await recordPaidPeriod({ APP }, { id: "s" }, event, { frequency: "MONTHLY" }, {});
    assert.equal(db.prepare("SELECT count(*) AS n FROM abacate_billing_event").get().n, 1);
    assert.equal(subscriptionStatusForProvider("ACTIVE", "cancelled"), "cancelled");
  } finally { db.close(); }
});
test("Abacate refunds reject a checkout from another organization", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ data: { id: "bill_1", externalId: "other", devMode: true, status: "PAID" } });
  try {
    await assert.rejects(abacateRefundCheckout({ ABACATEPAY_API_KEY_SANDBOX: "abc_dev_test" }, "sandbox", "bill_1", "mine", "test reason", true), /owner_mismatch/);
  } finally { globalThis.fetch = original; }
});
test("Stripe webhook rejects invalid signatures and records a signed event once", async () => {
  const events = new Set();
  const APP = { prepare(sql) { let args; return { bind(...values) { args = values; return this; }, async first() { return events.has(args[0]) ? { id: args[0] } : null; }, async run() { if (sql.includes("INSERT")) events.add(args[0]); } }; } };
  const env = { APP, STRIPE_SECRET_KEY_SANDBOX: "sk_test_example", STRIPE_WEBHOOK_SECRET_SANDBOX: "whsec_example", STRIPE_PRICE_ID_SANDBOX: "price_example" };
  const url = new URL("https://kit.volupai.com/api/webhooks/stripe?mode=sandbox");
  const raw = JSON.stringify({ id: "evt_1", type: "unrelated.event", livemode: false, data: { object: {} } });
  const t = Math.floor(Date.now() / 1000), sig = createHmac("sha256", "whsec_example").update(t + "." + raw).digest("hex");
  const req = signature => new Request(url, { method: "POST", body: raw, headers: { "stripe-signature": signature } });
  assert.equal((await stripeWebhook(req("invalid"), env, url)).status, 400);
  assert.equal((await stripeWebhook(req(`t=${t},v1=${sig}`), env, url)).status, 200);
  assert.equal((await stripeWebhook(req(`t=${t},v1=${sig}`), env, url)).status, 200);
  assert.equal(events.size, 1);
});
