import { test, expect } from './fixtures.mjs';

test('transparent checkout requires consent and locks after an uncertain submission',async({page})=>{
  await page.goto('/conta/');
  await page.evaluate(async()=>{
    window.AbacatePay={create(options){return {
      async mount(){options.onCardChange({canTokenize:true});},
      async tokenize(){return {token:'ctok_test123456789'};},destroy(){}
    };}};
    const root=document.createElement('section'); root.id='checkout-test'; document.body.append(root);
    const {mountTransparentCheckout}=await import('/static/transparent-checkout.js');
    window.checkoutCalls=0;
    await mountTransparentCheckout(root,{publicKey:'pk_test123',amount:9990,mode:'sandbox'},async()=>{window.checkoutCalls++;return {status:'unknown'};});
  });
  const root=page.locator('#checkout-test'), button=root.getByRole('button',{name:'Simular assinatura'});
  await expect(button).toBeDisabled();
  await root.locator('[name=name]').fill('Maria Silva');
  await root.locator('[name=email]').fill('maria@example.com');
  await root.locator('[name=taxId]').fill('52998224725');
  await root.locator('[name=cellphone]').fill('11999999999');
  await root.getByRole('checkbox').check(); await button.click();
  await expect(root.getByRole('status')).toContainText('em confirmação');
  await expect(button).toBeDisabled();
  expect(await page.evaluate(()=>window.checkoutCalls)).toBe(1);
});

test('provider network errors do not submit a charge and allow retry',async({page})=>{
  await page.goto('/conta/');
  await page.evaluate(async()=>{
    window.AbacatePay={create(options){return {
      async mount(){options.onCardChange({canTokenize:true});},
      async tokenize(){throw Object.assign(new Error('Network'),{code:'NETWORK'});},destroy(){}
    };}};
    const root=document.createElement('section'); root.id='checkout-network-test'; document.body.append(root);
    const {mountTransparentCheckout}=await import('/static/transparent-checkout.js');
    window.checkoutCalls=0;
    await mountTransparentCheckout(root,{publicKey:'pk_test123',amount:9990,mode:'sandbox'},async()=>{window.checkoutCalls++;});
  });
  const root=page.locator('#checkout-network-test'), button=root.getByRole('button',{name:'Simular assinatura'});
  await root.locator('[name=name]').fill('Maria Silva');
  await root.locator('[name=email]').fill('maria@example.com');
  await root.locator('[name=taxId]').fill('52998224725');
  await root.locator('[name=cellphone]').fill('11999999999');
  await root.getByRole('checkbox').check(); await button.click();
  await expect(root.getByRole('status')).toContainText('AbacatePay');
  await expect(button).toBeEnabled();
  expect(await page.evaluate(()=>window.checkoutCalls)).toBe(0);
});
