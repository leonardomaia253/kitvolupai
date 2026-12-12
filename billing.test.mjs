import test from "node:test";
import assert from "node:assert/strict";
import { abacateWebhook, addCycle, billingConfigured, subscriptionStatusForEvent, subscriptionStatusForProvider } from "./billing.mjs";

test("sandbox billing requires the explicitly named sandbox credentials", () => {
  assert.equal(billingConfigured({ ABACATEPAY_API_KEY_SANDBOX: "abc_dev_test", ABACATEPAY_WEBHOOK_SECRET_SANDBOX: "secret", ABACATEPAY_PRO_PRODUCT_ID_SANDBOX: "prod_sandbox" }, "sandbox"), true);
  assert.equal(billingConfigured({ ABACATEPAY_API_KEY: "abc_dev_test", ABACATEPAY_WEBHOOK_SECRET: "secret", ABACATEPAY_PRO_PRODUCT_ID: "prod_sandbox" }, "sandbox"), false);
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
  let providerQueried = false, eventRecorded = false;
  const env = {
    ABACATEPAY_MODE: "sandbox",
    ABACATEPAY_API_KEY_SANDBOX: "abc_dev_test",
    ABACATEPAY_WEBHOOK_SECRET_SANDBOX: "local-secret",
    APP: {
      prepare(sql) {
        const statement = {
          values: [],
          bind(...values) { this.values = values; return this; },
          first: async () => sql.includes("platform_setting") ? { value: "sandbox" } : sql.startsWith("SELECT") ? { id: "subscription_test", status: "pending", provider_updated_at: null, cycle: null, period_end: null } : null,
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
    return Response.json({ success: true, data: { id: "sub_test", devMode: true, status: "ACTIVE", method: "CARD", updatedAt: "2026-12-12T10:00:00.000Z" }, error: null });
  };
  let response;
  try { response = await abacateWebhook(request, env, new URL(request.url)); }
  finally { globalThis.fetch = originalFetch; }
  assert.equal(response.status, 200);
  assert.equal(providerQueried, true);
  assert.equal(eventRecorded, true);
});

test("a failed recurring payment pauses Pro access", () => {
  assert.equal(subscriptionStatusForEvent("subscription.payment_failed", "active"), "past_due");
});

test("a paid renewal restores Pro access", () => {
  assert.equal(subscriptionStatusForEvent("subscription.renewed", "past_due"), "active");
});

test("a plan change does not reactivate a delinquent subscription", () => {
  assert.equal(subscriptionStatusForEvent("subscription.plan_changed", "past_due"), "past_due");
});

test("a cancellation remains cancelled after older payment state events", () => {
  assert.equal(subscriptionStatusForEvent("subscription.cancelled", "active"), "cancelled");
  assert.equal(subscriptionStatusForEvent("subscription.payment_failed", "cancelled"), "cancelled");
  assert.equal(subscriptionStatusForEvent("subscription.renewed", "cancelled"), "cancelled");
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
