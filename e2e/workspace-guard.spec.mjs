import { test, expect } from "@playwright/test";

test("expired sessions cannot display a previously selected organization", async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("guard-test-started")) {
      sessionStorage.setItem("guard-test-started", "1");
      sessionStorage.setItem("kit:active-organization", "stale-org");
    }
  });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("**/api/auth/get-session", async route => {
    await gate;
    await route.fulfill({ status: 503, json: { error: "unavailable" } });
  });
  await page.goto("/ferramentas/follow-ups/", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Confirmando acesso à organização…")).toBeVisible();
  await expect(page.locator(".tool-app")).toBeHidden();
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }),
    Promise.resolve().then(release),
  ]);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("kit:active-organization"))).toBeNull();
  await expect(page.locator(".tool-app")).toBeVisible();
});
