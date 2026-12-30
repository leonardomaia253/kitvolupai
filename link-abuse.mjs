import {createAuth,verifiedSession} from './auth.mjs';
import {readBoundedText} from './request-body.mjs';
const reply=(d,s=200)=>Response.json(d,{status:s,headers:{'Cache-Control':'no-store'}});
export function publicLinkTarget(value,origin){
 try{
  const u=new URL(value),h=u.hostname.toLowerCase().replace(/\.$/,'');
  if(u.protocol!=='https:'||u.username||u.password||u.port||!h.includes('.')||/^[\d.]+$/.test(h)||h.includes(':')||
   /\.(localhost|local|internal|test|invalid|example)$/.test(h)||h===new URL(origin).hostname||h.endsWith('.'+new URL(origin).hostname))return null;
  return u;
 }catch{return null;}
}
export async function reportLink(request,env,url,limit){
 if(request.method!=='POST'||request.headers.get('Origin')!==url.origin||request.headers.get('Sec-Fetch-Site')==='cross-site')return reply({error:'Origem inválida.'},403);
 if(!env.LINKS||!await limit())return reply({error:'Limite atingido.'},429);
 let data;try{data=JSON.parse(await readBoundedText(request,256));}catch{return reply({error:'Dados inválidos.'},400);}
 if(!/^[a-f0-9]{20}$/.test(data.code||''))return reply({error:'Link inválido.'},400);
 await env.LINKS.prepare(`INSERT INTO link_abuse_report(code,reports,last_reported_at)
  SELECT code,1,? FROM short_links WHERE code=? AND disabled_at IS NULL
  ON CONFLICT(code) DO UPDATE SET reports=reports+1,last_reported_at=excluded.last_reported_at,reviewed_at=NULL`)
 .bind(new Date().toISOString(),data.code).run();
 return reply({ok:true});
}
export async function moderateLinks(request,env,url){
 let s;try{s=await verifiedSession(createAuth(env,request),env,request.headers);}catch{}
 if(!s?.user?.emailVerified||s.user.email.toLowerCase()!==env.PLATFORM_ADMIN_EMAIL?.toLowerCase())return reply({error:'Acesso negado.'},403);
 if(request.method==='GET')return reply({reports:(await env.LINKS.prepare(`SELECT r.code,r.reports,r.last_reported_at,l.url,l.disabled_at
  FROM link_abuse_report r JOIN short_links l ON l.code=r.code WHERE r.reviewed_at IS NULL ORDER BY r.last_reported_at DESC LIMIT 100`).all()).results});
 if(request.method!=='POST'||request.headers.get('Origin')!==url.origin)return reply({error:'Origem inválida.'},403);
 let b;try{b=JSON.parse(await readBoundedText(request,512));}catch{return reply({error:'Dados inválidos.'},400);}
 if(!/^[a-f0-9]{20}$/.test(b.code||'')||!['disable','dismiss'].includes(b.action)||b.confirmation!==b.action+' '+b.code)return reply({error:'Confirmação inválida.'},400);
 const now=new Date().toISOString();
 await env.LINKS.batch([
  ...(b.action==='disable'?[env.LINKS.prepare('UPDATE short_links SET disabled_at=? WHERE code=?').bind(now,b.code)]:[]),
  env.LINKS.prepare('UPDATE link_abuse_report SET reviewed_at=? WHERE code=?').bind(now,b.code)
 ]);
 return reply({ok:true});
}
