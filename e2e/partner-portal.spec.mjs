import {test,expect} from './fixtures.mjs';

test('programa oferece caminho de candidatura e regras sem overflow',async({page})=>{
 await page.goto('/parceiros/');
 await expect(page.getByRole('heading',{name:'Indique o Kit Volup AI e acompanhe seus ganhos.'})).toBeVisible();
 await page.getByText('Quando recebo meus repasses?').click();
 await expect(page.getByText(/saldo disponível depois de cinco dias/)).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 await page.getByRole('link',{name:'Quero participar'}).click();
 await expect(page.getByRole('heading',{name:'Área do parceiro'})).toBeVisible();
});

test('candidatura e painel conduzem a próxima ação',async({page})=>{
 let state={application:null,existing:false};
 await page.route('**/api/partners',async route=>{
  if(route.request().method()==='GET')return route.fulfill({json:state});
  const body=route.request().postDataJSON();
  if(body.action==='apply')state={application:{status:'pending'},existing:false};
  if(body.action==='accept_terms')state.partner.termsAccepted=true;
  await route.fulfill({json:{ok:true}});
 });
 await page.goto('/parceiros/painel/');
 await page.getByLabel('Nome ou razão social').fill('Parceiro de teste');
 await page.getByLabel('Como pretende divulgar?').fill('Comunidade comercial');
 await page.getByLabel('Chave Pix',{exact:true}).fill('teste@example.com');
 await page.getByRole('checkbox').check();
 await page.getByRole('button',{name:'Enviar candidatura'}).click();
 await expect(page.getByText(/Em análise pela equipe/)).toBeVisible();
 state={partner:{name:'Parceiro',rateBps:2500,code:'a'.repeat(32),verified:true,termsAccepted:false},
  balance:{available:12000,pending:500,total:12500},entries:[],payouts:[],visits:2,referrals:1,converted:1,payoutEnabled:true};
 await page.reload();
 await expect(page.getByRole('heading',{name:'Revise as regras'})).toBeVisible();
 await page.locator('#terms-form').getByRole('checkbox').check();
 await page.getByRole('button',{name:'Aceitar regras'}).click();
 await expect(page.locator('#referral-link')).toHaveValue(/\/parceiros\/indicar\//);
 await expect(page.getByRole('button',{name:'Ativar repasses automáticos'})).toBeEnabled();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});
