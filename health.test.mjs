import test from 'node:test';
import assert from 'node:assert/strict';
import { readiness } from './health.mjs';

test('readiness checks both databases and fails closed on missing migrations', async () => {
  const ok = { prepare() { return { async all() { return { results:[] }; } }; } };
  const failed = { prepare() { return { async all() { throw Error('missing table'); } }; } };
  assert.equal((await readiness({ APP:ok, LINKS:ok })).status, 200);
  assert.equal((await readiness({ APP:ok })).status, 503);
  const response = await readiness({ APP:failed, LINKS:ok });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status:'unavailable' });
});
