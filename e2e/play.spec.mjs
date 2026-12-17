import { test, expect } from './fixtures.mjs';
import { readFile } from 'node:fs/promises';

test('Google Play continues the same commit before opening review', async ({page})=>{
  const requests=[];
  await page.route('**/api/play/audit',async route=>{
    const body=route.request().postDataJSON(); requests.push(body);
    await route.fulfill({json:{repository:'example/app',commit:'a'.repeat(40),scanned:24,failed:0,
      manifestsScanned:1,total:48,coverageLimited:false,findings:[],nextCursor:requests.length===1?'signed.cursor':null}});
  });
  await page.goto('/ferramentas/google-play/');
  await page.locator('#play-repo').fill('example/app');
  await page.locator('#play-scan').click();
  await expect(page.locator('#play-review')).toBeHidden();
  await page.getByRole('button',{name:'Continuar varredura'}).click();
  await expect(page.locator('#play-findings')).toContainText('48 de 48');
  await expect(page.locator('#play-review')).toBeVisible();
  expect(requests[1].cursor).toBe('signed.cursor');
});

test('Google Play accepts a local template and rejects incompatible CSV', async ({page})=>{
  await page.route('**/api/play/audit',route=>route.fulfill({json:{repository:'example/app',commit:'a'.repeat(40),scanned:1,failed:0,findings:[]}}));
  await page.goto('/ferramentas/google-play/');
  await page.locator('#play-repo').fill('example/app');
  await page.locator('#play-scan').click();
  await expect(page.locator('#play-review')).toBeVisible();
  const template=await readFile('frontend/public/static/play-data-safety-template.csv','utf8');
  await page.locator('#play-template-file').setInputFiles({name:'modelo.csv',mimeType:'text/csv',buffer:Buffer.from(template)});
  await expect(page.locator('#play-template-status')).toContainText('Modelo enviado carregado');
  await page.locator('#play-template-file').setInputFiles({name:'invalido.csv',mimeType:'text/csv',buffer:Buffer.from('a,b,c')});
  await expect(page.locator('#play-template-status')).toContainText('incompatível');
  await page.locator('#play-template-reset').click();
  await expect(page.locator('#play-template-status')).toContainText('Modelo incluído');
});

test('Google Play review generates tailored policy, official CSV and checklist', async ({page})=>{
  await page.route('**/api/play/audit',route=>route.fulfill({json:{
    repository:'example/app',commit:'a'.repeat(40),scanned:2,failed:0,coverageLimited:false,
    findings:[{id:'target-sdk',label:'API alvo Android',value:35,path:'app/build.gradle',line:4},
      {id:'account',label:'Conta e autenticação',dataType:'PSL_EMAIL',path:'app/Auth.kt',line:8}]
  }}));
  await page.goto('/ferramentas/google-play/');
  await page.locator('#play-repo').fill('example/app');
  await page.locator('#play-scan').click();
  await expect(page.locator('#play-findings')).toContainText('app/Auth.kt:8');
  await page.locator('#play-app').fill('Agenda Azul');
  await page.locator('#play-developer').fill('Empresa Azul');
  await page.locator('#play-function').fill('Agenda consultas com profissionais.');
  await page.locator('#play-contact').fill('privacidade@example.com');
  await page.locator('#play-retention').fill('E-mail mantido durante a conta.');
  await page.locator('#play-deletion').fill('Excluir em Configurações ou por e-mail.');
  await page.locator('#play-account').selectOption('yes');
  await page.locator('#play-collect').selectOption('yes');
  await page.locator('#play-encryption').selectOption('yes');
  await page.locator('#play-delete').selectOption('yes');
  const email=page.locator('.play-type[data-type="PSL_EMAIL"]');
  await email.locator('input[type=checkbox]').first().check();
  await email.locator('[data-field=mode]').selectOption('collected');
  await email.locator('[data-field=ephemeral]').selectOption('no');
  await email.locator('[data-field=control]').selectOption('required');
  await email.locator('[data-field=collection] input').first().check();
  await page.locator('#play-confirm').check();
  await page.getByRole('button',{name:'Gerar materiais revisáveis'}).click();
  await expect(page.locator('#play-preview')).toContainText('Agenda Azul');
  const dl=page.waitForEvent('download');
  await page.locator('#play-download-csv').click();
  const csv=await dl;
  const content=await readFile(await csv.path(),'utf8');
  expect(content).toContain('PSL_EMAIL,TRUE');
  const cl=page.waitForEvent('download');
  await page.locator('#play-download-checklist').click();
  const checklist=await cl;
  expect(await readFile(await checklist.path(),'utf8')).toContain('API 36');
});
