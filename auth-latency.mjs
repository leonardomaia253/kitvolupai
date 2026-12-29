const verified=new WeakSet();
export function markVerified(headers){verified.add(headers);}
const segments=new Set('api workspace data tools usage documents links proposals proposta materials integrations google microsoft hubspot pipedrive calendar availability events crm deals contacts qualification connect disconnect callback admin refunds billing-mode support ai meeting-summary message-draft billing transparent submit config reconcile cancel pricing approvals decision play audit seo pagespeed cnpj legal accept auth get-session organization list set-active passkey sign-out update-user change-password list-sessions revoke-session'.split(' '));
export function label(request){
 const parts=new URL(request.url).pathname.split('/').filter(Boolean);
 return request.method+' /'+parts.slice(0,6).map(x=>segments.has(x)?x:'*').join('/');
}
export async function timed(request,env,ctx,handler){
 const start=Date.now();
 const response=await handler(request,env);
 if(ctx?.waitUntil && env.APP && (verified.has(request.headers) ||
   (new URL(request.url).pathname==='/api/auth/get-session' && response.ok && request.headers.has('Cookie')))){
   const ms=Date.now()-start;
   const session=verified.has(request.headers)?null:response.clone();
   const bucket=[10,25,50,75,100,150,200,300,400,500,750,1000,1500,2000,3000,5000,10000,30000].find(x=>ms<=x)??-1;
   ctx.waitUntil(Promise.resolve().then(async()=>{
    if(session && !(await session.json())?.user?.id) return;
    return env.APP.prepare(`INSERT INTO auth_latency(day,route,status,bucket,samples)
    VALUES(?,?,?,?,1) ON CONFLICT(day,route,status,bucket) DO UPDATE SET samples=samples+1`)
    .bind(new Date(start).toISOString().slice(0,10),label(request),response.status,bucket).run();
   }).catch(()=>console.warn('Latency metric unavailable')));
 }
 return response;
}
export async function summary(db){
 const rows=(await db.prepare("SELECT route,bucket,SUM(samples) n,SUM(CASE WHEN status>=500 THEN samples ELSE 0 END) errors FROM auth_latency WHERE day>=date('now','-6 days') GROUP BY route,bucket ORDER BY route,bucket=-1,bucket").all()).results;
 const groups=new Map();
 for(const r of rows){if(!groups.has(r.route))groups.set(r.route,[]);groups.get(r.route).push(r);}
 return [...groups].map(([route,items])=>{
   const n=items.reduce((s,r)=>s+r.n,0);
   function percentile(p){let k=Math.ceil(n*p);return items.find(r=>(k-=r.n)<=0).bucket;}
   return {route,n,errors:items.reduce((s,r)=>s+r.errors,0),p50:percentile(.5),p95:percentile(.95),p99:percentile(.99)};
 });
}
