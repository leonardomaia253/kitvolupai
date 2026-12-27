import { findEntitlement } from './entitlements.mjs';
import { getBillingMode } from './billing.mjs';
import { AI_CYCLE_LIMIT, DOCUMENT_LIMITS, TOOL_LIMITS, SEO_LIMITS } from './pricing-catalog.mjs';

// Caller verifies membership before reading organization usage.
export async function organizationPlanUsage(env, organizationId, now = new Date()) {
  const mode=await getBillingMode(env);
  const subscription=await findEntitlement(env,organizationId,mode,now.toISOString());
  const tier=subscription?'pro':'free', index=subscription?1:0;
  const start=subscription?.current_period_start || new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1)).toISOString();
  const dev=subscription?.dev_mode ?? 0;
  const periodEnd=subscription?.access_until || new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1)).toISOString();
  const {results}=await env.APP.prepare('SELECT feature,SUM(units) AS used FROM usage_ledger WHERE organization_id=? AND dev_mode=? AND created_at>=? AND created_at<=? GROUP BY feature')
    .bind(organizationId,dev,start,now.toISOString()).all();
  const used=new Map((results || []).map(row=>[row.feature,Number(row.used)]));
  const items=Object.entries(TOOL_LIMITS).map(([key,limits])=>({key,used:used.get('tool:'+key)||0,limit:limits[index]}));
  items.push({key:'documents',used:used.get('documents')||0,limit:DOCUMENT_LIMITS[index],renewsAt:periodEnd});
  items.push({key:'ai',used:used.get('ai')||0,limit:subscription?AI_CYCLE_LIMIT:0,renewsAt:periodEnd});
  for (const [key,duration,limit] of [['seo_hour',3600000,SEO_LIMITS[tier].hour],['seo_day',86400000,SEO_LIMITS[tier].day]]) {
    const cutoff=new Date(now.getTime()-duration).toISOString();
    const row=await env.APP.prepare("SELECT COUNT(*) AS used,MIN(created_at) AS oldest FROM usage_ledger WHERE organization_id=? AND feature='seo' AND dev_mode=? AND created_at>?")
      .bind(organizationId,dev,cutoff).first();
    items.push({key,used:Number(row?.used||0),limit,renewsAt:row?.oldest?new Date(Date.parse(row.oldest)+duration).toISOString():null});
  }
  for (const item of items) {
    item.remaining=Math.max(0,item.limit-item.used);
    if (!Object.hasOwn(item,'renewsAt')) item.renewsAt=periodEnd;
  }
  const cost=await env.APP.prepare('SELECT COALESCE(SUM(estimated_micro_brl),0) AS total FROM ai_cost_reservation WHERE organization_id=? AND dev_mode=? AND created_at>=?')
    .bind(organizationId,dev,start).first();
  return {tier,periodStart:start,periodEnd,items,estimatedAiCostMicroBrl:Number(cost?.total||0)};
}
