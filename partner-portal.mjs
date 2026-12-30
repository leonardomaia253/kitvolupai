import {createAuth,verifiedSession} from './auth.mjs';
import {sealBillingCustomer} from './billing-card-vault.mjs';
import {validPix,pixFingerprint,recentFinanceSession,partnerPayoutReady} from './partner-finance.mjs';
import {readBoundedText} from './request-body.mjs';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
const codeOK=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
async function key(secret){
 if(!secret||secret.length<16)throw Error('secret');
 return crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
async function cookieValue(secret,code,stamp){
 const body=code+'.'+stamp,signature=encode(await crypto.subtle.sign('HMAC',await key(secret),new TextEncoder().encode(body)));
 return body+'.'+signature;
}
async function readReferral(request,secret){
 const value=request.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('kit_ref='))?.slice(8);
 if(!value)return null;
 const [code,stamp,sig,extra]=value.split('.');
 if(!codeOK(code)||!/^\d{13}$/.test(stamp||'')||!sig||extra||Date.now()-Number(stamp)>30*86400000||Number(stamp)>Date.now())return null;
 try{
  const bytes=Uint8Array.from(atob(sig.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
  if(!await crypto.subtle.verify('HMAC',await key(secret),bytes,new TextEncoder().encode(code+'.'+stamp)))return null;
  return {code,stamp:new Date(Number(stamp)).toISOString()};
 }catch{return null;}
}
async function session(request,env){
 try{return await verifiedSession(createAuth(env,request),env,request.headers);}catch{return null;}
}
function sameOrigin(request,url){
 return request.headers.get('Sec-Fetch-Site')!=='cross-site'&&request.headers.get('Origin')===url.origin;
}
export async function referralLanding(request,env,url,code){
 if(request.method!=='GET'||!codeOK(code)||!env.APP||!env.AUTH_SECRET)return new Response('Link indisponível.',{status:404});
 const p=await env.APP.prepare("SELECT id FROM partner WHERE referral_code=? AND beneficiary_verified_at IS NOT NULL AND terms_version='partners-v1' AND user_id IS NOT NULL").bind(code).first();
 if(!p)return new Response('Link indisponível.',{status:404});
 const existing=await readReferral(request,env.AUTH_SECRET);
 const headers=new Headers({'Location':url.origin+'/parceiros/indicacao/','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
 if(!existing)headers.set('Set-Cookie','kit_ref='+await cookieValue(env.AUTH_SECRET,code,Date.now())+'; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax');
 await env.APP.prepare("INSERT INTO partner_visit_daily(partner_id,day,visits) VALUES(?,date('now'),1) ON CONFLICT(partner_id,day) DO UPDATE SET visits=visits+1").bind(p.id).run();
 return new Response(null,{status:302,headers});
}
export async function partnerPortal(request,env,url){
 if(!env.APP||!env.AUTH_SECRET)return reply({error:'Serviço indisponível.'},503);
 const current=await session(request,env);
 if(!current?.user?.id||!current.user.emailVerified)return reply({error:'Entre com uma conta de e-mail verificado.'},401);
 const uid=current.user.id,email=current.user.email.toLowerCase();
 if(request.method==='GET'){
  const p=await env.APP.prepare("SELECT id,name,rate_bps,referral_code,beneficiary_verified_at,terms_version,automatic_payout_consent_at,automatic_payout_blocked_at FROM partner WHERE user_id=? AND lower(email)=?").bind(uid,email).first();
  const application=await env.APP.prepare("SELECT status,review_reason FROM partner_application WHERE user_id=?").bind(uid).first();
  const existing=await env.APP.prepare("SELECT id FROM partner WHERE lower(email)=? AND user_id IS NULL LIMIT 2").bind(email).all();
  if(!p)return reply({application,existing:existing.results.length===1});
  const [entries,payouts,visits,counts]=await Promise.all([
   env.APP.prepare("SELECT kind,cents,available_at,created_at FROM partner_entry WHERE partner_id=? ORDER BY created_at DESC LIMIT 100").bind(p.id).all(),
   env.APP.prepare("SELECT id,day,cents,status FROM partner_payout WHERE partner_id=? ORDER BY created_at DESC LIMIT 100").bind(p.id).all(),
   env.APP.prepare("SELECT COALESCE(SUM(visits),0) n FROM partner_visit_daily WHERE partner_id=?").bind(p.id).first(),
   env.APP.prepare("SELECT COUNT(*) n,COUNT(CASE WHEN EXISTS(SELECT 1 FROM partner_entry e JOIN billing_transition b ON b.operation_id=e.operation_id WHERE e.partner_id=a.partner_id AND e.kind='earn' AND b.organization_id=a.organization_id) THEN 1 END) converted FROM partner_attribution a WHERE partner_id=?").bind(p.id).first()
  ]);
  const balance=await env.APP.prepare("SELECT COALESCE(SUM(cents),0) total,COALESCE(SUM(CASE WHEN available_at<=? THEN cents ELSE 0 END),0) mature FROM partner_entry WHERE partner_id=?").bind(new Date().toISOString(),p.id).first();
  const committed=await env.APP.prepare("SELECT COALESCE(SUM(cents),0) n FROM partner_payout WHERE partner_id=? AND status!='failed'").bind(p.id).first();
  return reply({partner:{name:p.name,rateBps:p.rate_bps,code:p.referral_code,verified:Boolean(p.beneficiary_verified_at),termsAccepted:p.terms_version==='partners-v1',automatic:Boolean(p.automatic_payout_consent_at),automaticBlocked:Boolean(p.automatic_payout_blocked_at)},
   balance:{total:balance.total,available:Math.max(0,balance.mature-committed.n),pending:balance.total-balance.mature},entries:entries.results,payouts:payouts.results,visits:visits.n,referrals:counts.n,converted:counts.converted,
   payoutEnabled:partnerPayoutReady(env),automaticCap:Number(env.PARTNER_AUTO_PAYOUT_MAX_CENTS||100000)});
 }
 if(request.method!=='POST'||!sameOrigin(request,url)||!request.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'Origem ou método inválido.'},403);
 let input;try{input=JSON.parse(await readBoundedText(request,4096));}catch{return reply({error:'Dados inválidos.'},400);}
 const now=new Date().toISOString();
 try{
  if(input.action==='apply'){
   if(input.consent!==true||typeof input.name!=='string'||input.name.trim().length<3||input.name.length>120||
    typeof input.channel!=='string'||input.channel.trim().length<3||input.channel.length>300||!validPix(input.pixType,input.pixKey)||
    !recentFinanceSession(current))return reply({error:'Confira os dados e entre novamente para enviar a candidatura.'},400);
   if(await env.APP.prepare("SELECT id FROM partner WHERE lower(email)=? OR user_id=?").bind(email,uid).first())return reply({error:'Já existe um parceiro para esta conta.'},409);
   const prior=await env.APP.prepare("SELECT id,status FROM partner_application WHERE user_id=?").bind(uid).first();
   if(prior&&prior.status!=='rejected')return reply({error:'Já existe uma candidatura para esta conta.'},409);
   const id=prior?.id||crypto.randomUUID(),cipher=await sealBillingCustomer(env.BILLING_VAULT_KEY,id,'production',{key:input.pixKey});
   const hash=await pixFingerprint(env.BILLING_VAULT_KEY,input.pixType,input.pixKey);
   if(prior){
    const r=await env.APP.prepare("UPDATE OR IGNORE partner_application SET name=?,channel=?,pix_type=?,pix_cipher=?,pix_hash=?,email=?,status='pending',consent_at=?,reviewed_at=NULL,reviewed_by=NULL,review_reason=NULL WHERE id=? AND user_id=? AND status='rejected' AND NOT EXISTS(SELECT 1 FROM partner WHERE pix_hash=?)")
     .bind(input.name.trim(),input.channel.trim(),input.pixType,cipher,hash,email,now,id,uid,hash).run();
    return reply({ok:r.meta?.changes===1},r.meta?.changes===1?200:409);
   }
   const r=await env.APP.prepare("INSERT OR IGNORE INTO partner_application(id,user_id,name,channel,pix_type,pix_cipher,pix_hash,email,status,consent_at) SELECT ?,?,?,?,?,?,?,?,'pending',? WHERE NOT EXISTS(SELECT 1 FROM partner WHERE pix_hash=?)")
    .bind(id,uid,input.name.trim(),input.channel.trim(),input.pixType,cipher,hash,email,now,hash).run();
   return reply({ok:r.meta?.changes===1},r.meta?.changes===1?200:409);
  }
  if(input.action==='claim_existing'){
   const code=crypto.randomUUID().replaceAll('-','');
   const r=await env.APP.prepare("UPDATE partner SET user_id=?,referral_code=COALESCE(referral_code,?) WHERE id=(SELECT id FROM partner WHERE lower(email)=? AND user_id IS NULL LIMIT 1) AND (SELECT COUNT(*) FROM partner WHERE lower(email)=?)=1 AND NOT EXISTS(SELECT 1 FROM partner WHERE user_id=?)")
    .bind(uid,code,email,email,uid).run();
   return reply({ok:r.meta?.changes===1},r.meta?.changes===1?200:409);
  }
  if(input.action==='accept_terms'){
   if(input.version!=='partners-v1'||input.consent!==true||!recentFinanceSession(current))return reply({error:'Entre novamente e confirme as regras.'},400);
   const r=await env.APP.prepare("UPDATE partner SET terms_version='partners-v1',terms_accepted_at=? WHERE user_id=? AND lower(email)=? AND beneficiary_verified_at IS NOT NULL AND terms_version IS NULL")
    .bind(now,uid,email).run();
   return reply({ok:r.meta?.changes===1},r.meta?.changes===1?200:409);
  }
  if(input.action==='automatic_payout'){
   if(!recentFinanceSession(current)||typeof input.enabled!=='boolean'||input.confirmation!=='CONFIRMAR')
    return reply({error:'Entre novamente e confirme a alteração.'},409);
   if(input.enabled&&!partnerPayoutReady(env))return reply({error:'Repasses automáticos indisponíveis.'},409);
   const p=await env.APP.prepare("SELECT id,automatic_payout_blocked_at FROM partner WHERE user_id=? AND lower(email)=? AND beneficiary_verified_at IS NOT NULL AND terms_version='partners-v1'").bind(uid,email).first();
   if(!p)return reply({error:'Conclua a verificação e aceite as regras.'},409);
   if(input.enabled&&p.automatic_payout_blocked_at)return reply({error:'Repasse em revisão administrativa. Contate o suporte.'},409);
   const [changed]=await env.APP.batch([
    env.APP.prepare('UPDATE partner SET automatic_payout_consent_at=? WHERE id=?').bind(input.enabled?now:null,p.id),
    env.APP.prepare('INSERT INTO partner_automation_audit(partner_id,event,created_at) VALUES(?,?,?)').bind(p.id,input.enabled?'enabled':'disabled',now),
    ...(!input.enabled?[env.APP.prepare("UPDATE partner_payout SET status='failed',updated_at=? WHERE partner_id=? AND status='reserved' AND id IN (SELECT payout_id FROM partner_payout_approval WHERE requested_by='system:automatic')").bind(now,p.id)]:[])
   ]);
   return reply({ok:changed.meta?.changes===1});
  }
  return reply({error:'Ação inválida.'},400);
 }catch{return reply({error:'Não foi possível concluir. Atualize a página antes de tentar novamente.'},409);}
}
export async function partnerReferral(request,env,url){
 if(!env.APP||!env.AUTH_SECRET)return reply({error:'Indicação indisponível.'},503);
 const ref=await readReferral(request,env.AUTH_SECRET);
 if(!ref)return reply({error:'Nenhuma indicação válida neste navegador.'},404);
 const current=await session(request,env);
 if(!current?.user?.id||!current.user.emailVerified)return reply({error:'Entre na conta para vincular sua organização.'},401);
 if(request.method==='GET'){
  const rows=await env.APP.prepare("SELECT o.id,o.name FROM organization o JOIN member m ON m.organizationId=o.id WHERE m.userId=? AND m.role='owner' AND julianday(o.createdAt)>=julianday(?) AND NOT EXISTS(SELECT 1 FROM partner_attribution a WHERE a.organization_id=o.id)")
   .bind(current.user.id,ref.stamp).all();
  return reply({organizations:rows.results});
 }
 if(request.method!=='POST'||!sameOrigin(request,url)||!request.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'Origem inválida.'},403);
 let input;try{input=JSON.parse(await readBoundedText(request,1024));}catch{return reply({error:'Dados inválidos.'},400);}
 if(typeof input.organizationId!=='string'||input.organizationId.length>128||input.consent!==true)return reply({error:'Confirme a organização.'},400);
 const r=await env.APP.prepare("INSERT OR IGNORE INTO partner_attribution(organization_id,partner_id,rate_bps,created_at) SELECT o.id,p.id,p.rate_bps,? FROM organization o JOIN member m ON m.organizationId=o.id JOIN partner p ON p.referral_code=? WHERE o.id=? AND m.userId=? AND m.role='owner' AND julianday(o.createdAt)>=julianday(?) AND p.beneficiary_verified_at IS NOT NULL AND p.terms_version='partners-v1' AND p.user_id IS NOT NULL AND p.user_id!=? AND lower(p.email)!=lower(?)")
 .bind(new Date().toISOString(),ref.code,input.organizationId,current.user.id,ref.stamp,current.user.id,current.user.email).run();
 if(r.meta?.changes!==1)return reply({error:'Organização inelegível ou já vinculada.'},409);
 return Response.json({ok:true},{headers:{'Cache-Control':'no-store','Set-Cookie':'kit_ref=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'}});
}
