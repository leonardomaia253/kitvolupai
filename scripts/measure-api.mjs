import {writeFileSync} from 'node:fs';
const rows=[];
for(let i=0;i<10;i++)for(const route of ['/api/ready','/api/pricing/catalog','/api/auth/get-session','/api/auth-config','/api/support','/api/admin/billing-mode','/api/workspace']){
const start=performance.now();
const r=await fetch('https://kit.volupai.com'+route,{signal:AbortSignal.timeout(15000)});
await r.arrayBuffer();
rows.push({route,status:r.status,ms:Math.round(performance.now()-start)});
}
writeFileSync(process.argv[2],JSON.stringify(rows));
for(const {route} of rows.slice(0,7))console.log(route,rows.filter(x=>x.route===route).map(x=>x.ms).sort((a,b)=>a-b).join(','));
