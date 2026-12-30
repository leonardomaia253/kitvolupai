import {sendKitEmail,partnerTemplate} from './email-templates.mjs';
export async function notifyPartners(env,now=new Date()){
 if(!env.APP||!env.EMAIL||!env.AUTH_EMAIL_FROM)return;
 const stamp=now.toISOString(),cutoff=new Date(now.getTime()-3600000).toISOString();
 const rows=(await env.APP.prepare(`SELECT event_id,recipient,kind,cents,available_at FROM partner_email_outbox
 WHERE sent_at IS NULL AND (attempted_at IS NULL OR attempted_at<?) ORDER BY created_at LIMIT 20`).bind(cutoff).all()).results||[];
 for(const row of rows){
  const claim=await env.APP.prepare(`UPDATE partner_email_outbox SET attempted_at=? WHERE event_id=? AND sent_at IS NULL
  AND (attempted_at IS NULL OR attempted_at<?) RETURNING event_id`).bind(stamp,row.event_id,cutoff).first();
  if(!claim)continue;
  try{
   const message=partnerTemplate(row);if(!message)throw Error('unknown_template');
   await sendKitEmail(env,{to:row.recipient,...message});
   await env.APP.prepare('UPDATE partner_email_outbox SET sent_at=? WHERE event_id=?').bind(stamp,row.event_id).run();
  }catch{console.error('Partner email delivery requires retry.');}
 }
}
