import { test, expect } from './fixtures.mjs';

test('tool quota blocks an exhausted plan and permits a later successful request', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/tools/usage', route => ++calls === 1
    ? route.fulfill({ status: 429, json: { error: 'Cota atingida.', upgradeRequired: true } })
    : route.fulfill({ status: 200, json: { tier: 'free', used: 1, limit: 100, remaining: 99 } }));
  await page.goto('/ferramentas/precos-e-descontos/');
  await page.locator('#d-price').fill('1000');
  await page.locator('#d-rate').fill('10');
  await page.locator('#d-limit').fill('15');
  const next = page.locator('.tool-panel:not([hidden]) .flow-next');
  while (await next.isVisible()) await next.click();
  await page.locator('#d-calc').click();
  await expect(page.locator('.tool-quota-notice')).toContainText('Cota atingida');
  await expect(page.locator('#d-result')).not.toContainText('900');
  await page.locator('#d-calc').click();
  await expect(page.locator('#d-result')).toContainText('900');
  await expect(page.locator('.tool-panel:not([hidden]) .tool-quota')).toContainText('99');
  expect(calls).toBe(2);
});
