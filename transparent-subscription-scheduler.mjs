import { renewTransparentSubscription, reconcileTransparentSubscription, recoverAbandonedTransparentSignup } from './transparent-subscription.mjs';

export async function scheduleTransparentSubscriptions(env) {
  if(!env.APP || env.TRANSPARENT_BILLING_ENABLED!=='true') return {processed:0,review:0};
  const now=new Date().toISOString(), cutoff=new Date(Date.now()-10*60000).toISOString();
  const {results=[]}=await env.APP.prepare(`SELECT id FROM abacate_subscription WHERE billing_kind='transparent'
    AND status IN ('creating','active','past_due') AND cancel_requested_at IS NULL
    AND (status='creating' OR period_end<=?) AND (last_reconciled_at IS NULL OR last_reconciled_at<?)
    ORDER BY COALESCE(last_reconciled_at,created_at) LIMIT 12`).bind(now,cutoff).all();
  const stats={processed:0,review:0};
  for(const {id} of results) {
    const claim=await env.APP.prepare(`UPDATE abacate_subscription SET last_reconciled_at=? WHERE id=? AND billing_kind='transparent'
      AND cancel_requested_at IS NULL AND (last_reconciled_at IS NULL OR last_reconciled_at<?)`).bind(now,id,cutoff).run();
    if(!claim.meta?.changes) continue;
    stats.processed++;
    try {
      if(await recoverAbandonedTransparentSignup(env,id)) continue;
      const reconciled=await reconcileTransparentSubscription(env,id);
      if(reconciled.status==='approved') continue;
      if(reconciled.status==='unknown') {stats.review++;continue;}
      const result=await renewTransparentSubscription(env,id);
      if(['unknown','review_required'].includes(result.status)) stats.review++;
      if(result.status==='rejected') {
        await env.APP.prepare(`UPDATE abacate_subscription SET status='past_due',payment_grace_until=COALESCE(payment_grace_until,
          strftime('%Y-%m-%dT%H:%M:%fZ',period_end,'+7 days')),updated_at=? WHERE id=? AND status IN ('active','past_due') AND cancel_requested_at IS NULL`)
          .bind(now,id).run();
      }
    } catch {stats.review++;}
  }
  return stats;
}
