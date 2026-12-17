import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { stripeStatus, stripeWebhook } from "./stripe-billing.mjs";
import { recordPaidPeriod, recordFailedPayment, recordProviderCancellation, abacateRefundCheckout, subscriptionStatusForProvider, reconcileAbacateRow } from "./billing.mjs";

test("partial cancellation events preserve the retry grace policy", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync("migrations-app").filter(f => f.endsWith(".sql")).sort()) db.exec(readFileSync("migrations-app/" + file, "utf8"));
    db.exec("INSERT INTO organization (id,name,slug,createdAt) VALUES ('a','A','a','2026'); INSERT INTO abacate_subscription (id,organization_id,external_id,status,dev_mode,period_end,created_at,updated_at) VALUES ('s','a','ext','cancelled',1,'2026-02-01T00:00:00.000Z','2026','2026')");
    const APP = { prepare(sql) { return { bind(...args) { return { async run() { return db.prepare(sql).run(...args); } }; } }; } };
    await recordProviderCancellation({ APP }, "s", "max_payment_retries_exceeded", "2026-02-03T00:00:00Z");
    await recordProviderCancellation({ APP }, "s", undefined, "2026-02-03T00:00:00Z");
    const row = db.prepare("SELECT payment_retry_cancelled,payment_grace_until FROM abacate_subscription WHERE id='s'").get();
    assert.equal(row.payment_retry_cancelled, 1);
    assert.equal(row.payment_grace_until, "2026-02-08T00:00:00.000Z");
  } finally { db.close(); }
});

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
test("Abacate grace survives retry exhaustion but expires and excludes manual cancellation", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync("migrations-app").filter(f => f.endsWith(".sql")).sort()) db.exec(readFileSync("migrations-app/" + file, "utf8"));
    db.exec("INSERT INTO organization (id,name,slug,createdAt) VALUES ('a','A','a','2026'); INSERT INTO abacate_subscription (id,organization_id,external_id,status,dev_mode,current_period_start,period_end,payment_grace_until,created_at,updated_at) VALUES ('s','a','ext','past_due',0,'2026-01-01T00:00:00.000Z','2026-02-01T00:00:00.000Z','2026-02-06T00:00:00.000Z','2026','2026')");
    const entitled = at => Boolean(db.prepare("SELECT id FROM billing_entitlement WHERE organization_id='a' AND current_period_start<=? AND access_until>?").get(at, at));
    assert.equal(entitled("2026-02-04T00:00:00.000Z"), true);
    assert.equal(entitled("2026-02-06T00:00:00.000Z"), false);
    db.exec("UPDATE abacate_subscription SET status='cancelled',payment_retry_cancelled=1");
    assert.equal(entitled("2026-02-04T00:00:00.000Z"), true);
    db.exec("UPDATE abacate_subscription SET payment_retry_cancelled=0");
    assert.equal(entitled("2026-02-04T00:00:00.000Z"), false);
  } finally { db.close(); }
});
test("paid Abacate events advance periods once and never revive cancelled subscriptions", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE abacate_subscription(id TEXT PRIMARY KEY,status TEXT,cycle TEXT,current_period_start TEXT,period_end TEXT,updated_at TEXT,payment_failure_at TEXT,payment_grace_until TEXT,payment_retry_cancelled INTEGER DEFAULT 0); CREATE TABLE abacate_billing_event(event_id TEXT PRIMARY KEY,event_type TEXT,received_at TEXT); INSERT INTO abacate_subscription VALUES ('s','active',NULL,NULL,NULL,NULL,NULL,NULL,0)");
    const APP = { prepare(sql) { return { bind(...args) { return { sql, args }; } }; }, async batch(statements) { db.exec("BEGIN"); try { for (const s of statements) db.prepare(s.sql).run(...s.args); db.exec("COMMIT"); } catch (error) { db.exec("ROLLBACK"); throw error; } } };
    const event = { id: "evt", event: "subscription.renewed", createdAt: "2026-01-31T10:00:00.000Z" };
    await recordPaidPeriod({ APP }, { id: "s" }, event, { frequency: "MONTHLY" }, {});
    assert.equal(db.prepare("SELECT period_end FROM abacate_subscription").get().period_end, "2026-02-28T10:00:00.000Z");
    await recordPaidPeriod({ APP }, { id: "s" }, event, { frequency: "MONTHLY" }, {});
    assert.equal(db.prepare("SELECT count(*) AS n FROM abacate_billing_event").get().n, 1);
    await recordFailedPayment({ APP }, { id: "s" }, { id: "fail", event: "subscription.payment_failed" }, { updatedAt: "2026-02-01T10:00:00.000Z" });
    assert.equal(db.prepare("SELECT status FROM abacate_subscription").get().status, "past_due");
    await recordPaidPeriod({ APP }, { id: "s" }, { id: "old", event: "subscription.renewed" }, { frequency: "MONTHLY" }, { updatedAt: "2026-01-31T11:00:00.000Z" });
    assert.equal(db.prepare("SELECT status FROM abacate_subscription").get().status, "past_due");
    await recordPaidPeriod({ APP }, { id: "s" }, { id: "recovered", event: "subscription.renewed" }, { frequency: "MONTHLY" }, { updatedAt: "2026-02-02T10:00:00.000Z" });
    assert.equal(db.prepare("SELECT status FROM abacate_subscription").get().status, "active");
    await recordFailedPayment({ APP }, { id: "s" }, { id: "late-fail", event: "subscription.payment_failed" }, { updatedAt: "2026-02-01T10:00:00.000Z" });
    assert.equal(db.prepare("SELECT status FROM abacate_subscription").get().status, "active");
    db.exec("UPDATE abacate_subscription SET status='cancelled'");
    await recordPaidPeriod({ APP }, { id: "s" }, { id: "after-cancel", event: "subscription.renewed" }, { frequency: "MONTHLY" }, { updatedAt: "2026-03-02T10:00:00.000Z" });
    assert.equal(db.prepare("SELECT status FROM abacate_subscription").get().status, "cancelled");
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
test("Abacate subscription refund requires manual action and recognizes provider confirmation", async () => {
  const original = globalThis.fetch;
  let status = "PAID", calls = 0;
  globalThis.fetch = async (url, init) => {
    calls++;
    assert.match(String(url), /\/subscriptions\/checkouts\/get/);
    assert.equal(init.method, "GET");
    return Response.json({ data: { id: "bill_1", externalId: "mine", devMode: true, status } });
  };
  try {
    const env = { ABACATEPAY_API_KEY_SANDBOX: "abc_dev_test" };
    assert.equal(await abacateRefundCheckout(env, "sandbox", "bill_1", "mine", "test reason", true), "manual_required");
    status = "REFUNDED";
    assert.equal(await abacateRefundCheckout(env, "sandbox", "bill_1", "mine", "test reason"), "succeeded");
    assert.equal(calls, 2);
  } finally { globalThis.fetch = original; }
});
test("a missed paid checkout webhook is reconciled against the matching subscription", async () => {
  const db = new DatabaseSync(":memory:"), original = globalThis.fetch;
  try {
    for (const file of readdirSync("migrations-app").filter(f => f.endsWith(".sql")).sort()) db.exec(readFileSync("migrations-app/" + file, "utf8"));
    db.exec("INSERT INTO organization (id,name,slug,createdAt) VALUES ('a','A','a','2026'); INSERT INTO abacate_subscription (id,organization_id,external_id,checkout_id,status,dev_mode,checkout_state,created_at,updated_at) VALUES ('s','a','external','bill_1','pending',1,'ready','2026','2026')");
    const APP = {
      prepare(sql) { return { bind(...args) { return { sql, args, async first() { return db.prepare(sql).get(...args); }, async run() { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; } }; } }; },
      async batch(statements) { db.exec("BEGIN"); try { for (const s of statements) db.prepare(s.sql).run(...s.args); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; } },
    };
    const sub = { id: "subs_1", checkoutId: "bill_1", devMode: true, status: "ACTIVE", frequency: "MONTHLY", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
    globalThis.fetch = async input => {
      const path = new URL(input).pathname;
      if (path.endsWith("/subscriptions/checkouts/list")) return Response.json({ data: [{ id: "bill_1", externalId: "external", devMode: true, status: "PAID", frequency: "SUBSCRIPTION", url: "https://app.abacatepay.com/pay/bill_1" }] });
      if (path.endsWith("/subscriptions/get")) return Response.json({ data: sub });
      throw Error("unexpected endpoint");
    };
    const row = db.prepare("SELECT * FROM abacate_subscription WHERE id='s'").get();
    await reconcileAbacateRow({ APP, ABACATEPAY_API_KEY_SANDBOX: "abc_dev_test", ABACATEPAY_WEBHOOK_SECRET_SANDBOX: "secret", ABACATEPAY_PRO_PRODUCT_ID_SANDBOX: "prod_test" }, row);
    const updated = db.prepare("SELECT * FROM abacate_subscription WHERE id='s'").get();
    assert.equal(updated.status, "active");
    assert.equal(updated.provider_subscription_id, "subs_1");
    assert.equal(updated.period_end, "2026-02-01T00:00:00.000Z");
  } finally { globalThis.fetch = original; db.close(); }
});

test("reconciliation restores missed paid periods and preserves portal cancellation until period end", async () => {
  const db = new DatabaseSync(":memory:"), original = globalThis.fetch;
  try {
    for (const file of readdirSync("migrations-app").filter(f => f.endsWith(".sql")).sort()) db.exec(readFileSync("migrations-app/" + file, "utf8"));
    db.exec("INSERT INTO organization (id,name,slug,createdAt) VALUES ('a','A','a','2026'); INSERT INTO abacate_subscription (id,organization_id,external_id,checkout_id,provider_subscription_id,status,dev_mode,current_period_start,period_end,created_at,updated_at) VALUES ('s','a','external','bill_1','subs_1','active',1,'2026-01-01T00:00:00.000Z','2026-02-01T00:00:00.000Z','2026','2026')");
    const APP = { prepare(sql) { return { bind(...args) { return { async first() { return db.prepare(sql).get(...args); }, async run() { return { meta: { changes: Number(db.prepare(sql).run(...args).changes) } }; } }; } }; } };
    const env = { APP, ABACATEPAY_API_KEY_SANDBOX: "abc_dev_test", ABACATEPAY_WEBHOOK_SECRET_SANDBOX: "secret", ABACATEPAY_PRO_PRODUCT_ID_SANDBOX: "prod_test" };
    let remote = { id: "subs_1", checkoutId: "bill_1", devMode: true, status: "ACTIVE", currentPeriodStart: "2026-02-01T00:00:00Z", currentPeriodEnd: "2026-03-01T00:00:00Z", updatedAt: "2026-02-01T00:00:00Z" };
    globalThis.fetch = async () => Response.json({ data: remote });
    const row = () => db.prepare("SELECT * FROM abacate_subscription WHERE id='s'").get();
    await reconcileAbacateRow(env, row());
    assert.equal(row().period_end, "2026-03-01T00:00:00.000Z");
    remote = { ...remote, status: "PAST_DUE", updatedAt: "2026-03-01T00:00:00Z" };
    await reconcileAbacateRow(env, row());
    assert.equal(row().status, "past_due");
    assert.equal(row().payment_grace_until, "2026-03-08T00:00:00.000Z");
    remote = { ...remote, status: "ACTIVE", updatedAt: "2026-03-02T00:00:00Z" };
    await reconcileAbacateRow(env, row());
    assert.equal(row().status, "past_due");
    assert.equal(row().payment_grace_until, "2026-03-08T00:00:00.000Z");
    remote = { ...remote, currentPeriodStart: "2026-03-01T00:00:00Z", currentPeriodEnd: "2026-04-01T00:00:00Z", updatedAt: "2026-03-03T00:00:00Z" };
    await reconcileAbacateRow(env, row());
    assert.equal(row().status, "active");
    assert.equal(row().payment_grace_until, null);
    remote = { ...remote, status: "CANCELLED", cancelPolicy: "NEXT_CYCLE", cancelledDueTo: "Cancelada pelo cliente no portal: motivo", updatedAt: "2026-03-04T00:00:00Z" };
    await reconcileAbacateRow(env, row());
    assert.equal(row().cancel_at_period_end, 1);
    assert.equal(db.prepare("SELECT access_until FROM billing_entitlement WHERE id='s'").get().access_until, "2026-04-01T00:00:00.000Z");
    await reconcileAbacateRow(env, row());
    assert.equal(row().cancel_at_period_end, 1);
  } finally { globalThis.fetch = original; db.close(); }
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


test("public Worker disables Stripe routes even when credentials are supplied", async () => {
  const { default: worker } = await import("./worker.mjs");
  const env = { STRIPE_SECRET_KEY_SANDBOX: "sk_test_example", STRIPE_WEBHOOK_SECRET_SANDBOX: "whsec_example", STRIPE_PRICE_ID_SANDBOX: "price_example" };
  for (const path of ["/api/webhooks/stripe", "/api/billing/stripe/checkout", "/api/billing/stripe/cancel", "/api/billing/stripe/reconcile"]) {
    const response = await worker.fetch(new Request("https://kit.volupai.com" + path, { method: "POST" }), env);
    assert.equal(response.status, 404, path);
  }
});
