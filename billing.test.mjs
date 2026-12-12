import test from "node:test";
import assert from "node:assert/strict";
import { addCycle, subscriptionStatusForEvent } from "./billing.mjs";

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
