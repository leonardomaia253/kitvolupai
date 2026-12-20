import { test, expect } from '@playwright/test';

test('team proposal submits the selected approval and organization', async ({page}) => {
  const id='00000000-0000-4000-8000-000000000001';
  await page.route('**/api/workspace', r=>r.fulfill({json:{organizations:[{id:'org',name:'Equipe'}]}}));
  await page.route('**/api/proposals?**', r=>r.fulfill({json:{proposals:[],nextOffset:null}}));
  await page.route('**/api/pricing/approvals?**', r=>r.fulfill({json:{userId:'user',requests:[
    {id,requesterId:'user',status:'approved',context:'Acme',referenceCents:100000,discountBps:1500},
    {id:'other',requesterId:'other',status:'approved',context:'Outro',referenceCents:100000,discountBps:1500}
  ]}}));
  await page.goto('/proposta/');
  await page.getByLabel('Empresa proponente').fill('Equipe');
  await page.getByLabel('Nome do cliente').fill('Acme');
  await page.getByRole('button',{name:'Continuar para o escopo'}).click();
  await page.getByLabel('Título da proposta').fill('Contrato');
  await page.getByLabel('Descrição',{exact:true}).fill('Serviço');
  await page.getByLabel('Preço unitário').fill('1000');
  await page.getByRole('button',{name:'Continuar para as condições'}).click();
  await page.getByLabel('Desconto (%)').fill('15');
  await page.getByLabel('Proposta válida até').fill('2028-01-01');
  await expect(page.getByLabel('Política de preços')).toHaveValue('org');
  await expect(page.getByLabel('Aprovação de desconto').locator('option')).toHaveCount(2);
  await page.getByLabel('Aprovação de desconto').selectOption(id);
  await page.getByRole('button',{name:'Revisar proposta'}).click();
  let submitted;
  await page.route('**/proposta',async r=>{submitted=new URLSearchParams(r.request().postData()); await r.fulfill({contentType:'text/html',body:'<h1>Emitida</h1>'});});
  await page.getByRole('button',{name:'Gerar documento da proposta'}).click();
  await expect(page.getByRole('heading',{name:'Emitida'})).toBeVisible();
  expect(submitted.get('pricing_organization_id')).toBe('org');
  expect(submitted.get('pricing_approval_id')).toBe(id);
});

test('proposal is validated and rendered by the Worker', async ({ page }) => {
  await page.addInitScript(() => { window.print = () => { window.printRequested = true; }; });
  await page.goto('/proposta/');
  await page.getByLabel('Empresa proponente').fill('Equipe comercial');
  await page.getByLabel('Nome do cliente').fill('Cliente de teste');
  await page.getByRole('button', { name: 'Continuar para o escopo' }).click();
  await page.getByLabel('Título da proposta').fill('Projeto de teste');
  await page.getByLabel('Descrição', { exact: true }).fill('Consultoria');
  await page.getByLabel('Preço unitário').fill('1000');
  await page.getByRole('button', { name: 'Continuar para as condições' }).click();
  await page.getByLabel('Desconto (%)').fill('10');
  await page.getByLabel('Proposta válida até').fill('2028-01-01');
  await page.getByRole('button', { name: 'Revisar proposta' }).click();
  await expect(page.getByRole('region', { name: 'Resumo da proposta' })).toContainText('Cliente de teste');
  await expect(page.getByRole('region', { name: 'Resumo da proposta' })).toContainText('R$ 900,00');
  const response = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/proposta');
  await page.getByRole('button', { name: 'Gerar documento da proposta' }).click();
  expect((await response).status()).toBe(200);
  await expect(page.getByText('Projeto de teste').first()).toBeVisible();
  const logo = page.locator('.document-actions a.volup-brand img');
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(page.getByText(/900,00/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Imprimir ou salvar PDF' }).click();
  await expect.poll(() => page.evaluate(() => window.printRequested)).toBe(true);
});

test('proposal totals round per line and match the generated document',async({page})=>{
  await page.goto('/proposta/');
  await page.getByLabel('Empresa proponente').fill('Equipe');
  await page.getByLabel('Nome do cliente').fill('Cliente');
  await page.getByRole('button',{name:'Continuar para o escopo'}).click();
  await page.getByLabel('Título da proposta').fill('Itens calculados');
  await page.getByLabel('Descrição',{exact:true}).fill('Serviço A');
  await page.getByLabel('Preço unitário').fill('10.01');
  await page.locator('[name="item_quantity"]').first().fill('3');
  await page.getByRole('button',{name:'Adicionar item'}).click();
  await page.getByLabel('Descrição').nth(1).fill('Serviço B');
  await page.getByLabel('Preço unitário').nth(1).fill('4.99');
  await page.locator('[name="item_quantity"]').nth(1).fill('2');
  await page.getByRole('button',{name:'Continuar para as condições'}).click();
  await page.getByLabel('Desconto (%)').fill('12.5');
  await page.getByLabel('Imposto (%)').fill('7.25');
  await page.getByLabel('Proposta válida até').fill('2028-01-01');
  await page.getByRole('button',{name:'Revisar proposta'}).click();
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/proposta');
  await page.getByRole('button',{name:'Gerar documento da proposta'}).click();
  expect((await response).status()).toBe(200);
  await expect(page.locator('.proposal-document .totals')).toContainText('R$ 40,01');
  await expect(page.locator('.proposal-document .grand-total')).toContainText('R$ 37,55');
  await expect(page.locator('.proposal-document')).toContainText('Válida até 2028-01-01');
});

test('organization history can be selected and proposals explicitly saved', async ({ page }) => {
  await page.route('**/api/workspace', route => route.fulfill({ json: { organizations: [{ id: 'org-test', name: 'Equipe' }] } }));
  await page.route('**/api/proposals?**', route => route.fulfill({ json: { proposals: [{ id: '00000000-0000-4000-8000-000000000001', title: 'Proposta anterior', client: 'Cliente' }], nextOffset: null } }));
  await page.goto('/proposta/');
  await expect(page.getByText('Proposta anterior · Cliente')).toBeVisible();
  await page.getByLabel('Empresa proponente').fill('Equipe');
  await page.getByLabel('Nome do cliente').fill('Cliente');
  await page.getByRole('button', { name: 'Continuar para o escopo' }).click();
  await page.getByLabel('Título da proposta').fill('Nova proposta');
  await page.getByLabel('Descrição', { exact: true }).fill('Serviço');
  await page.getByLabel('Preço unitário').fill('100');
  await page.getByRole('button', { name: 'Continuar para as condições' }).click();
  await page.getByLabel('Proposta válida até').fill('2028-01-01');
  await page.getByRole('button', { name: 'Revisar proposta' }).click();
  await page.getByLabel('Salvar também no histórico da equipe').check();
  let submitted;
  await page.route('**/proposta', async route => {
    submitted = new URLSearchParams(route.request().postData());
    await route.fulfill({ contentType: 'text/html', body: '<h1>Salvo</h1>' });
  });
  await page.getByRole('button', { name: 'Gerar documento da proposta' }).click();
  await expect(page.getByRole('heading', { name: 'Salvo' })).toBeVisible();
  expect(submitted.get('save_proposal')).toBe('yes');
  expect(submitted.get('save_organization_id')).toBe('org-test');
  expect(submitted.get('request_key')).toMatch(/^[0-9a-f-]{36}$/);
});
