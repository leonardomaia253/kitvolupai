import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Read-only Cloudflare Time Travel bookmarks, captured before migrations.
// No restore is performed. Keep the output in a restricted CI artifact.
const databases = ['kitvolupai-app', 'kitvolupai-links'];
const points = {};
for (const database of databases) {
  const output = execFileSync(process.execPath, [
    resolve('node_modules/wrangler/bin/wrangler.js'), 'd1', 'time-travel', 'info', database, '--json',
  ], { encoding:'utf8', env:{ ...process.env, WRANGLER_HIDE_BANNER:'true' }, stdio:['ignore','pipe','pipe'] });
  const { bookmark } = JSON.parse(output);
  if (typeof bookmark !== 'string' || !/^[a-f0-9-]{40,160}$/i.test(bookmark))
    throw new Error('Bookmark inválido para ' + database);
  points[database] = bookmark;
}
await mkdir('release-evidence', { recursive:true });
const capturedAt=new Date().toISOString();
const report=JSON.stringify({ capturedAt, points }, null, 2);
await writeFile('release-evidence/d1-'+capturedAt.replaceAll(':','-')+'.json',report,{mode:0o600,flag:'wx'});
await writeFile('release-evidence/d1-recovery-points.json',report,{mode:0o600});
console.log('Pontos de recuperação registrados para os dois bancos.');
