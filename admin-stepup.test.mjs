import test from 'node:test';
import assert from 'node:assert/strict';
import {totp,hasAdminStepup} from './admin-stepup.mjs';
import {publicLinkTarget} from './link-abuse.mjs';
test('TOTP follows RFC 6238 SHA-1 and missing sessions fail closed',async()=>{
 const secret=btoa('12345678901234567890');
 assert.equal(await totp(secret,Math.floor(59/30)),'287082');
 assert.equal(await hasAdminStepup(new Request('https://example.com'),{}),false);
});
test('short links reject local, credentialed and recursive destinations',()=>{
 const origin='https://kit.volupai.com';
 for(const url of ['http://example.org','https://127.0.0.1','https://localhost','https://a.internal','https://user:pass@example.org','https://kit.volupai.com/r/x'])
  assert.equal(publicLinkTarget(url,origin),null,url);
 assert.equal(publicLinkTarget('https://example.org/path',origin).hostname,'example.org');
});
