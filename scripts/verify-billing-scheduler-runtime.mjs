import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { getPlatformProxy } from 'wrangler';
import worker from '../worker.mjs';

const root = await mkdtemp(join(tmpdir(), 'kit-scheduler-'));
let proxy;
try {
  execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'migrations', 'apply', 'kitvolupai-app', '--local', '--persist-to', root], { stdio: 'pipe', env: { ...process.env, CI: 'true' } });
  proxy = await getPlatformProxy({ configPath: resolve('wrangler.jsonc'), persist: { path: join(root, 'v3') }, remoteBindings: false, envFiles: [] });
  const scheduledTime = Date.parse('2026-12-17T12:01:00Z'), tasks = [];
  await worker.scheduled({ scheduledTime, cron: '* * * * *' }, proxy.env, { waitUntil(promise) { tasks.push(promise); } });
  await Promise.all(tasks);
  const row = await proxy.env.APP.prepare("SELECT * FROM billing_scheduler_health WHERE id='billing'").first();
  assert.equal(row.scheduled_at, new Date(scheduledTime).toISOString());
  assert.equal(row.processed, 0); assert.equal(row.review_required, 0);
  console.log('Worker scheduled handler and local D1 heartbeat verified.');
} finally {
  if (proxy) await proxy.dispose();
  if (dirname(resolve(root)) === resolve(tmpdir())) await rm(root, { recursive: true, force: true });
}
