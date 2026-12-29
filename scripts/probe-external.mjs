import { probeAvailability } from '../availability-monitor.mjs';
import { mkdir, appendFile } from 'node:fs/promises';
const observed = new Date().toISOString();
const timings = {};
const state = await probeAvailability(async (url, options) => {
  const start = performance.now();
  try { return await fetch(url, options); }
  finally { timings[new URL(url).pathname] = Math.round(performance.now()-start); }
});
const report = JSON.stringify({observed,state,headersMs:timings});
const dir = new URL('../release-evidence/',import.meta.url);
await mkdir(dir,{recursive:true});
await appendFile(new URL('availability-'+observed.slice(0,7)+'.jsonl',dir),report+'\n',{mode:0o600});
console.log(report);
if(state!=='ok') process.exitCode=1;
