import test from 'node:test';
import assert from 'node:assert/strict';
import { readiness } from './health.mjs';

test('readiness checks both databases and fails closed on missing migrations', async () => {
  const now = Date.now();
  const ok = { prepare() { return { async all() { return { results:[] }; },
    async first() { return { completed_at:new Date(now).toISOString() }; } }; } };
  const failed = { prepare() { return { async all() { throw Error('missing table'); },
    async first() { throw Error('missing table'); } }; } };
  assert.equal((await readiness({ APP:ok, LINKS:ok })).status, 200);
  assert.equal((await readiness({ APP:ok })).status, 503);
  const response = await readiness({ APP:failed, LINKS:ok });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { status:'unavailable' });
  const stale = { prepare(sql) { return sql.includes('billing_scheduler_health')
    ? { async first() { return { completed_at:new Date(now - 21 * 60000).toISOString() }; } }
    : ok.prepare(sql); } };
  assert.equal((await readiness({ APP:stale, LINKS:ok }, now)).status, 503);
});
