import {verifiedSession,createAuth} from './auth.mjs';
import {sealBillingCustomer,openBillingCustomer} from './billing-card-vault.mjs';
import {readBoundedText} from './request-body.mjs';

const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
export const localDay=(date=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
export const validEmail=x=>typeof x==='string'&&x.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(x);
export function validPix(type,key){
 if(typeof key!=='string'||key.length>254)return false;
 return type==='CPF'?/^\d{11}$/.test(key):type==='CNPJ'?/^\d{14}$/.test(key):
 type==='EMAIL'?/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key):
 type==='PHONE'?/^\+55\d{10,11}$/.test(key):type==='RANDOM'?/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key):false;
}
async function pixFingerprint(secret,type,key){
 if(!secret)throw Error('vault_unavailable');
 const enc=new TextEncoder(),k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=await crypto.subtle.sign('HMAC',k,enc.encode(type+':'+(type==='EMAIL'?key.toLowerCase():key)));
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
}
export async function reservePayout(db,partnerId,cents,day=localDay()){
 if(!validId(partnerId)||!Number.isSafeInteger(cents)||cents<10000||cents>100000000||!/^\d{4}-\d\d-\d\d$/.test(day))return null;
 const id='kit_partner_'+crypto.randomUUID(),now=new Date().toISOString();
 const r=await db.prepare(`INSERT OR IGNORE INTO partner_payout(id,partner_id,day,cents,fee,status,created_at,updated_at)
 SELECT ?,id,?,?,80,'reserved',?,? FROM partner WHERE id=?
 AND COALESCE((SELECT SUM(cents) FROM partner_entry WHERE partner_id=partner.id AND available_at<=?),0)
 -COALESCE((SELECT SUM(cents) FROM partner_payout WHERE partner_id=partner.id AND status!='failed'),0)>=?
 AND NOT EXISTS(SELECT 1 FROM partner_entry e JOIN transparent_payment_incident i ON i.operation_id=e.operation_id
 WHERE e.partner_id=partner.id AND i.status='disputed' AND i.dev_mode=0)`)
 .bind(id,day,cents,now,now,partnerId,now,cents).run();
 return r.meta?.changes===1?id:null;
}
export async function financialSummary(db){
 const [history,partners,payouts,current,cancellations,snapshots,costs]=await Promise.all([
 db.prepare(`SELECT substr(recorded_at,1,7) month,
 SUM(CASE WHEN amount_delta_brl_cents>0 THEN amount_delta_brl_cents ELSE 0 END) revenue,
 -SUM(CASE WHEN amount_delta_brl_cents<0 THEN amount_delta_brl_cents ELSE 0 END) refunds
 FROM billing_transition WHERE dev_mode=0 AND recorded_at>=date('now','start of month','-11 months')
 GROUP BY month ORDER BY month`).all(),
 db.prepare(`SELECT p.id,p.name,p.rate_bps,COALESCE(SUM(e.cents),0) commission,
 COALESCE(SUM(CASE WHEN e.available_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN e.cents ELSE 0 END),0) matured
 FROM partner p LEFT JOIN partner_entry e ON e.partner_id=p.id GROUP BY p.id`).all(),
 db.prepare("SELECT id,partner_id,day,cents,fee,status FROM partner_payout ORDER BY created_at DESC LIMIT 100").all(),
 db.prepare(`SELECT COUNT(CASE WHEN status='past_due' THEN 1 END) past_due,
 COUNT(CASE WHEN status IN ('active','past_due') THEN 1 END) subscribers,
 COALESCE(SUM(CASE WHEN status='active' THEN CASE cycle WHEN 'MONTHLY' THEN amount WHEN 'YEARLY' THEN amount/12 WHEN 'WEEKLY' THEN amount*52/12 ELSE 0 END ELSE 0 END),0) mrr
 FROM abacate_subscription WHERE dev_mode=0`).first(),
 db.prepare(`SELECT substr(canceled_at,1,7) month,COUNT(*) count FROM abacate_subscription
 WHERE dev_mode=0 AND canceled_at>=date('now','start of month','-11 months') GROUP BY month ORDER BY month`).all(),
 db.prepare(`WITH RECURSIVE months(d) AS (
 SELECT date('now','start of month','-11 months') UNION ALL SELECT date(d,'+1 month') FROM months WHERE d<date('now','start of month')
 ) SELECT substr(d,1,7) month,
 COALESCE(SUM(CASE WHEN s.created_at<date(d,'+1 month') AND (s.canceled_at IS NULL OR s.canceled_at>=date(d,'+1 month'))
 THEN CASE s.cycle WHEN 'MONTHLY' THEN s.amount WHEN 'YEARLY' THEN s.amount/12 WHEN 'WEEKLY' THEN s.amount*52/12 ELSE 0 END ELSE 0 END),0) mrr,
 COUNT(CASE WHEN s.created_at<d AND (s.canceled_at IS NULL OR s.canceled_at>=d) THEN 1 END) opening
 FROM months LEFT JOIN abacate_subscription s ON s.dev_mode=0 AND s.status IN ('active','past_due','cancelled')
 GROUP BY d ORDER BY d`).all(),
 db.prepare(`SELECT month,SUM(commission) commission,SUM(fee) fee FROM (
 SELECT substr(created_at,1,7) month,SUM(cents) commission,0 fee FROM partner_entry GROUP BY month
 UNION ALL SELECT substr(updated_at,1,7) month,0 commission,SUM(fee) fee FROM partner_payout WHERE status='complete' GROUP BY month
 ) GROUP BY month`).all()
 ]);
 const fees=await db.prepare("SELECT COALESCE(SUM(fee),0) fees,COALESCE(SUM(cents),0) paid FROM partner_payout WHERE status='complete'").first();
 const pending=await db.prepare("SELECT partner_id,COALESCE(SUM(cents),0) committed FROM partner_payout WHERE status!='failed' GROUP BY partner_id").all();
 const months=Array.from({length:12},(_,i)=>{const d=new Date();return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-11+i,1)).toISOString().slice(0,7)});
 let previous=null;
 const series=months.map(month=>{
  const row=history.results.find(r=>r.month===month)||{revenue:0,refunds:0};
  const growth=previous>0?(row.revenue-previous)/previous*100:null;
  previous=row.revenue;
  const snapshot=snapshots.results.find(r=>r.month===month),cancelled=cancellations.results.find(r=>r.month===month)?.count||0;
  const cost=costs.results.find(r=>r.month===month);
  return {month,revenue:row.revenue,refunds:row.refunds,growth,net:row.revenue-row.refunds-(cost?.commission||0)-(cost?.fee||0),commission:cost?.commission||0,cancellations:cancelled,arr:snapshot?.mrr*12||0,
    churn:snapshot?.opening?100*cancelled/snapshot.opening:null};
 });
 return {history:series,partners:partners.results.map(p=>({...p,available:Math.max(0,p.matured-(pending.results.find(x=>x.partner_id===p.id)?.committed||0))})),payouts:payouts.results,current:{...current,arr:current.mrr*12},fees,
 payoutEnabled:false};
}
async function provider(env,path,options={}){
 const r=await fetch('https://api.abacatepay.com/v2'+path,{...options,headers:{Authorization:'Bearer '+env.ABACATEPAY_API_KEY,'Content-Type':'application/json'},signal:AbortSignal.timeout(12000)});
 const data=await r.json(); if(!r.ok||!data.success||!data.data)throw Error('provider'); return data.data;
}
async function recordResult(db,id,result){
 const row=await db.prepare('SELECT cents,fee FROM partner_payout WHERE id=?').bind(id).first();
 if(!row||result.externalId!==id||result.devMode!==false||result.amount!==row.cents+row.fee||
 !/^tran_[A-Za-z0-9]+$/.test(result.id||'')||result.platformFee!==row.fee||!['COMPLETE','FAILED'].includes(result.status))throw Error('provider_mismatch');
 const status=result.status==='COMPLETE'?'complete':'failed';
 await db.prepare("UPDATE partner_payout SET status=?,provider_id=?,updated_at=? WHERE id=? AND status IN ('submitted','unknown','complete') AND status!=? AND (provider_id IS NULL OR provider_id=?)")
 .bind(status,result.id,new Date().toISOString(),id,status,result.id).run();
}
// A timeout never causes a second transfer. Only query the original externalId.
export async function reconcilePartnerPayouts(env){
 if(!env.APP||!env.ABACATEPAY_API_KEY)return;
 await env.APP.prepare("UPDATE partner_payout SET status='failed',updated_at=? WHERE status='reserved' AND created_at<?")
 .bind(new Date().toISOString(),new Date(Date.now()-15*60000).toISOString()).run();
 const rows=await env.APP.prepare("SELECT id FROM partner_payout WHERE status IN ('submitted','unknown') OR (status='complete' AND created_at>?) ORDER BY CASE WHEN status='complete' THEN 1 ELSE 0 END,random() LIMIT 25")
 .bind(new Date(Date.now()-7*86400000).toISOString()).all();
 for(const row of rows.results){
  try{await recordResult(env.APP,row.id,await provider(env,'/pix/get?externalId='+encodeURIComponent(row.id)));}catch{/* Preserve the reservation for review. */}
 }
}
export async function partnerFinance(request,env,url){
 if(!env.APP||!env.AUTH_SECRET||!env.PLATFORM_ADMIN_EMAIL)return reply({error:'Indisponível.'},503);
 if(request.headers.get('Sec-Fetch-Site')==='cross-site'||(request.headers.has('Origin')&&request.headers.get('Origin')!==url.origin))return reply({error:'Origem inválida.'},403);
 let session;try{session=await verifiedSession(createAuth(env,request),env,request.headers);}catch{}
 if(!session?.user?.emailVerified)return reply({error:'Entre na conta administrativa.'},401);
 if(session.user.email?.toLowerCase()!==env.PLATFORM_ADMIN_EMAIL.toLowerCase())return reply({error:'Acesso negado.'},403);
 if(request.method==='GET')return reply({...await financialSummary(env.APP),payoutEnabled:env.PARTNER_PAYOUT_ENABLED==='true'&&Boolean(env.ABACATEPAY_API_KEY&&env.BILLING_VAULT_KEY)});
 if(request.method!=='POST')return reply({error:'Método inválido.'},405);
 // Every financial mutation requires the operational secret in addition to the admin session.
 const supplied=request.headers.get('X-Platform-Admin-Token')||'';
 const digest=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
 const [a,b]=await Promise.all([digest(supplied),digest(env.PLATFORM_ADMIN_TOKEN||'')]);
 if(!env.PLATFORM_ADMIN_TOKEN||a.reduce((v,x,i)=>v|(x^b[i]),0))return reply({error:'Chave operacional inválida.'},401);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'JSON obrigatório.'},415);
 let input;try{input=JSON.parse(await readBoundedText(request,2048));}catch{return reply({error:'Dados inválidos.'},400);}
 const now=new Date().toISOString();
 try{
 if(input.action==='create'){
  if(typeof input.name!=='string'||!input.name.trim()||input.name.length>120||!validEmail(input.email)||!Number.isInteger(input.rateBps)||input.rateBps<0||input.rateBps>10000||!validPix(input.pixType,input.pixKey))return reply({error:'Cadastro inválido.'},400);
  const id=crypto.randomUUID(),cipher=await sealBillingCustomer(env.BILLING_VAULT_KEY,id,'production',{key:input.pixKey});
  const hash=await pixFingerprint(env.BILLING_VAULT_KEY,input.pixType,input.pixKey);
  const inserted=await env.APP.prepare('INSERT OR IGNORE INTO partner(id,name,rate_bps,pix_type,pix_cipher,pix_hash,created_at,email) VALUES(?,?,?,?,?,?,?,?)').bind(id,input.name.trim(),input.rateBps,input.pixType,cipher,hash,now,input.email.toLowerCase()).run();
  if(inserted.meta?.changes!==1)return reply({error:'Chave Pix já cadastrada.'},409);
  return reply({id});
 }
 if(input.action==='contact'){
  if(!validId(input.partnerId)||!validEmail(input.email))return reply({error:'Contato inválido.'},400);
  const r=await env.APP.prepare('UPDATE partner SET email=? WHERE id=?').bind(input.email.toLowerCase(),input.partnerId).run();
  return reply({ok:r.meta?.changes===1},r.meta?.changes===1?200:404);
 }
 if(input.action==='attribute'){
  if(!validId(input.partnerId)||!validId(input.organizationId))return reply({error:'IDs inválidos.'},400);
  const r=await env.APP.prepare('INSERT OR IGNORE INTO partner_attribution SELECT o.id,p.id,p.rate_bps,? FROM organization o CROSS JOIN partner p WHERE o.id=? AND p.id=?')
  .bind(now,input.organizationId,input.partnerId).run();
  return reply({ok:r.meta?.changes===1},r.meta?.changes===1?200:409);
 }
 if(input.action==='payout'){
  if(env.PARTNER_PAYOUT_ENABLED!=='true'||!env.ABACATEPAY_API_KEY||!env.BILLING_VAULT_KEY)return reply({error:'Repasses externos desabilitados.'},409);
  if(!validId(input.partnerId)||input.confirmation!=='REPASSE '+input.partnerId)return reply({error:'Confirmação inválida.'},400);
  const p=await env.APP.prepare('SELECT * FROM partner WHERE id=?').bind(input.partnerId).first();
  if(!p)return reply({error:'Parceiro inexistente.'},404);
  const pix=await openBillingCustomer(env.BILLING_VAULT_KEY,p.id,'production',p.pix_cipher);
  const id=await reservePayout(env.APP,p.id,input.cents);
  if(!id)return reply({error:'Saldo, prazo, disputa ou limite diário impede o repasse.'},409);
  await env.APP.prepare("UPDATE partner_payout SET status='submitted',updated_at=? WHERE id=? AND status='reserved'").bind(now,id).run();
  try{
   const result=await provider(env,'/pix/send',{method:'POST',body:JSON.stringify({amount:input.cents+80,externalId:id,description:'Repasse de parceiro',pix:{type:p.pix_type,key:pix.key}})});
   await recordResult(env.APP,id,result);
  }catch{
   await env.APP.prepare("UPDATE partner_payout SET status='unknown',updated_at=? WHERE id=? AND status='submitted'").bind(now,id).run();
  }
  return reply({id,review:true});
 }
 if(input.action==='reconcile'){
  if(!validId(input.id))return reply({error:'ID inválido.'},400);
  const row=await env.APP.prepare("SELECT id FROM partner_payout WHERE id=? AND status IN ('submitted','unknown','complete')").bind(input.id).first();
  if(!row)return reply({error:'Repasse sem pendência.'},409);
  const result=await provider(env,'/pix/get?externalId='+encodeURIComponent(row.id));
  await recordResult(env.APP,row.id,result); return reply({ok:true});
 }
 return reply({error:'Ação inválida.'},400);
 }catch{return reply({error:'Operação não concluída. Confira o estado antes de tentar novamente.'},409);}
}
