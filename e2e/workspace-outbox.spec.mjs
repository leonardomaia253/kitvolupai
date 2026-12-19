import {test,expect} from './fixtures.mjs';

test('failed organization writes survive reload and can be retried',async({page})=>{
  let fail=true, remote=[];
  await page.addInitScript(()=>sessionStorage.setItem('kit:active-organization','org'));
  await page.route('**/api/auth/get-session',r=>r.fulfill({json:{user:{id:'user'},session:{activeOrganizationId:'org'}}}));
  await page.route('**/api/workspace',r=>r.fulfill({json:{organizations:[{id:'org'}]}}));
  await page.route('**/api/integrations?*',r=>r.fulfill({json:{providers:[]}}));
  await page.route('**/api/workspace/data*',async r=>{
    if(r.request().method()==='PUT') {
      if(fail) return r.fulfill({status:503,body:'Indisponível'});
      const changes=r.request().postDataJSON().stores.followups?.changes || [];
      for(const x of changes) {
        remote=remote.filter(row=>row.id!==x.id);
        remote.push({id:x.id,record:x.record,updatedAt:x.updatedAt,deleted:false});
      }
      return r.fulfill({json:{ok:true}});
    }
    return r.fulfill({json:{initialized:true,stores:{followups:remote}}});
  });
  await page.goto('/ferramentas/follow-ups/');
  await expect.poll(()=>page.evaluate(()=>window.kitWorkspaceVerified)).toBe(true);
  await page.evaluate(()=>{
    const updatedAt=new Date().toISOString(), record={id:'one',name:'Ana',action:'Enviar proposta',updatedAt};
    localStorage.setItem('kit:org:org:followups',JSON.stringify([record]));
    window.kitSyncStore('followups',{changes:[{id:'one',record,updatedAt}],deletedIds:[]});
  });
  await expect(page.getByRole('button',{name:'Tentar sincronizar'})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button',{name:'Tentar sincronizar'})).toBeVisible();
  fail=false;
  await page.getByRole('button',{name:'Tentar sincronizar'}).click();
  await expect.poll(()=>remote.length).toBe(1);
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('kit:org:org:sync-outbox:followups'))).toBeNull();
  await expect(page.getByRole('button',{name:'Tentar sincronizar'})).toBeHidden();
});
