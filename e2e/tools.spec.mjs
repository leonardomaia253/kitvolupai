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
  await page.locator('.tool-panel:not([hidden]) .pricing-policy-panel > summary').filter({ hasText:'Política de preços' }).click();
  await page.getByRole('button',{name:'Salvar limites como política'}).click();
  await expect(page.getByText('Política salva neste navegador.')).toBeVisible();
  await page.reload();
  await expect(page.locator('#d-limit')).toHaveValue('12');
  await page.locator('#d-price').fill('1000');
  await page.locator('#d-rate').fill('15');
  while(await next.isVisible()) await next.click();
  await page.locator('#d-calc').click();
  await expect(page.locator('#d-result')).toContainText('Aprovação necessária');
});

test('lead weights persist and explain the resulting score',async({page})=>{
  await page.goto('/ferramentas/qualificar-leads/');
  await expect(page.locator('body')).toHaveClass(/js-tools-ready/);
  await page.locator('.tool-panel:not([hidden]) .pricing-policy-panel > summary').filter({ hasText:'Pesos da qualificação' }).click();
  for(const [key,value] of Object.entries({fit:'40',urgency:'20',decision:'20',budget:'20'}))
    await page.locator('#lead-weight-'+key).fill(value);
  await page.getByRole('button',{name:'Salvar pesos'}).click();
  await expect(page.getByText('Pesos salvos neste espaço.')).toBeVisible();
  await page.reload();
  await page.locator('#l-name').fill('Ana');
  await page.locator('#l-company').fill('Acme');
  const next=page.locator('.tool-panel:not([hidden]) .flow-next');
  const values={'#l-source':'Indicação','#l-need':'Integração','#l-fit':'2','#l-urgency':'0','#l-decision':'0','#l-budget':'0'};
  for(let i=0;i<10;i++){
    for(const [selector,value] of Object.entries(values)){
      const field=page.locator(selector);
      if(await field.isVisible()) {
        if(await field.evaluate(n=>n.tagName==='SELECT')) await field.selectOption(value); else await field.fill(value);
      }
    }
    if(!await next.isVisible()) break;
    await next.click();
  }
  await page.locator('#l-score').click();
  await expect(page.locator('#l-result')).toContainText('40/100');
  await expect(page.locator('#l-result')).toContainText('40.0/40');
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

for (const slug of ['precos-e-descontos','documentos','auditoria-seo','google-play','pipeline-crm']) {
  test(`${slug} initializes without disruptive layout shifts`, async ({ page }) => {
    await page.addInitScript(() => {
      window.__layoutShift = 0;
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__layoutShift += entry.value;
      }).observe({ type:'layout-shift', buffered:true });
    });
    await page.goto('/ferramentas/' + slug + '/', { waitUntil:'load' });
    await expect(page.locator('body')).toHaveClass(/js-tools-ready/);
    await page.waitForTimeout(1000);
    const shift = await page.evaluate(() => window.__layoutShift);
    expect(shift).toBeLessThan(0.1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  });
}
