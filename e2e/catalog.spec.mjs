import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
const catalog = JSON.parse(readFileSync(new URL('../frontend/src/data/catalog.json', import.meta.url), 'utf8'));

test('catalog does not load the tool workspace runtime', async ({ page }) => {
  const requests = [];
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  await page.goto('/ferramentas/');
  expect(requests.filter(path => /\/static\/(tools|tool-experience|tool-quotas)\.js$|\/ToolRuntime\./.test(path))).toEqual([]);
  await expect(page.locator('.tool-grid')).toHaveCount(0);
});

test('catalog links and icons are available before JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto('/ferramentas/');
    await expect(page.locator('.gc-card[href^="/ferramentas/"]')).toHaveCount(catalog.length);
    await expect(page.locator('.gc-card .gc-tool-icon svg')).toHaveCount(catalog.length);
    await page.locator('.gc-card').first().click();
    await expect(page).toHaveTitle('Preço e desconto · Kit Volup AI');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://kit.volupai.com/ferramentas/precos-e-descontos/');
  } finally { await context.close(); }
});

test('catalog filtering and navigation update metadata', async ({ page }) => {
  await page.goto('/ferramentas/');
  await page.getByRole('searchbox', { name: 'Buscar ferramenta' }).fill('CNPJ');
  await expect(page.locator('.gc-card:visible')).toHaveCount(1);
  await page.locator('.gc-card:visible').click();
  await expect(page).toHaveTitle('Consulta de CNPJ · Kit Volup AI');
  await page.locator('.flow-back').click();
  await expect(page).toHaveTitle('Ferramentas Comerciais — Kit Volup AI');
});
