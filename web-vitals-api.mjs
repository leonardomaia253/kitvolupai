import { toolSeo } from './frontend/src/data/seo.mjs';
import { readBoundedText } from './request-body.mjs';

export const VITAL_BUCKETS = {
  LCP: [1000,1500,2000,2500,3000,4000,6000,10000,30000],
  CLS: [25,50,75,100,150,250,500,1000,5000],
  INP: [50,100,150,200,300,500,1000,2000,10000],
};
const pages = new Set(['home','catalog','account','plans','proposal','privacy','terms','admin']);
export function vitalRoute(route) {
  return typeof route==='string' && (pages.has(route) || Object.hasOwn(toolSeo,route));
}
export function vitalRows(input) {
  if (!input || typeof input!=='object' || Array.isArray(input) ||
      Object.keys(input).some(k=>!['route','metrics'].includes(k)) || !vitalRoute(input.route) ||
      !Array.isArray(input.metrics) || input.metrics.length<1 || input.metrics.length>3) return null;
  const rows=[],seen=new Set();
  for (const item of input.metrics) {
    if (!item || typeof item.name!=='string' || Object.keys(item).some(k=>!['name','value'].includes(k)) ||
        !Object.hasOwn(VITAL_BUCKETS,item.name) || seen.has(item.name) ||
        !Number.isFinite(item.value) || item.value<0) return null;
    const value=item.name==='CLS'?item.value*1000:item.value;
    const limits=VITAL_BUCKETS[item.name];
    const bucket=limits.find(n=>value<=n) ?? limits.at(-1)+1;
    seen.add(item.name); rows.push({route:input.route,metric:item.name,bucket});
  }
  return rows;
}
export async function webVitalsApi(request,env,url,rateLimit) {
  const reply=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
  if(request.method!=='POST') return reply(405);
  if(!env.APP || request.headers.get('Origin')!==url.origin ||
     request.headers.get('Content-Type')?.split(';')[0]!=='application/json' ||
     request.headers.get('Sec-Fetch-Site')==='cross-site') return reply(403);
  try {
    const rows=vitalRows(JSON.parse(await readBoundedText(request,512)));
    if(!rows) return reply(400);
    if(!await rateLimit()) return reply(429);
    const day=new Date().toISOString().slice(0,10);
    await env.APP.batch(rows.map(row=>env.APP.prepare(`INSERT INTO web_vital_histogram(day,route,metric,bucket,samples)
      VALUES(?,?,?,?,1) ON CONFLICT(day,route,metric,bucket) DO UPDATE SET samples=samples+1`)
      .bind(day,row.route,row.metric,row.bucket)));
    return reply(204);
  } catch {return reply(503);}
}
export function summarizeVitals(rows) {
  const groups=new Map();
  for(const row of rows) {
    const key=row.route+':'+row.metric;
    if(!groups.has(key)) groups.set(key,{route:row.route,metric:row.metric,count:0,buckets:[]});
    const group=groups.get(key); group.count+=Number(row.samples); group.buckets.push([Number(row.bucket),Number(row.samples)]);
  }
  return [...groups.values()].map(({route,metric,count,buckets})=>{
    let cumulative=0,p75=null;
    for(const [bucket,n] of buckets.sort((a,b)=>a[0]-b[0])) {
      cumulative+=n; if(cumulative>=Math.ceil(count*.75)){p75=metric==='CLS'?bucket/1000:bucket;break;}
    }
    return {route,metric,count,p75};
  });
}
