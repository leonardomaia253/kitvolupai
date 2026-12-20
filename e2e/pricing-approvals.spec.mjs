import {test,expect} from './fixtures.mjs';

test('pricing approval request and reviewer decisions show confirmed state',async({page})=>{
  await page.addInitScript(()=>sessionStorage.setItem('kit:active-organization','org'));
  await page.route('**/api/auth/get-session',r=>r.fulfill({json:{user:{id:'reviewer'},session:{activeOrganizationId:'org'}}}));
  await page.route('**/api/workspace',r=>r.fulfill({json:{organizations:[{id:'org',role:'admin'}]}}));
  await page.route('**/api/workspace/data*',r=>r.fulfill({json:{initialized:true,stores:{}}}));
  const rows=[{id:'00000000-0000-4000-8000-000000000001',requesterId:'requester',requesterName:'Ana',context:'Acme',referenceCents:100000,discountBps:1500,limitBps:1000,reason:'Volume',status:'pending',createdAt:'2026-12-01T00:00:00.000Z'}];
  await page.route('**/api/pricing/approvals**',async route=>{
    if(route.request().method()==='POST') {
      rows[0].status='approved'; rows[0].decisionReason=route.request().postDataJSON().reason;
      rows[0].reviewerName='Revisor'; rows[0].decidedAt='2026-12-02T00:00:00.000Z';
      return route.fulfill({json:{status:'approved'}});
    }
    return route.fulfill({json:{canReview:true,userId:'reviewer',requests:rows}});
  });
  await page.goto('/ferramentas/precos-e-descontos/');
  await expect(page.locator('body')).toHaveClass(/js-tools-ready/);
  await page.locator('.tool-panel:not([hidden]) .pricing-policy-panel summary').last().click();
  await expect(page.locator('#pricing-requests')).toContainText('Ana');
  await page.getByLabel('Motivo da decisão').fill('Margem validada');
  await page.getByRole('button',{name:'Aprovar',exact:true}).click();
  await expect(page.locator('#pricing-requests')).toContainText('Aprovado');
  await expect(page.locator('#pricing-requests')).toContainText('Margem validada');
});

test('discount request reuses its key when the response is uncertain',async({page})=>{
  await page.addInitScript(()=>sessionStorage.setItem('kit:active-organization','org'));
  await page.route('**/api/auth/get-session',r=>r.fulfill({json:{user:{id:'member'},session:{activeOrganizationId:'org'}}}));
  await page.route('**/api/workspace',r=>r.fulfill({json:{organizations:[{id:'org',role:'member'}]}}));
  await page.route('**/api/workspace/data*',r=>r.fulfill({json:{initialized:true,stores:{}}}));
  const keys=[];
  await page.route('**/api/pricing/approvals?*',async r=>{
    keys.push(r.request().postDataJSON().requestKey);
    return r.fulfill(keys.length===1?{status:503,json:{error:'Tente novamente'}}:{json:{status:'pending'}});
  });
  await page.goto('/ferramentas/precos-e-descontos/');
  const values={'#d-price':'1000','#d-rate':'20','#d-limit':'10','#d-context':'Acme','#d-reason':'Volume'};
  const next=page.locator('.tool-panel:not([hidden]) .flow-next');
  for(let i=0;i<10;i++){
    for(const [selector,value] of Object.entries(values)) if(await page.locator(selector).isVisible()) await page.locator(selector).fill(value);
    if(!await next.isVisible()) break;
    await next.click();
  }
  await page.locator('#d-calc').click();
  const request=page.locator('#pricing-request');
  await request.click();
  await expect(page.getByText('Tente novamente')).toBeVisible();
  await request.click();
  await expect(page.getByText('Pedido registrado. Estado: aguardando decisão.')).toBeVisible();
  expect(keys).toHaveLength(2); expect(keys[0]).toBe(keys[1]);
});
