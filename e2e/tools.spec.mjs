import { test, expect } from './fixtures.mjs';
import { readFileSync } from 'node:fs';
const catalog = JSON.parse(readFileSync(new URL('../frontend/src/data/catalog.json', import.meta.url), 'utf8'));
const tools = catalog.map(tool => tool.id.slice(5));

for (const tool of tools) {
  test(`${tool} opens and returns to the catalog`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/ferramentas/');
    await expect(page.locator('.gc-card')).toHaveCount(tools.length);
    const card = page.locator(`.gc-card[data-tool-id="tool-${tool}"]`);
    await card.click();
    await expect(page.locator(`.tool-panel[data-tool-id="tool-${tool}"]`)).toBeVisible();
    await expect(page.locator('.flow-topbar .flow-back')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.locator('.flow-topbar .flow-back').click();
    await expect(page.locator('.tool-launcher')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('price calculator computes the requested discount', async ({ page }) => {
  await page.goto('/ferramentas/');
  await page.locator('.gc-card').first().click();
  await page.locator('#d-price').fill('1000');
  await page.locator('#d-rate').fill('10');
  await page.locator('#d-limit').fill('15');
  const next = page.locator('.tool-panel:not([hidden]) .flow-next');
  while (await next.isVisible()) await next.click();
  await page.locator('#d-calc').click();
  await expect(page.locator('#d-result')).toContainText('900');
});
