import { test, expect } from "@playwright/test";

test("calendar retries reuse the same operation until explicitly reset", async ({ page }) => {
  const operations = [];
  await page.addInitScript(() => sessionStorage.setItem("kit:active-organization", "test-org"));
  await page.route("**/api/tools/usage", route => route.fulfill({ json: { tier: "free", used: 1, limit: 100, remaining: 99 } }));
  await page.route("**/api/auth/get-session", route => route.fulfill({ json: { user: { id: "test-user" }, session: { activeOrganizationId: "test-org" } } }));
  await page.route("**/api/workspace", route => route.fulfill({ json: { organizations: [{ id: "test-org" }] } }));
  await page.route("**/api/workspace/data?*", route => route.fulfill({ json: { initialized: true, stores: {} } }));
  await page.route("**/api/integrations?*", route => route.fulfill({ json: { providers: [{ id: "google", connected: true }] } }));
  await page.route("**/api/integrations/google/calendar/events", async route => {
    operations.push(route.request().postDataJSON().operationId);
    await route.fulfill(operations.length === 1 ? { status: 503, json: { error: "Resultado não confirmado." } } : { json: { id: "event", created: true } });
  });
  await page.goto("/ferramentas/demonstracoes/");
  await expect(page.locator("body")).toHaveClass(/js-tools-ready/);
  await page.locator("#cal-client").fill("Empresa");
  await page.locator("#cal-owner").fill("Vendedor");
  await page.locator(".tool-panel:not([hidden]) .flow-next").click();
  await page.locator("#cal-date").fill("2027-01-15T10:00");
  await page.locator("#cal-duration").fill("30");
  await page.locator(".tool-panel:not([hidden]) .flow-next").click();
  await page.locator("#cal-provider").selectOption("google");
  await expect(page.locator("#cal-create-connected")).toBeEnabled();
  await page.locator("#cal-create-connected").click();
  await expect(page.locator("#cal-result")).toContainText("Resultado não confirmado");
  await page.locator("#cal-create-connected").click();
  await expect(page.locator("#cal-result")).toContainText("Evento criado");
  expect(operations[0]).toBeTruthy();
  expect(operations[1]).toBe(operations[0]);
  await page.getByRole("button", { name: "Criar outro evento" }).click();
  await page.locator("#cal-create-connected").click();
  await expect.poll(() => operations.length).toBe(3);
  expect(operations[2]).not.toBe(operations[0]);
});
