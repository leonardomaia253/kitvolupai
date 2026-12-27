import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// A fresh local D1 state keeps browser tests independent of developer data.
const run = promisify(execFile);
const state = await mkdtemp(join(tmpdir(), 'kit-e2e-'));
const config = resolve('.e2e-wrangler-' + randomUUID() + '.jsonc');
const wrangler = resolve('node_modules/wrangler/bin/wrangler.js');
const port = process.env.E2E_PORT || '4321';
if (!/^\d{1,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535) throw new Error('E2E_PORT inválida.');
let server;
let stopping = false;
async function cleanup() {
  if (stopping) return;
  stopping = true;
  await rm(state, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await rm(config, { force: true });
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  if (server && server.exitCode === null) server.kill(signal);
  else void cleanup().finally(() => process.exit(0));
});
try {
  // Browser tests must start independently of remote AI and email bindings.
  const localConfig = JSON.parse(await readFile('wrangler.jsonc', 'utf8'));
  delete localConfig.ai;
  delete localConfig.send_email;
  await writeFile(config, JSON.stringify(localConfig));
  for (const database of ['kitvolupai-links', 'kitvolupai-app']) {
    await run(process.execPath, [wrangler, 'd1', 'migrations', 'apply', database, '--config', config, '--local', '--persist-to', state], {
      env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' }, maxBuffer: 8 * 1024 * 1024,
    });
  }
  server = spawn(process.execPath, [wrangler, 'dev', '--config', config, '--local', '--ip', '127.0.0.1', '--port', port, '--persist-to', state,
    '--var', 'AUTH_SECRET:local-e2e-secret-32-characters-minimum', '--var', 'ACCOUNT_EMAIL_ENABLED:false'], { stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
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
