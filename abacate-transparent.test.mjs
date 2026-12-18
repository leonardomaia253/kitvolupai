import test from 'node:test';
import assert from 'node:assert/strict';
import { chargeTransparentCard } from './abacate-transparent.mjs';

const input = { apiKey:'abc_dev_example', mode:'sandbox', amount:9990, token:'ctok_123456789',
  customer:{name:'Maria Silva',email:'maria@example.com',taxId:'52998224725',cellphone:'11999999999'}, reference:'billing_ref_123456' };

test('transparent card sends only token and server amount and checks provider identity', async () => {
  const result=await chargeTransparentCard(input,async (url,options)=>{
    assert.equal(url,'https://api.abacatepay.com/v2/transparents/create');
    const body=JSON.parse(options.body);
    assert.equal(body.data.amount,9990); assert.equal(body.data.token,input.token);
    assert.equal(body.data.metadata.billingReference,input.reference);
    return Response.json({success:true,data:{id:'card_abc',amount:9990,currency:'BRL',devMode:true,status:'APPROVED',cardToken:'dev_card_4242',lastFour:'4242',metadata:body.data.metadata}});
  });
  assert.equal(result.status,'APPROVED'); assert.equal(result.cardToken,'dev_card_4242');
});

test('rejects mixed environments and duplicate token inputs before network',async()=>{
  const never=()=>{throw Error('unexpected network')};
  for(const change of [{mode:'production'},{cardToken:'saved'},{amount:0},{token:'raw-card'}]) {
    await assert.rejects(chargeTransparentCard({...input,...change},never),e=>e.code==='invalid_charge_input'&&!e.uncertain);
  }
});

test('network failure and mismatched response require reconciliation',async()=>{
  await assert.rejects(chargeTransparentCard(input,async()=>{throw Error('timeout')}),e=>e.uncertain===true);
  await assert.rejects(chargeTransparentCard(input,async()=>Response.json({success:true,data:{id:'card_abc',amount:1}})),e=>e.uncertain===true);
  await assert.rejects(chargeTransparentCard(input,async()=>Response.json({success:false},{status:429})),e=>e.uncertain===true);
});

test('documented settled and failed card statuses are normalized',async()=>{
  for(const [provider,local] of [['PAID','APPROVED'],['FAILED','REJECTED']]) {
    const result=await chargeTransparentCard(input,async()=>Response.json({success:true,data:{
      id:'card_abc',amount:9990,currency:'BRL',devMode:true,status:provider,
      cardToken:'dev_card_4242',metadata:{billingReference:input.reference},
    }}));
    assert.equal(result.status,local);
  }
});
