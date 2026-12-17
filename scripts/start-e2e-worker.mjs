import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// A fresh local D1 state keeps browser tests independent of developer data.
const run = promisify(execFile);
const state = await mkdtemp(join(tmpdir(), 'kit-e2e-'));
const wrangler = resolve('node_modules/wrangler/bin/wrangler.js');
let server;
let stopping = false;
async function cleanup() {
  if (stopping) return;
  stopping = true;
  await rm(state, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  if (server && server.exitCode === null) server.kill(signal);
  else void cleanup().finally(() => process.exit(0));
});
try {
  for (const database of ['kitvolupai-links', 'kitvolupai-app']) {
    await run(process.execPath, [wrangler, 'd1', 'migrations', 'apply', database, '--local', '--persist-to', state], {
      env: { ...process.env, CI: 'true' }, maxBuffer: 8 * 1024 * 1024,
    });
  }
  server = spawn(process.execPath, [wrangler, 'dev', '--local', '--ip', '127.0.0.1', '--port', '4321', '--persist-to', state,
    '--var', 'AUTH_SECRET:local-e2e-secret-32-characters-minimum', '--var', 'ACCOUNT_EMAIL_ENABLED:false'], { stdio: 'inherit' });
  const code = await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.once('exit', code => resolve(code ?? 0));
  });
  await cleanup();
  process.exitCode = code;
} catch (error) {
  console.error(error.message);
  await cleanup();
  process.exitCode = 1;
}
