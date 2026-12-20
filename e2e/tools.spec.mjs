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

test('pricing policy is saved and reused without treating a simulation as approval',async({page})=>{
  await page.goto('/ferramentas/precos-e-descontos/');
  await expect(page.locator('body')).toHaveClass(/js-tools-ready/);
  await page.locator('#d-limit').fill('12');
  const next=page.locator('.tool-panel:not([hidden]) .flow-next');
  await page.locator('#d-price').fill('1000');
  await page.locator('#d-rate').fill('15');
  while(await next.isVisible()) await next.click();
  await page.locator('.pricing-policy-panel summary').click();
  await page.getByRole('button',{name:'Salvar limites como política'}).click();
  await expect(page.locator('.pricing-policy-panel [role=status]')).toContainText('Política salva');
  await page.reload();
  await expect(page.locator('#d-limit')).toHaveValue('12');
  await page.locator('#d-price').fill('1000');
  await page.locator('#d-rate').fill('15');
  while(await next.isVisible()) await next.click();
  await page.locator('#d-calc').click();
  await expect(page.locator('#d-result')).toContainText('Aprovação necessária');
});

test('saved tool results confirm inline and do not duplicate',async({page})=>{
  await page.goto('/ferramentas/precos-e-descontos/');
  await page.locator('#d-price').fill('1000');
  await page.locator('#d-rate').fill('10');
  await page.locator('#d-limit').fill('15');
  const panel=page.locator('.tool-panel:not([hidden])'), next=panel.locator('.flow-next');
  while(await next.isVisible()) await next.click();
  await page.locator('#d-calc').click();
  const save=panel.getByRole('button',{name:'Salvar resultado'});
  await save.click();
  await expect(panel.getByRole('status').filter({hasText:'Resultado salvo'})).toBeVisible();
  await save.click();
  await expect(panel.getByText('Este resultado já está no histórico.')).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('kit:tool-history')).length)).toBe(1);
  await panel.getByRole('button',{name:'Ver histórico'}).click();
  await expect(page.locator('.history-panel')).toHaveAttribute('open','');
  await expect(page.locator('#tool-history-list')).toContainText('Condição comercial');
});
