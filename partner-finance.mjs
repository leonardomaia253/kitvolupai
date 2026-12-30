import {verifiedSession,createAuth} from './auth.mjs';
import {sealBillingCustomer,openBillingCustomer} from './billing-card-vault.mjs';
import {readBoundedText} from './request-body.mjs';

const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});
export const localDay=(date=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const normalized=x=>String(x||'').trim().toLowerCase();
export function financeApprover(env,email){
 return String(env.PLATFORM_FINANCE_APPROVER_EMAILS||'').split(',').map(normalized).filter(Boolean)
 .some(x=>x===normalized(email)&&x!==normalized(env.PLATFORM_ADMIN_EMAIL));
}
export function partnerPayoutReady(env){
 return env.PARTNER_PAYOUT_ENABLED==='true'&&Boolean(env.ABACATEPAY_API_KEY?.startsWith('abc_prod_')&&env.BILLING_VAULT_KEY);
}
const payoutBudget=env=>Number(env.PARTNER_MONTHLY_PAYOUT_BUDGET_CENTS||1000000);
export function recentFinanceSession(session,now=Date.now()){
 const created=Date.parse(session?.session?.createdAt||'');
 return Number.isFinite(created)&&created<=now&&now-created<=15*60000;
}
export const validEmail=x=>typeof x==='string'&&x.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(x);
function validTaxId(value,weights){
 if(!/^\d+$/.test(value)||/^(\d)\1+$/.test(value))return false;
 const digits=[...value].map(Number),base=digits.slice(0,-2);
 for(const w of weights){
  const sum=base.reduce((n,d,i)=>n+d*w[i],0),r=sum%11;
  const check=r<2?0:11-r;
  if(check!==digits[base.length])return false;
  base.push(check);
 }
 return true;
}
export function validPix(type,key){
 if(typeof key!=='string'||key.length>254)return false;
 return type==='CPF'?/^\d{11}$/.test(key)&&validTaxId(key,[[10,9,8,7,6,5,4,3,2],[11,10,9,8,7,6,5,4,3,2]]):
 type==='CNPJ'?/^\d{14}$/.test(key)&&validTaxId(key,[[5,4,3,2,9,8,7,6,5,4,3,2],[6,5,4,3,2,9,8,7,6,5,4,3,2]]):
 type==='EMAIL'?/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key):
 type==='PHONE'?/^\+55\d{10,11}$/.test(key):type==='RANDOM'?/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key):false;
}
export async function pixFingerprint(secret,type,key){
 if(!secret)throw Error('vault_unavailable');
 const enc=new TextEncoder(),k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=await crypto.subtle.sign('HMAC',k,enc.encode(type+':'+(type==='EMAIL'?key.toLowerCase():key)));
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
}
export async function reservePayout(db,partnerId,cents,day=localDay(),requestedBy=null,monthlyBudget=1000000){
 if(!validId(partnerId)||!Number.isSafeInteger(cents)||cents<10000||cents>100000000||!/^\d{4}-\d\d-\d\d$/.test(day))return null;
 if(!Number.isSafeInteger(monthlyBudget)||monthlyBudget<10080)return null;
 const id='kit_partner_'+crypto.randomUUID(),now=new Date().toISOString();
 const statement=db.prepare(`INSERT OR IGNORE INTO partner_payout(id,partner_id,day,cents,fee,status,created_at,updated_at)
 SELECT ?,id,?,?,80,'reserved',?,? FROM partner WHERE id=?
 AND COALESCE((SELECT SUM(cents) FROM partner_entry WHERE partner_id=partner.id AND available_at<=?),0)
 -COALESCE((SELECT SUM(cents) FROM partner_payout WHERE partner_id=partner.id AND status!='failed'),0)>=?
 AND NOT EXISTS(SELECT 1 FROM partner_entry e JOIN transparent_payment_incident i ON i.operation_id=e.operation_id
 WHERE e.partner_id=partner.id AND i.status='disputed' AND i.dev_mode=0)
 AND NOT EXISTS(SELECT 1 FROM partner_risk_review WHERE partner_id=partner.id AND resolved_at IS NULL)
 AND COALESCE((SELECT SUM(cents+fee) FROM partner_payout WHERE substr(day,1,7)=? AND status!='failed'),0)+?+80<=?`)
 .bind(id,day,cents,now,now,partnerId,now,cents,day.slice(0,7),cents,monthlyBudget);
 const r=requestedBy?(await db.batch([statement,db.prepare('INSERT INTO partner_payout_approval(payout_id,requested_by) SELECT id,? FROM partner_payout WHERE id=?').bind(requestedBy,id)]))[0]:await statement.run();
 return r.meta?.changes===1?id:null;
}
export async function claimApprovedPayout(db,id,actor,now=new Date().toISOString(),day=localDay(),allowSame=false,monthlyBudget=1000000){
 if(!Number.isSafeInteger(monthlyBudget)||monthlyBudget<10080)return false;
 const [claim]=await db.batch([
  db.prepare(`UPDATE partner_payout SET status='submitted',updated_at=? WHERE id=? AND status='reserved' AND day=?
   AND EXISTS(SELECT 1 FROM partner p WHERE p.id=partner_payout.partner_id AND p.beneficiary_verified_at IS NOT NULL AND p.terms_version='partners-v1')
   AND EXISTS(SELECT 1 FROM partner_payout_approval a WHERE a.payout_id=partner_payout.id AND a.approved_at IS NULL AND (a.requested_by!=? OR ?=1))
   AND COALESCE((SELECT SUM(cents) FROM partner_entry WHERE partner_id=partner_payout.partner_id AND available_at<=?),0)>=
       COALESCE((SELECT SUM(cents) FROM partner_payout q WHERE q.partner_id=partner_payout.partner_id AND q.status!='failed'),0)
   AND NOT EXISTS(SELECT 1 FROM partner_entry e JOIN transparent_payment_incident i ON i.operation_id=e.operation_id
       WHERE e.partner_id=partner_payout.partner_id AND i.status='disputed' AND i.dev_mode=0)
   AND NOT EXISTS(SELECT 1 FROM partner_risk_review WHERE partner_id=partner_payout.partner_id AND resolved_at IS NULL)
   AND COALESCE((SELECT SUM(cents+fee) FROM partner_payout WHERE substr(day,1,7)=? AND status!='failed'),0)<=?`)
  .bind(now,id,day,actor,allowSame?1:0,now,day.slice(0,7),monthlyBudget),
  db.prepare(`UPDATE partner_payout_approval SET approved_by=?,approved_at=? WHERE payout_id=? AND (requested_by!=? OR ?=1)
   AND approved_at IS NULL AND EXISTS(SELECT 1 FROM partner_payout WHERE id=? AND status='submitted' AND updated_at=?)`)
  .bind(actor,now,id,actor,allowSame?1:0,id,now)
 ]);
 return claim.meta?.changes===1;
}
export async function financialSummary(db){
 const [history,partners,payouts,current,cancellations,snapshots,costs,actualCosts]=await Promise.all([
 db.prepare(`SELECT substr(recorded_at,1,7) month,
 SUM(CASE WHEN amount_delta_brl_cents>0 THEN amount_delta_brl_cents ELSE 0 END) revenue,
 -SUM(CASE WHEN amount_delta_brl_cents<0 THEN amount_delta_brl_cents ELSE 0 END) refunds
 FROM billing_transition WHERE dev_mode=0 AND recorded_at>=date('now','start of month','-11 months')
 GROUP BY month ORDER BY month`).all(),
 db.prepare(`SELECT p.id,p.name,p.rate_bps,p.beneficiary_verified_at,COALESCE(SUM(e.cents),0) commission,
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
 ) GROUP BY month`).all(),
 db.prepare('SELECT month,category,cents FROM finance_cost_reconciliation').all()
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
  const actual=actualCosts.results.filter(r=>r.month===month);
  return {month,revenue:row.revenue,refunds:row.refunds,growth,net:row.revenue-row.refunds-(cost?.commission||0)-(cost?.fee||0),commission:cost?.commission||0,cancellations:cancelled,arr:snapshot?.mrr*12||0,
    reconciledNet:actual.length===4?row.revenue-row.refunds-(cost?.commission||0)-(cost?.fee||0)-actual.reduce((n,r)=>n+r.cents,0):null,
    costCategories:actual.map(r=>r.category),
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
 if(row&&result.externalId===id&&/^tran_[A-Za-z0-9]+$/.test(result.id||'')&&
  Number.isSafeInteger(result.amount)&&result.amount>=0&&Number.isSafeInteger(result.platformFee)&&result.platformFee>=0&&
  (result.amount!==row.cents+row.fee||result.platformFee!==row.fee)){
  await db.batch([db.prepare(`INSERT INTO partner_payout_discrepancy VALUES(?,?,?,?,?,?)
   ON CONFLICT(payout_id) DO UPDATE SET observed_amount=excluded.observed_amount,observed_fee=excluded.observed_fee,
   observed_status=excluded.observed_status,recorded_at=excluded.recorded_at`)
   .bind(id,result.id,result.amount,result.platformFee,String(result.status).slice(0,32),new Date().toISOString()),
   db.prepare(`UPDATE partner SET automatic_payout_blocked_at=?,automatic_payout_consent_at=NULL
    WHERE id=(SELECT partner_id FROM partner_payout WHERE id=?)`).bind(new Date().toISOString(),id),
   db.prepare("UPDATE partner_payout SET status='unknown',updated_at=? WHERE id=? AND status IN ('submitted','complete')").bind(new Date().toISOString(),id)
  ]);
 }
 if(!row||result.externalId!==id||result.devMode!==false||result.amount!==row.cents+row.fee||
 !/^tran_[A-Za-z0-9]+$/.test(result.id||'')||result.platformFee!==row.fee||!['COMPLETE','FAILED'].includes(result.status))throw Error('provider_mismatch');
 const status=result.status==='COMPLETE'?'complete':'failed';
 const now=new Date().toISOString();
 const update=db.prepare("UPDATE partner_payout SET status=?,provider_id=?,updated_at=? WHERE id=? AND status IN ('submitted','unknown','complete') AND status!=? AND (provider_id IS NULL OR provider_id=?)")
 .bind(status,result.id,now,id,status,result.id);
 if(status==='failed'){
  await db.batch([update,db.prepare(`UPDATE partner SET automatic_payout_blocked_at=?,automatic_payout_consent_at=NULL
   WHERE id=(SELECT partner_id FROM partner_payout WHERE id=? AND status='failed' AND provider_id=?)`).bind(now,id,result.id)]);
 }else await update.run();
}
async function sendClaimedPayout(env,id,p){
 const pix=await openBillingCustomer(env.BILLING_VAULT_KEY,p.id,'production',p.pix_cipher);
 try{
  const result=await provider(env,'/pix/send',{method:'POST',body:JSON.stringify({amount:p.cents+80,externalId:id,description:'Repasse de parceiro',pix:{type:p.pix_type,key:pix.key}})});
  await recordResult(env.APP,id,result);
 }catch{
  await env.APP.prepare("UPDATE partner_payout SET status='unknown',updated_at=? WHERE id=? AND status='submitted'").bind(new Date().toISOString(),id).run();
 }
}
export async function runAutomaticPartnerPayout(env){
 if(!env.APP||!partnerPayoutReady(env))return;
 const db=env.APP,day=localDay(),now=new Date().toISOString();
 const cap=Number(env.PARTNER_AUTO_PAYOUT_MAX_CENTS||100000);
 if(!Number.isSafeInteger(cap)||cap<10000||cap>100000000)return;
 if(await db.prepare('SELECT id FROM partner_payout WHERE day=?').bind(day).first())return;
 const candidate=await db.prepare(`WITH eligible AS (SELECT p.id,p.pix_type,p.pix_cipher,p.created_at,
  COALESCE((SELECT SUM(cents) FROM partner_entry WHERE partner_id=p.id AND available_at<=?),0)
  -COALESCE((SELECT SUM(cents) FROM partner_payout WHERE partner_id=p.id AND status!='failed'),0) balance
  FROM partner p WHERE p.automatic_payout_consent_at IS NOT NULL AND p.beneficiary_verified_at IS NOT NULL
  AND p.terms_version='partners-v1' AND p.user_id IS NOT NULL AND p.automatic_payout_blocked_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM partner_payout q WHERE q.partner_id=p.id AND q.status IN ('submitted','unknown'))
  AND NOT EXISTS(SELECT 1 FROM partner_risk_review WHERE partner_id=p.id AND resolved_at IS NULL)
  AND NOT EXISTS(SELECT 1 FROM partner_entry e JOIN transparent_payment_incident i ON i.operation_id=e.operation_id
   WHERE e.partner_id=p.id AND i.status='disputed' AND i.dev_mode=0)
  ) SELECT * FROM eligible WHERE balance>=10000
  ORDER BY COALESCE((SELECT MAX(day) FROM partner_payout WHERE partner_id=eligible.id),'') ASC,created_at,id LIMIT 1`)
  .bind(now).first();
 if(!candidate)return;
 // Decrypt before claiming the transfer, so an invalid vault cannot consume the day.
 await openBillingCustomer(env.BILLING_VAULT_KEY,candidate.id,'production',candidate.pix_cipher);
 const cents=Math.min(cap,candidate.balance),id=await reservePayout(db,candidate.id,cents,day,'system:automatic',payoutBudget(env));
 if(!id)return;
 const [claim]=await db.batch([
  db.prepare(`UPDATE partner_payout SET status='submitted',updated_at=? WHERE id=? AND status='reserved' AND day=?
   AND EXISTS(SELECT 1 FROM partner p WHERE p.id=partner_payout.partner_id AND p.automatic_payout_consent_at IS NOT NULL
     AND p.beneficiary_verified_at IS NOT NULL AND p.terms_version='partners-v1' AND p.automatic_payout_blocked_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM partner_payout q WHERE q.partner_id=partner_payout.partner_id AND q.id!=partner_payout.id AND q.status IN ('submitted','unknown'))
   AND NOT EXISTS(SELECT 1 FROM partner_risk_review WHERE partner_id=partner_payout.partner_id AND resolved_at IS NULL)
   AND COALESCE((SELECT SUM(cents) FROM partner_entry WHERE partner_id=partner_payout.partner_id AND available_at<=?),0)>=
     COALESCE((SELECT SUM(cents) FROM partner_payout q WHERE q.partner_id=partner_payout.partner_id AND q.status!='failed'),0)
   AND NOT EXISTS(SELECT 1 FROM partner_entry e JOIN transparent_payment_incident i ON i.operation_id=e.operation_id
    WHERE e.partner_id=partner_payout.partner_id AND i.status='disputed' AND i.dev_mode=0)`)
   .bind(now,id,day,now),
  db.prepare(`UPDATE partner_payout_approval SET approved_by='system:policy',approved_at=? WHERE payout_id=?
   AND requested_by='system:automatic' AND EXISTS(SELECT 1 FROM partner_payout WHERE id=? AND status='submitted' AND updated_at=?)`)
   .bind(now,id,id,now)
 ]);
 if(claim.meta?.changes!==1)return;
 await sendClaimedPayout(env,id,{...candidate,cents});
}
// A timeout never causes a second transfer. Only query the original externalId.
export async function reconcilePartnerPayouts(env){
 if(!env.APP||!env.ABACATEPAY_API_KEY)return;
 await env.APP.prepare(`UPDATE partner_payout SET status='failed',updated_at=? WHERE status='reserved' AND
 ((day!=? AND id IN (SELECT payout_id FROM partner_payout_approval WHERE approved_at IS NULL))
 OR (created_at<? AND id NOT IN (SELECT payout_id FROM partner_payout_approval)))`)
 .bind(new Date().toISOString(),localDay(),new Date(Date.now()-15*60000).toISOString()).run();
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
 const primary=normalized(session.user.email)===normalized(env.PLATFORM_ADMIN_EMAIL),approver=financeApprover(env,session.user.email);
 if(!primary&&!approver)return reply({error:'Acesso negado.'},403);
 if(request.method==='GET')return reply({...await financialSummary(env.APP),financeRole:primary?'admin':'approver',
   discrepancies:(await env.APP.prepare('SELECT * FROM partner_payout_discrepancy ORDER BY recorded_at DESC LIMIT 100').all()).results,
   riskReviews:(await env.APP.prepare('SELECT partner_id,reason,created_at FROM partner_risk_review WHERE resolved_at IS NULL LIMIT 100').all()).results,
   beneficiaries:(await env.APP.prepare("SELECT id,name FROM partner WHERE beneficiary_verified_at IS NULL ORDER BY created_at LIMIT 100").all()).results,
   blocked:(await env.APP.prepare("SELECT id,name FROM partner WHERE automatic_payout_blocked_at IS NOT NULL LIMIT 100").all()).results,
   emailReviews:primary?(await env.APP.prepare("SELECT event_id,delivery_state,attempted_at FROM partner_email_outbox WHERE delivery_state IN ('unknown','sending') AND cancelled_at IS NULL ORDER BY attempted_at LIMIT 100").all()).results:[],
   approvals:(await env.APP.prepare(`SELECT p.id,p.partner_id,p.cents,p.day,p.status,a.requested_by,a.approved_at
     FROM partner_payout p JOIN partner_payout_approval a ON a.payout_id=p.id
     WHERE p.status='reserved' AND a.approved_at IS NULL ORDER BY p.created_at LIMIT 100`).all()).results,
   payoutEnabled:partnerPayoutReady(env)});
 if(request.method!=='POST')return reply({error:'Método inválido.'},405);
 // Every financial mutation requires the operational secret in addition to the admin session.
 const supplied=request.headers.get('X-Platform-Admin-Token')||'';
 const expected=approver?env.FINANCE_APPROVER_TOKEN:env.PLATFORM_ADMIN_TOKEN;
 const digest=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
 const [a,b]=await Promise.all([digest(supplied),digest(expected||'')]);
 if(!expected||a.reduce((v,x,i)=>v|(x^b[i]),0))return reply({error:'Chave operacional inválida.'},401);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'JSON obrigatório.'},415);
 let input;try{input=JSON.parse(await readBoundedText(request,2048));}catch{return reply({error:'Dados inválidos.'},400);}
 const now=new Date().toISOString();
 try{
 if(!recentFinanceSession(session))return reply({error:'Entre novamente na conta para autorizar alterações financeiras.'},401);
 if(approver&&!['inspect_beneficiary','verify_beneficiary','approve_payout','reconcile'].includes(input.action))return reply({error:'Ação restrita ao solicitante.'},403);
 if(input.action==='inspect_beneficiary'){
  if((!approver&&!primary)||!validId(input.partnerId))return reply({error:'Acesso inválido.'},403);
  const p=await env.APP.prepare('SELECT id,name,pix_type,pix_cipher FROM partner WHERE id=?').bind(input.partnerId).first();
  if(!p)return reply({error:'Parceiro inexistente.'},404);
  const pix=await openBillingCustomer(env.BILLING_VAULT_KEY,p.id,'production',p.pix_cipher);
  await env.APP.prepare('INSERT INTO partner_beneficiary_access(partner_id,actor,accessed_at) VALUES(?,?,?)').bind(p.id,session.user.id,now).run();
  return reply({name:p.name,type:p.pix_type,key:pix.key});
 }
 if(input.action==='resume_automatic'){
  if(!primary||!validId(input.partnerId)||input.confirmation!=='LIBERAR '+input.partnerId)return reply({error:'Revisão inválida.'},400);
  const [r]=await env.APP.batch([
   env.APP.prepare(`UPDATE partner SET automatic_payout_blocked_at=NULL WHERE id=? AND automatic_payout_blocked_at IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM partner_payout WHERE partner_id=partner.id AND status IN ('submitted','unknown'))`).bind(input.partnerId),
   env.APP.prepare("INSERT INTO partner_automation_audit(partner_id,event,created_at) SELECT id,'admin_resumed',? FROM partner WHERE id=? AND changes()=1").bind(now,input.partnerId)
  ]);
  return reply({ok:r.meta?.changes===1},r.meta?.changes===1?200:409);
 }
 if(input.action==='resolve_partner_risk'){
  if(!primary||!validId(input.partnerId)||input.confirmation!=='REVISAR '+input.partnerId||
    typeof input.evidence!=='string'||!/^[A-Za-z0-9._/-]{5,120}$/.test(input.evidence))return reply({error:'Revisão inválida.'},400);
  const r=await env.APP.prepare('UPDATE partner_risk_review SET resolved_at=?,resolved_by=?,evidence=? WHERE partner_id=? AND resolved_at IS NULL')
   .bind(now,session.user.id,input.evidence,input.partnerId).run();
  return reply({ok:r.meta?.changes===1},r.meta?.changes===1?200:409);
 }
 if(input.action==='verify_beneficiary'){
  if(!validId(input.partnerId)||typeof input.evidence!=='string'||!/^[A-Za-z0-9._/-]{5,120}$/.test(input.evidence)||input.confirmation!=='VERIFICAR '+input.partnerId)
   return reply({error:'Informe a referência da comprovação externa de titularidade e confirme.'},400);
  const result=await env.APP.prepare(`UPDATE partner SET beneficiary_verified_by=?,beneficiary_verified_at=?,beneficiary_evidence=?
    WHERE id=? AND beneficiary_verified_at IS NULL AND EXISTS(SELECT 1 FROM user u
      WHERE lower(u.email)=lower(partner.email) AND u.emailVerified=1)`).bind(session.user.id,now,input.evidence,input.partnerId).run();
  return reply({ok:result.meta?.changes===1},result.meta?.changes===1?200:409);
 }
 if(input.action==='cost'){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month||'')||input.month>now.slice(0,7)||
   !['ai','payment','tax','other'].includes(input.category)||!Number.isSafeInteger(input.cents)||input.cents<0||input.cents>100000000000||
   typeof input.evidence!=='string'||!/^[A-Za-z0-9._/-]{5,120}$/.test(input.evidence))return reply({error:'Custo ou referência inválidos.'},400);
  await env.APP.prepare(`INSERT INTO finance_cost_reconciliation VALUES(?,?,?,?,?,?)
   ON CONFLICT(month,category) DO UPDATE SET cents=excluded.cents,evidence=excluded.evidence,
   recorded_by=excluded.recorded_by,recorded_at=excluded.recorded_at`)
  .bind(input.month,input.category,input.cents,input.evidence,session.user.id,now).run();
  return reply({ok:true});
 }
 if(input.action==='resolve_email'){
  if(typeof input.eventId!=='string'||input.eventId.length>200||!['delivered','retry'].includes(input.decision)||
   input.confirmation!=='REVISAR '+input.eventId)return reply({error:'Revisão inválida.'},400);
  const cutoff=new Date(Date.now()-3600000).toISOString();
  const [changed]=await env.APP.batch([
   env.APP.prepare(`UPDATE partner_email_outbox SET delivery_state=?,sent_at=?,attempted_at=NULL
    WHERE event_id=? AND delivery_state IN ('unknown','sending') AND attempted_at<? AND cancelled_at IS NULL`)
   .bind(input.decision==='delivered'?'sent':'pending',input.decision==='delivered'?now:null,input.eventId,cutoff),
   env.APP.prepare(`INSERT INTO partner_email_review(event_id,decision,reviewed_by,reviewed_at)
    SELECT ?,?,?,? WHERE changes()=1`).bind(input.eventId,input.decision,session.user.id,now)
  ]);
  return reply({ok:changed.meta?.changes===1},changed.meta?.changes===1?200:409);
 }
 if(input.action==='create'){
  if(typeof input.name!=='string'||!input.name.trim()||input.name.length>120||!validEmail(input.email)||!Number.isInteger(input.rateBps)||input.rateBps<0||input.rateBps>10000||!validPix(input.pixType,input.pixKey))return reply({error:'Cadastro inválido.'},400);
  if(!await env.APP.prepare('SELECT id FROM user WHERE lower(email)=? AND emailVerified=1').bind(input.email.toLowerCase()).first())
   return reply({error:'O parceiro precisa de uma conta com e-mail verificado.'},409);
  const id=crypto.randomUUID(),cipher=await sealBillingCustomer(env.BILLING_VAULT_KEY,id,'production',{key:input.pixKey});
  const hash=await pixFingerprint(env.BILLING_VAULT_KEY,input.pixType,input.pixKey);
  const inserted=await env.APP.prepare('INSERT OR IGNORE INTO partner(id,name,rate_bps,pix_type,pix_cipher,pix_hash,created_at,email) VALUES(?,?,?,?,?,?,?,?)').bind(id,input.name.trim(),input.rateBps,input.pixType,cipher,hash,now,input.email.toLowerCase()).run();
  if(inserted.meta?.changes!==1)return reply({error:'Chave Pix já cadastrada.'},409);
  return reply({id});
 }
 if(input.action==='contact'){
  if(!validId(input.partnerId)||!validEmail(input.email))return reply({error:'Contato inválido.'},400);
  const email=input.email.toLowerCase();
  const [r]=await env.APP.batch([
   env.APP.prepare(`UPDATE partner SET email=?,user_id=NULL,referral_code=NULL,automatic_payout_consent_at=NULL,
    beneficiary_verified_by=NULL,beneficiary_verified_at=NULL,beneficiary_evidence=NULL,terms_version=NULL,terms_accepted_at=NULL
    WHERE id=? AND lower(email)!=? AND EXISTS(SELECT 1 FROM user WHERE lower(email)=? AND emailVerified=1)
    AND NOT EXISTS(SELECT 1 FROM partner WHERE lower(email)=? AND id!=partner.id)
    AND NOT EXISTS(SELECT 1 FROM partner_payout WHERE partner_id=partner.id AND status IN ('submitted','unknown'))`)
    .bind(email,input.partnerId,email,email,email),
   env.APP.prepare(`UPDATE partner_payout SET status='failed',updated_at=? WHERE partner_id=? AND status='reserved'
    AND EXISTS(SELECT 1 FROM partner WHERE id=? AND lower(email)=? AND user_id IS NULL AND beneficiary_verified_at IS NULL)`)
    .bind(now,input.partnerId,input.partnerId,email)
  ]);
  return reply({ok:r.meta?.changes===1},r.meta?.changes===1?200:404);
 }
 if(input.action==='attribute'){
  if(!validId(input.partnerId)||!validId(input.organizationId))return reply({error:'IDs inválidos.'},400);
  const r=await env.APP.prepare(`INSERT OR IGNORE INTO partner_attribution SELECT o.id,p.id,p.rate_bps,? FROM organization o CROSS JOIN partner p WHERE o.id=? AND p.id=?
    AND p.beneficiary_verified_at IS NOT NULL AND p.terms_version='partners-v1' AND p.email IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM member m JOIN user u ON u.id=m.userId WHERE m.organizationId=o.id AND lower(u.email)=lower(p.email))`)
  .bind(now,input.organizationId,input.partnerId).run();
  return reply({ok:r.meta?.changes===1},r.meta?.changes===1?200:409);
 }
 if(input.action==='payout'){
  if(!partnerPayoutReady(env))return reply({error:'Repasses externos desabilitados.'},409);
  if(!validId(input.partnerId)||input.confirmation!=='REPASSE '+input.partnerId)return reply({error:'Confirmação inválida.'},400);
  const p=await env.APP.prepare("SELECT id FROM partner WHERE id=? AND beneficiary_verified_at IS NOT NULL AND terms_version='partners-v1'").bind(input.partnerId).first();
  if(!p)return reply({error:'Beneficiário ainda não verificado.'},409);
  const id=await reservePayout(env.APP,p.id,input.cents,localDay(),session.user.id,payoutBudget(env));
  if(!id)return reply({error:'Saldo, prazo, disputa ou limite diário impede o repasse.'},409);
  return reply({id,approvalRequired:true});
 }
 if(input.action==='approve_payout'){
  if(!partnerPayoutReady(env)||!validId(input.id)||input.confirmation!=='APROVAR '+input.id)return reply({error:'Aprovação inválida.'},409);
  const p=await env.APP.prepare(`SELECT p.*,r.id payout_id,r.cents FROM partner_payout r JOIN partner p ON p.id=r.partner_id
    WHERE r.id=? AND p.beneficiary_verified_at IS NOT NULL`).bind(input.id).first();
  if(!p)return reply({error:'Beneficiário inválido.'},409);
  await openBillingCustomer(env.BILLING_VAULT_KEY,p.id,'production',p.pix_cipher);
  if(!await claimApprovedPayout(env.APP,input.id,session.user.id,now,localDay(),primary,payoutBudget(env)))return reply({error:'Repasse expirado, já processado ou saldo alterado.'},409);
  const id=input.id;
  await sendClaimedPayout(env,id,p);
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
