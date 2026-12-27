import { toolSeo } from './frontend/src/data/seo.mjs';
import { readBoundedText } from './request-body.mjs';

const toolEvents=new Set(['tool_open','tool_action','tool_saved','next_step']);
const pageEvents=new Set(['proposal_start','account_start','signup_complete','pro_view','plans_view','checkout_start','subscription_confirmed']);
export function validFunnelEvent(input) {
  if(!input || typeof input!=='object' || Array.isArray(input) ||
    Object.keys(input).some(key=>!['id','event','tool'].includes(key)) ||
    typeof input.id!=='string' || !/^[a-f0-9-]{36}$/.test(input.id)) return false;
  return toolEvents.has(input.event) ? Object.hasOwn(toolSeo,input.tool) :
    pageEvents.has(input.event) && input.tool==='';
}
export async function storeFunnelEvent(db,input,now=new Date().toISOString()) {
  if(!validFunnelEvent(input)) return false;
  await db.prepare('INSERT OR IGNORE INTO funnel_event_dedupe(event_id,created_at,event,tool) VALUES (?,?,?,?)')
    .bind(input.id,now,input.event,input.tool).run();
  return true;
}
export async function funnelMetricsApi(request,env,url,rateLimit) {
  const reply=(status)=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
  if(request.method!=='POST') return reply(405);
  if(!env.APP || request.headers.get('Origin')!==url.origin || request.headers.get('Content-Type')!=='application/json' ||
    request.headers.get('Sec-Fetch-Site')==='cross-site') return reply(403);
  try {
    if(!await rateLimit()) return reply(429);
    const input=JSON.parse(await readBoundedText(request,512));
    if(!await storeFunnelEvent(env.APP,input)) return reply(400);
    return reply(204);
  } catch {return reply(503);}
}
