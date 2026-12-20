import test from "node:test";
import assert from "node:assert/strict";
import { abacateWebhook, abacateRefundCheckout, addCycle, billingConfigured, findPaidSubscription, reconcileAbacateRow, subscriptionStatusForProvider } from "./billing.mjs";

test("subscription recovery uses externalId and verifies checkout and environment", async () => {
  const originalFetch = globalThis.fetch;
  let requested;
  let remote = { id: "subs_test", checkoutId: "bill_test", devMode: true, status: "ACTIVE" };
  globalThis.fetch = async input => {
    requested = new URL(input);
    return Response.json({ success: true, data: remote });
  };
  try {
    const env = { ABACATEPAY_API_KEY_SANDBOX: "abc_dev_test" };
    assert.equal((await findPaidSubscription(env, "bill_test", "kit_test", "sandbox"))?.id, "subs_test");
    assert.equal(requested.pathname, "/v2/subscriptions/get");
    assert.equal(requested.searchParams.get("externalId"), "kit_test");
    remote = { ...remote, checkoutId: "bill_other" };
    assert.equal(await findPaidSubscription(env, "bill_test", "kit_test", "sandbox"), null);
    remote = { ...remote, checkoutId: "bill_test", devMode: false };
    assert.equal(await findPaidSubscription(env, "bill_test", "kit_test", "sandbox"), null);
  } finally { globalThis.fetch = originalFetch; }
});

test("sandbox billing requires the explicitly named sandbox credentials", () => {
  assert.equal(billingConfigured({ ABACATEPAY_API_KEY_SANDBOX: "abc_dev_test", ABACATEPAY_WEBHOOK_SECRET_SANDBOX: "secret", ABACATEPAY_PRO_PRODUCT_ID_SANDBOX: "prod_sandbox" }, "sandbox"), true);
  assert.equal(billingConfigured({ ABACATEPAY_API_KEY: "abc_dev_test", ABACATEPAY_WEBHOOK_SECRET: "secret", ABACATEPAY_PRO_PRODUCT_ID: "prod_sandbox" }, "sandbox"), false);
});

test("financial reconciliation rejects missing environment and mismatched checkout", async () => {
  const originalFetch = globalThis.fetch;
  const env = { ABACATEPAY_API_KEY: "abc_prod_test", ABACATEPAY_WEBHOOK_SECRET: "secret", ABACATEPAY_PRO_PRODUCT_ID: "prod_test" };
  let remote = { id: "sub_test", checkoutId: "bill_test", status: "ACTIVE" };
  globalThis.fetch = async () => Response.json({ success: true, data: remote });
  try {
    const row = { id: "local", provider_subscription_id: "sub_test", checkout_id: "bill_test", dev_mode: 0 };
    await assert.rejects(reconcileAbacateRow(env, row), /provider_subscription_mismatch/);
    remote = { ...remote, devMode: false, checkoutId: "bill_other" };
    await assert.rejects(reconcileAbacateRow(env, row), /provider_checkout_mismatch/);
    remote = { id: "bill_test", externalId: "kit_test", status: "REFUNDED" };
    await assert.rejects(abacateRefundCheckout(env, "production", "bill_test", "kit_test"), /checkout_owner_mismatch/);
  } finally { globalThis.fetch = originalFetch; }
});

test("a signed sandbox webhook reaches the D1 update path", async () => {
  const event = {
    apiVersion: 2,
    id: "evt_unit_signed",
    event: "subscription.completed",
    devMode: true,
    data: {
      checkout: { id: "bill_test", externalId: "kit_test" },
      subscription: { id: "sub_test", frequency: "MONTHLY" },
      customer: { id: "customer_test" },
      payment: { updatedAt: "2026-12-12T10:00:00.000Z", method: "CARD" },
    },
    createdAt: "2026-12-12T10:00:00.000Z",
  };
  const raw = JSON.stringify(event);
  const signingKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode("t9dXRhHHo3yDEj5pVDYz0frf7q6bMKyMRmxxCPIPp3RCplBfXRxqlC6ZpiWmOqj4L63qEaeUOtrCI8P0VMUgo6iIga2ri9ogaHFs0WIIywSMg0q7RmBfybe1E5XJcfC4IW3alNqym0tXoAKkzvfEjZxV6bE0oG2zJrNNYmUCKZyV0KZ3JS8Votf9EAWWYdiDkMkpbMdPggfh1EqHlVkMiTady6jOR3hyzGEHrIz2Ret0xHKMbiqkr9HS1JhNHDX9"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = Buffer.from(await crypto.subtle.sign("HMAC", signingKey, new TextEncoder().encode(raw))).toString("base64");
  let providerQueried = false, eventRecorded = false, existingProviderId = null;
  const env = {
    ABACATEPAY_MODE: "sandbox",
    ABACATEPAY_API_KEY_SANDBOX: "abc_dev_test",
    ABACATEPAY_WEBHOOK_SECRET_SANDBOX: "local-secret",
    APP: {
      prepare(sql) {
        const statement = {
          values: [],
          bind(...values) { this.values = values; return this; },
          first: async () => sql.includes("platform_setting") ? { value: "sandbox" } : sql.startsWith("SELECT") ? { id: "subscription_test", status: "pending", provider_subscription_id: existingProviderId, provider_updated_at: null, cycle: null, period_end: null } : null,
          run: async () => { if (sql.startsWith("INSERT OR IGNORE INTO abacate_billing_event")) eventRecorded = true; return { success: true, meta: { changes: 1 }, values: statement.values }; },
        };
        return statement;
      },
    },
  };
  const request = new Request("https://example.test/api/webhooks/abacatepay", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Webhook-Secret": "local-secret", "X-Webhook-Signature": signature },
    body: raw,
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    providerQueried = String(input).includes("/subscriptions/get?id=sub_test");
    return Response.json({ success: true, data: { id: "sub_test", checkoutId: "bill_test", devMode: true, status: "ACTIVE", method: "CARD", updatedAt: "2026-12-12T10:00:00.000Z" }, error: null });
  };
  let response;
  try {
    response = await abacateWebhook(request, env, new URL(request.url));
    assert.equal(response.status, 200);
    assert.equal(providerQueried, true);
    assert.equal(eventRecorded, true);
    existingProviderId = "sub_other"; providerQueried = false;
    const conflicting = new Request(request.url, { method: "POST", headers: request.headers, body: raw });
    assert.equal((await abacateWebhook(conflicting, env, new URL(request.url))).status, 409);
    assert.equal(providerQueried, false);
  }
  finally { globalThis.fetch = originalFetch; }
});

test("an active provider status cannot revive a cancelled local subscription", () => {
  assert.equal(subscriptionStatusForProvider("ACTIVE", "cancelled"), "cancelled");
});

test("monthly and quarterly periods clamp to the last day of short months", () => {
  assert.equal(addCycle("2026-01-31T12:00:00.000Z", "MONTHLY"), "2026-02-28T12:00:00.000Z");
  assert.equal(addCycle("2026-11-30T12:00:00.000Z", "QUARTERLY"), "2027-02-28T12:00:00.000Z");
});

test("annual cycle aliases handle leap day without overflowing", () => {
  assert.equal(addCycle("2024-02-29T12:00:00.000Z", "YEARLY"), "2025-02-28T12:00:00.000Z");
  assert.equal(addCycle("2024-02-29T12:00:00.000Z", "ANNUALLY"), "2025-02-28T12:00:00.000Z");
});

test("unknown or invalid subscription cycles do not create a period end", () => {
  assert.equal(addCycle("2026-01-01T00:00:00.000Z", "SUBSCRIPTION"), null);
  assert.equal(addCycle("invalid", "MONTHLY"), null);
});

test("provider reconciliation maps canonical subscription statuses", () => {
  assert.equal(subscriptionStatusForProvider("ACTIVE", "past_due"), "active");
  assert.equal(subscriptionStatusForProvider("CANCELLED", "active"), "cancelled");
  assert.equal(subscriptionStatusForProvider("CANCELED", "active"), "cancelled");
  assert.equal(subscriptionStatusForProvider("PAST_DUE", "active"), "past_due");
});

test("unknown provider statuses preserve the last known state", () => {
  assert.equal(subscriptionStatusForProvider("NEW_PROVIDER_STATE", "active"), "active");
});
