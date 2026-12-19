import {test,expect} from './fixtures.mjs';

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
  page.once('dialog',dialog=>dialog.accept());
  const data={companies:[{cnpj:'52861011000160',legalName:'Empresa'}],leads:[],stale:[],followups:[],
    'goal-scenarios':[{id:'a',name:'Time',start:'2026-01-01',end:'2026-01-31',goal:100,sold:1,pipeline:0,conversion:0,percent:1}]};
  await page.locator('#backup-file').setInputFiles({name:'backup.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({format:'kitvolupai-backup',version:1,data}))});
  await expect(page.locator('#backup-status')).toContainText('Falha ao salvar');
  expect(await page.evaluate(()=>[localStorage.getItem('kit:companies'),window.sent])).toEqual([null,[]]);
});
