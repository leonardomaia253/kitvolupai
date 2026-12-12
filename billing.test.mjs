import test from "node:test";
import assert from "node:assert/strict";
import { subscriptionStatusForEvent } from "./billing.mjs";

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
