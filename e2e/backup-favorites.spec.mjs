import {test,expect} from './fixtures.mjs';
import { AxeBuilder } from '@axe-core/playwright';

test('favorites persist and filter catalog',async({page})=>{
  await page.goto('/ferramentas/');
  await page.locator('.catalog-shortcuts select').selectOption({index:1});
  await page.reload();
  await page.getByRole('button',{name:'Favoritos (1)'}).click();
  await expect(page.locator('.gc-card:visible')).toHaveCount(1);
});

test('failed backup write rolls back earlier lists before sync',async({page})=>{
  await page.goto('/ferramentas/consulta-cnpj/');
  await expect(page.locator('body')).toHaveClass(/js-tools-ready/);
  await page.evaluate(()=>{
    window.sent=[];
    window.kitSyncStore=(key)=>window.sent.push(key);
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='kit:goal-scenarios') throw new Error('quota');
      return write.call(this,key,value);
    };
  });
  const data={companies:[{cnpj:'52861011000160',legalName:'Empresa'}],leads:[],stale:[],followups:[],
    'goal-scenarios':[{id:'a',name:'Time',start:'2026-01-01',end:'2026-01-31',goal:100,sold:1,pipeline:0,conversion:0,percent:1}]};
  await page.locator('#backup-file').setInputFiles({name:'backup.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({format:'kitvolupai-backup',version:1,data}))});
  await expect(page.locator('#backup-preview')).toBeVisible();
  await expect(page.locator('#backup-preview-counts')).toContainText('Empresas');
  await expect(page.locator('#backup-preview-counts')).toContainText('Cenários de meta');
  await expect(page.locator('#backup-preview-sync')).toContainText('somente os dados deste navegador');
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  expect(violations.map(v=>v.id)).toEqual([]);
  await page.locator('#backup-confirm').click();
  await expect(page.locator('#backup-status')).toContainText('Falha ao salvar');
  expect(await page.evaluate(()=>[localStorage.getItem('kit:companies'),window.sent])).toEqual([null,[]]);
});

test('cancelled backup preview leaves local records untouched',async({page})=>{
  await page.goto('/ferramentas/consulta-cnpj/');
  await expect(page.locator('body')).toHaveClass(/js-tools-ready/);
  await page.evaluate(()=>localStorage.setItem('kit:companies',JSON.stringify([{cnpj:'12345678000195',legalName:'Local'}])));
  const data={companies:[{cnpj:'52861011000160',legalName:'Empresa'}],leads:[],stale:[],followups:[],'goal-scenarios':[]};
  await page.locator('#backup-file').setInputFiles({name:'backup.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({format:'kitvolupai-backup',version:1,data}))});
  await expect(page.locator('#backup-preview')).toBeVisible();
  await page.locator('#backup-cancel').click();
  await expect(page.locator('#backup-preview')).not.toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('kit:companies')))).toEqual([{cnpj:'12345678000195',legalName:'Local'}]);
});

test('backup conflict preserves local by default and can select file version',async({page})=>{
  await page.goto('/ferramentas/consulta-cnpj/');
  await expect(page.locator('body')).toHaveClass(/js-tools-ready/);
  await page.evaluate(()=>localStorage.setItem('kit:companies',JSON.stringify([{cnpj:'52861011000160',legalName:'Local'}])));
  const data={companies:[{cnpj:'52861011000160',legalName:'Arquivo'}],leads:[],stale:[],followups:[],'goal-scenarios':[]};
  const file={name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'kitvolupai-backup',version:1,data}))};
  await page.locator('#backup-file').setInputFiles(file);
  await page.locator('#backup-conflicts summary').click();
  await expect(page.locator('#backup-conflicts pre')).toContainText('Local: Local');
  await expect(page.locator('#backup-conflicts select')).toHaveValue('local');
  await page.locator('#backup-confirm').click();
  await expect(page.locator('#backup-status')).toContainText('Backup importado');
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('kit:companies'))[0].legalName)).toBe('Local');
  await page.locator('#backup-file').setInputFiles(file);
  await page.locator('#backup-conflicts summary').click();
  await page.locator('#backup-conflicts select').selectOption('file');
  await page.locator('#backup-confirm').click();
  await expect(page.locator('#backup-status')).toContainText('Backup importado');
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('kit:companies'))[0].legalName)).toBe('Arquivo');
});

test('backup refuses stale preview when local data changes',async({page})=>{
  await page.goto('/ferramentas/consulta-cnpj/');
  await expect(page.locator('body')).toHaveClass(/js-tools-ready/);
  const data={companies:[{cnpj:'52861011000160',legalName:'Arquivo'}],leads:[],stale:[],followups:[],'goal-scenarios':[]};
  await page.locator('#backup-file').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'kitvolupai-backup',version:1,data}))});
  await expect(page.locator('#backup-preview')).toBeVisible();
  await page.evaluate(()=>localStorage.setItem('kit:companies',JSON.stringify([{cnpj:'52861011000160',legalName:'Alterada'}])));
  await page.locator('#backup-confirm').click();
  await expect(page.locator('#backup-status')).toContainText('mudaram durante a revisão');
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('kit:companies'))[0].legalName)).toBe('Alterada');
});
