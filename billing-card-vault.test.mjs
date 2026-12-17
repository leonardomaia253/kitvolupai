import test from 'node:test';
import assert from 'node:assert/strict';
import { sealCardToken, openCardToken } from './billing-card-vault.mjs';

test('card tokens are encrypted and bound to organization and environment',async()=>{
  const secret=btoa('a'.repeat(32)), token='card_token_example';
  const sealed=await sealCardToken(secret,'org-a','sandbox',token);
  assert.ok(!sealed.includes(token));
  assert.equal(await openCardToken(secret,'org-a','sandbox',sealed),token);
  await assert.rejects(openCardToken(secret,'org-b','sandbox',sealed));
  await assert.rejects(openCardToken(secret,'org-a','production',sealed));
  await assert.rejects(sealCardToken('invalid','org-a','sandbox',token));
});
