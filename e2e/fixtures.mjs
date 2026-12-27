import { test as base, expect } from '@playwright/test';

// Interface tests use deterministic quota responses. Worker quota behavior is
// exercised separately against SQLite and local D1.
export const test = base.extend({
  quotaMock: [async ({ context }, use) => {
    await context.route('**/api/tools/usage', route => route.fulfill({
      status: 200, json: { tier: 'free', used: 1, limit: 100, remaining: 99 },
    }));
    await context.route('**/api/documents/usage*', route => route.fulfill({
      status: 200, json: { tier: 'free', used: 1, limit: 30, remaining: 29 },
    }));
    await use();
  }, { auto: true }],
});
export { expect };
