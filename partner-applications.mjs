import {createAuth,verifiedSession} from './auth.mjs';
import {recentFinanceSession} from './partner-finance.mjs';
import {readBoundedText} from './request-body.mjs';
const reply=(d,status=200)=>Response.json(d,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
export async function partnerApplications(request,env,url){
 if(!env.APP||!env.AUTH_SECRET||!env.PLATFORM_ADMIN_EMAIL)return reply({error:'Indisponível.'},503);
 let s;try{s=await verifiedSession(createAuth(env,request),env,request.headers);}catch{}
 if(!s?.user?.emailVerified||s.user.email.toLowerCase()!==env.PLATFORM_ADMIN_EMAIL.toLowerCase())return reply({error:'Acesso restrito.'},403);
 if(request.method==='GET'){
  const rows=await env.APP.prepare("SELECT id,name,channel,email,consent_at,status FROM partner_application WHERE status='pending' ORDER BY consent_at LIMIT 100").all();
  return reply({applications:rows.results});
 }
 if(request.method!=='POST'||request.headers.get('Origin')!==url.origin||request.headers.get('Sec-Fetch-Site')==='cross-site'||
 !request.headers.get('Content-Type')?.startsWith('application/json')||!recentFinanceSession(s)||!env.PLATFORM_ADMIN_TOKEN)return reply({error:'Entre novamente e confirme a operação.'},403);
 const digest=async v=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));
 const [a,b]=await Promise.all([digest(request.headers.get('X-Platform-Admin-Token')||''),digest(env.PLATFORM_ADMIN_TOKEN)]);
 if(a.reduce((n,x,i)=>n|(x^b[i]),0))return reply({error:'Chave operacional inválida.'},401);
 let input;try{input=JSON.parse(await readBoundedText(request,2048));}catch{return reply({error:'Dados inválidos.'},400);}
 if(typeof input.id!=='string'||!/^[a-f0-9-]{36}$/.test(input.id))return reply({error:'ID inválido.'},400);
 const now=new Date().toISOString();
 try{
  if(input.action==='approve'){
   if(!Number.isInteger(input.rateBps)||input.rateBps<0||input.rateBps>10000||input.confirmation!=='APROVAR '+input.id)return reply({error:'Informe a comissão e confirme.'},400);
   const code=crypto.randomUUID().replaceAll('-','');
   const [insert]=await env.APP.batch([
    env.APP.prepare("INSERT OR IGNORE INTO partner(id,name,rate_bps,pix_type,pix_cipher,pix_hash,created_at,email,user_id,referral_code) SELECT id,name,?,pix_type,pix_cipher,pix_hash,?,email,user_id,? FROM partner_application WHERE id=? AND status='pending' AND EXISTS(SELECT 1 FROM user u WHERE u.id=partner_application.user_id AND u.emailVerified=1 AND lower(u.email)=lower(partner_application.email))")
     .bind(input.rateBps,now,code,input.id),
    env.APP.prepare("UPDATE partner_application SET status='approved',reviewed_at=?,reviewed_by=?,pix_cipher='' WHERE id=? AND status='pending' AND EXISTS(SELECT 1 FROM partner p WHERE p.id=partner_application.id)")
     .bind(now,s.user.id,input.id)
   ]);
   return reply({ok:insert.meta?.changes===1},insert.meta?.changes===1?200:409);
  }
  if(input.action==='reject'){
   if(typeof input.reason!=='string'||input.reason.trim().length<5||input.reason.length>300||input.confirmation!=='RECUSAR '+input.id)return reply({error:'Informe o motivo e confirme.'},400);
   const r=await env.APP.prepare("UPDATE partner_application SET status='rejected',reviewed_at=?,reviewed_by=?,review_reason=?,pix_cipher='' WHERE id=? AND status='pending'")
    .bind(now,s.user.id,input.reason.trim(),input.id).run();
   return reply({ok:r.meta?.changes===1},r.meta?.changes===1?200:409);
  }
  return reply({error:'Ação inválida.'},400);
 }catch{return reply({error:'Operação não concluída. Atualize a lista.'},409);}
}
