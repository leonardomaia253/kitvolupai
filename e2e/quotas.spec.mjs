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

test('ações simultâneas da mesma ferramenta não compartilham uma reserva', async ({ page }) => {
  let calls = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/tools/usage', async route => {
    calls++;
    await gate;
    await route.fulfill({ json: { tier: 'free', used: 1, limit: 20, remaining: 19 } });
  });
  await page.goto('/ferramentas/materiais/');
  await expect(page.locator('body')).toHaveClass(/js-tools-ready/);
  const next = page.locator('.tool-panel:not([hidden]) .flow-next');
  while (!await page.locator('#materials-query').isVisible() && await next.isVisible()) await next.click();
  await page.locator('#materials-query').fill('comercial');
  await page.evaluate(() => {
    const local = document.getElementById('materials-search');
    local.disabled = false;
    local.click();
    document.getElementById('materials-search-shared').click();
  });
  await expect(page.locator('.tool-quota-notice')).toContainText('em andamento');
  release();
  await expect(page.locator('#materials-result')).not.toBeEmpty();
  expect(calls).toBe(1);
});
