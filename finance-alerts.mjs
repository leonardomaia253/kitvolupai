import {sendKitEmail} from './email-templates.mjs';
export async function notifyFinanceAlerts(env,now=new Date()){
 if(!env.APP||!env.EMAIL||!env.AUTH_EMAIL_FROM||!env.PLATFORM_ADMIN_EMAIL)return;
 const stamp=now.toISOString(),old=new Date(now.getTime()-3600000).toISOString();
 await env.APP.prepare(`INSERT OR IGNORE INTO finance_alert(id,created_at)
 SELECT 'payout:'||id,? FROM partner_payout WHERE status IN ('submitted','unknown') AND updated_at<?`)
 .bind(stamp,old).run();
 await env.APP.prepare(`INSERT OR IGNORE INTO finance_alert(id,created_at)
 SELECT 'email:'||event_id,? FROM partner_email_outbox WHERE delivery_state IN ('sending','unknown') AND attempted_at<?`)
 .bind(stamp,old).run();
 const rows=(await env.APP.prepare(`SELECT id FROM finance_alert WHERE sent_at IS NULL AND
 (attempted_at IS NULL OR attempted_at<?) ORDER BY created_at LIMIT 20`).bind(old).all()).results;
 for(const row of rows){
  const claim=await env.APP.prepare(`UPDATE finance_alert SET attempted_at=? WHERE id=? AND sent_at IS NULL
   AND (attempted_at IS NULL OR attempted_at<?) RETURNING id`).bind(stamp,row.id,old).first();
  if(!claim)continue;
  try{
   await sendKitEmail(env,{to:env.PLATFORM_ADMIN_EMAIL,subject:'Kit Volup AI · revisão financeira pendente',
    text:'Uma operação requer revisão. Referência '+row.id+'\nConsulte https://kit.volupai.com/admin/financeiro/'});
   await env.APP.prepare('UPDATE finance_alert SET sent_at=? WHERE id=?').bind(stamp,row.id).run();
  }catch{console.error('Finance alert delivery requires retry.');}
 }
}
