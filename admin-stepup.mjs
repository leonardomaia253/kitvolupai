import {createAuth,verifiedSession} from './auth.mjs';
import {sealBillingCustomer,openBillingCustomer} from './billing-card-vault.mjs';
import {financeApprover,recentFinanceSession} from './partner-finance.mjs';
import {readBoundedText} from './request-body.mjs';
const enc=new TextEncoder(),reply=(d,s=200,headers={})=>Response.json(d,{status:s,headers:{'Cache-Control':'no-store','Vary':'Cookie',...headers}});
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const base32=b=>{const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits=0,v=0,out='';for(const x of b){v=(v<<8)|x;bits+=8;while(bits>=5){bits-=5;out+=alphabet[(v>>>bits)&31];}}if(bits)out+=alphabet[(v<<(5-bits))&31];return out;};
async function mac(secret,value,hash='SHA-256'){
 const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash},false,['sign']);
 return new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode(value)));
}
export async function totp(secret,counter){
 const raw=Uint8Array.from(atob(secret),c=>c.charCodeAt(0));
 const key=await crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-1'},false,['sign']);
 const msg=new Uint8Array(8);new DataView(msg.buffer).setBigUint64(0,BigInt(counter));
 const h=new Uint8Array(await crypto.subtle.sign('HMAC',key,msg)),o=h[19]&15;
 return String((((h[o]&127)<<24)|(h[o+1]<<16)|(h[o+2]<<8)|h[o+3])%1000000).padStart(6,'0');
}
async function equalSecret(a,b){
 const [x,y]=await Promise.all([mac('stepup-comparison',String(a||'')),mac('stepup-comparison',String(b||''))]);
 return x.reduce((n,v,i)=>n|(v^y[i]),0)===0;
}
async function adminSession(request,env){
 if(!env.APP||!env.AUTH_SECRET||!env.PLATFORM_ADMIN_EMAIL)return null;
 try{const s=await verifiedSession(createAuth(env,request),env,request.headers);
  const email=s?.user?.email?.toLowerCase();
  return s?.user?.emailVerified&&email&&(email===env.PLATFORM_ADMIN_EMAIL.toLowerCase()||financeApprover(env,email))?s:null;
 }catch{return null;}
}
export async function hasAdminStepup(request,env){
 const s=await adminSession(request,env);if(!s?.session?.id)return false;
 const cookie=request.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('kit_admin_step='))?.slice(15);
 if(!cookie)return false;
 const [expiry,sig,extra]=cookie.split('.');if(extra||!/^\d{13}$/.test(expiry||'')||Number(expiry)<=Date.now()||Number(expiry)>Date.now()+600000)return false;
 const expected=b64(await mac(env.AUTH_SECRET,JSON.stringify([s.user.id,s.session.id,expiry])));
 return typeof sig==='string'&&sig.length===expected.length&&[...sig].reduce((n,c,i)=>n|(c.charCodeAt(0)^expected.charCodeAt(i)),0)===0;
}
export async function adminStepup(request,env,url){
 const s=await adminSession(request,env);
 if(!s?.session?.id)return reply({error:'Entre com uma conta administrativa.'},401);
 if(request.method==='GET')return reply({verified:await hasAdminStepup(request,env)});
 if(request.method!=='POST'||request.headers.get('Origin')!==url.origin||request.headers.get('Sec-Fetch-Site')==='cross-site'||!request.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'Origem inválida.'},403);
 let body;try{body=JSON.parse(await readBoundedText(request,1024));}catch{return reply({error:'Dados inválidos.'},400);}
 if(!env.BILLING_VAULT_KEY)return reply({error:'Cofre administrativo indisponível.'},503);
 const uid=s.user.id,now=Date.now();
 if(body.action==='enroll'){
  if(!recentFinanceSession(s)||!env.PLATFORM_ADMIN_TOKEN||!await equalSecret(body.token,env.PLATFORM_ADMIN_TOKEN)||s.user.email.toLowerCase()!==env.PLATFORM_ADMIN_EMAIL.toLowerCase())return reply({error:'Entre novamente e informe a chave operacional.'},403);
  const raw=crypto.getRandomValues(new Uint8Array(20)),secret=btoa(String.fromCharCode(...raw));
  const cipher=await sealBillingCustomer(env.BILLING_VAULT_KEY,uid,'production',{secret});
  const r=await env.APP.prepare('INSERT OR IGNORE INTO admin_mfa(user_id,secret_cipher,created_at) VALUES(?,?,?)').bind(uid,cipher,new Date(now).toISOString()).run();
  if(r.meta?.changes!==1)return reply({error:'Autenticador já cadastrado. Use seu código.'},409);
  return reply({secret:base32(raw)});
 }
 if(body.action!=='verify'||!/^\d{6}$/.test(body.code||''))return reply({error:'Código inválido.'},400);
 const bucket=Math.floor(now/300000)*300000;
 const attempt=await env.APP.prepare(`INSERT INTO admin_stepup_attempt(user_id,window_start,attempts) VALUES(?,?,1)
  ON CONFLICT(user_id) DO UPDATE SET attempts=CASE WHEN window_start!=excluded.window_start THEN 1 ELSE attempts+1 END,
  window_start=excluded.window_start RETURNING attempts`).bind(uid,bucket).first();
 if(attempt.attempts>5)return reply({error:'Muitas tentativas. Aguarde cinco minutos.'},429);
 const row=await env.APP.prepare('SELECT secret_cipher FROM admin_mfa WHERE user_id=?').bind(uid).first();
 if(!row)return reply({error:'Cadastre o autenticador primeiro.'},409);
 const {secret}=await openBillingCustomer(env.BILLING_VAULT_KEY,uid,'production',row.secret_cipher);
 let counter=-1;
 for(const c of [Math.floor(now/30000),Math.floor(now/30000)-1,Math.floor(now/30000)+1])if(await totp(secret,c)===body.code){counter=c;break;}
 if(counter<0)return reply({error:'Código inválido.'},403);
 const used=await env.APP.prepare('UPDATE admin_stepup_attempt SET last_counter=? WHERE user_id=? AND last_counter<?').bind(counter,uid,counter).run();
 if(used.meta?.changes!==1)return reply({error:'Código já utilizado. Aguarde o próximo.'},409);
 await env.APP.prepare('UPDATE admin_mfa SET confirmed_at=COALESCE(confirmed_at,?) WHERE user_id=?').bind(new Date(now).toISOString(),uid).run();
 const expiry=String(now+600000),sig=b64(await mac(env.AUTH_SECRET,JSON.stringify([uid,s.session.id,expiry])));
 return reply({ok:true},200,{'Set-Cookie':'kit_admin_step='+expiry+'.'+sig+'; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Strict'});
}
