import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';

const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error('Execute este script por meio do pnpm.');
const deploy = process.argv.includes('--deploy');
if (!process.env.E2E_PORT && !process.env.E2E_WORKER_URL) {
  const server = createServer();
  await new Promise((resolve,reject) => { server.once('error',reject); server.listen(0,'127.0.0.1',resolve); });
  process.env.E2E_PORT = String(server.address().port);
  await new Promise((resolve,reject) => server.close(error => error ? reject(error) : resolve()));
}
function run(command, args) {
  console.log(`\n> ${command} ${args.join(' ')}`);
  const result = spawnSync(command,args,{stdio:'inherit',env:process.env});
  if (result.error || result.status !== 0) process.exit(result.status || 1);
}
const runPnpm = (...args) => run(process.execPath,[pnpm,...args]);
const runNode = script => run(process.execPath,[script]);

runPnpm('audit','--prod','--audit-level','high');
runPnpm('test');
runNode('scripts/verify-billing-load.mjs');
runNode('scripts/verify-recovery.mjs');
runNode('scripts/verify-tenant-isolation.mjs');
runPnpm('build');
runPnpm('exec','playwright','test','--workers=2');

if (deploy) {
  runNode('scripts/capture-recovery-points.mjs');
  for (const name of ['kitvolupai-app','kitvolupai-links'])
    runPnpm('exec','wrangler','d1','migrations','apply',name,'--remote');
  runPnpm('exec','wrangler','deploy');
  runPnpm('exec','wrangler','deploy','--config','wrangler.monitor.jsonc');
  for (const path of ['/api/ready','/ferramentas/']) {
    const response = await fetch('https://kit.volupai.com'+path,{signal:AbortSignal.timeout(30000)});
    if (!response.ok || (path==='/api/ready' && (await response.json()).status!=='ok'))
      throw new Error('Verificação pós-publicação falhou: '+path);
  }
  console.log('Publicação e verificações públicas concluídas.');
} else console.log('Verificações locais concluídas. Nenhuma publicação executada.');
