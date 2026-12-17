import { test, expect } from './fixtures.mjs';
import { readFile } from 'node:fs/promises';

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
