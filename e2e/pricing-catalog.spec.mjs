import {test,expect} from '@playwright/test';

test('account comparison uses server catalog',async({page,request})=>{
  const catalog=await (await request.get('/api/pricing/catalog')).json();
  await page.goto('/conta/');
  await expect(page.locator('#plan-ai-limit')).toHaveText(String(catalog.aiPerCycle));
  await expect(page.locator('#plan-comparison-data tr')).toHaveCount(Object.keys(catalog.tools).length+5);
  await expect(page.locator('#plan-comparison-data')).toContainText('Auditoria Google Play');
});

test('tool quota labels come from the current catalog',async({page,request})=>{
  const catalog=await (await request.get('/api/pricing/catalog')).json();
  await page.goto('/ferramentas/precos-e-descontos/');
  await expect(page.locator('.tool-panel:not([hidden]) .tool-quota')).toContainText(`até ${catalog.tools.pricing.free} usos`);
});
