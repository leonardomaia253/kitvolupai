import {sendKitEmail,partnerTemplate} from './email-templates.mjs';
export async function notifyPartners(env,now=new Date()){
 if(!env.APP||!env.EMAIL||!env.AUTH_EMAIL_FROM)return;
 const stamp=now.toISOString(),cutoff=new Date(now.getTime()-3600000).toISOString();
 const rows=(await env.APP.prepare(`SELECT event_id,recipient,kind,cents,available_at FROM partner_email_outbox
 WHERE sent_at IS NULL AND cancelled_at IS NULL AND delivery_state='pending'
 AND EXISTS(SELECT 1 FROM user u WHERE lower(u.email)=lower(partner_email_outbox.recipient) AND u.emailVerified=1
   AND (EXISTS(SELECT 1 FROM partner p WHERE lower(p.email)=lower(u.email)) OR
        EXISTS(SELECT 1 FROM partner_application a WHERE a.user_id=u.id AND lower(a.email)=lower(u.email))))
 AND (attempted_at IS NULL OR attempted_at<?) ORDER BY created_at LIMIT 20`).bind(cutoff).all()).results||[];
 for(const row of rows){
  const claim=await env.APP.prepare(`UPDATE partner_email_outbox SET attempted_at=?,delivery_state='sending' WHERE event_id=? AND sent_at IS NULL
  AND cancelled_at IS NULL AND delivery_state='pending'
  AND (attempted_at IS NULL OR attempted_at<?) RETURNING event_id`).bind(stamp,row.event_id,cutoff).first();
  if(!claim)continue;
  try{
   const message=partnerTemplate(row);if(!message)throw Error('unknown_template');
   await sendKitEmail(env,{to:row.recipient,...message});
   await env.APP.prepare("UPDATE partner_email_outbox SET sent_at=?,delivery_state='sent' WHERE event_id=?").bind(stamp,row.event_id).run();
  }catch{
   // The provider may have accepted the message before the connection failed.
   await env.APP.prepare("UPDATE partner_email_outbox SET delivery_state='unknown' WHERE event_id=? AND delivery_state='sending'").bind(row.event_id).run().catch(()=>{});
   console.error('Partner email delivery requires review.');
  }
 }
}
export async function redactOldPartnerEmails(env,now=new Date()){
 if(!env.APP)return;
 const cutoff=new Date(now.getTime()-30*86400000).toISOString();
 await env.APP.prepare(`UPDATE partner_email_outbox SET cancelled_at=? WHERE delivery_state='pending'
  AND sent_at IS NULL AND cancelled_at IS NULL AND created_at<?`).bind(now.toISOString(),cutoff).run();
 await env.APP.prepare(`UPDATE partner_email_outbox SET recipient='',cents=NULL,available_at=NULL
 WHERE recipient!='' AND ((sent_at IS NOT NULL AND sent_at<?) OR (cancelled_at IS NOT NULL AND cancelled_at<?))`)
 .bind(cutoff,cutoff).run();
}
