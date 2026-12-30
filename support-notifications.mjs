import {sendKitEmail} from './email-templates.mjs';
// Durable outbox. A failed delivery is retried after the claim expires.
export async function notifySupport(env, now = new Date()) {
  if (!env.APP || !env.EMAIL || !env.AUTH_EMAIL_FROM || !env.PLATFORM_ADMIN_EMAIL) return;
  const stamp=now.toISOString(), cutoff=new Date(now.getTime()-3600000).toISOString();
  const rows=(await env.APP.prepare(`SELECT event_id FROM support_notification WHERE sent_at IS NULL
    AND (attempted_at IS NULL OR attempted_at<?) ORDER BY created_at LIMIT 20`).bind(cutoff).all()).results || [];
  for (const {event_id} of rows) {
    const claim=await env.APP.prepare(`UPDATE support_notification SET attempted_at=? WHERE event_id=? AND sent_at IS NULL
      AND (attempted_at IS NULL OR attempted_at<?) RETURNING event_id`).bind(stamp,event_id,cutoff).first();
    if (!claim) continue;
    try {
      await sendKitEmail(env,{to:env.PLATFORM_ADMIN_EMAIL,
        subject:'Kit Volup AI · atendimento pendente',text:'Há uma atualização de suporte. Consulte https://kit.volupai.com/suporte/?modo=admin para atender.'});
      await env.APP.prepare('UPDATE support_notification SET sent_at=? WHERE event_id=?').bind(stamp,event_id).run();
    } catch { console.error('Support notification delivery requires retry.'); }
  }
}
