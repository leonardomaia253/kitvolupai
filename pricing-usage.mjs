import { findEntitlement } from './entitlements.mjs';
import { getBillingMode } from './billing.mjs';
import { AI_CYCLE_LIMIT, DOCUMENT_LIMITS, TOOL_LIMITS } from './pricing-catalog.mjs';

// Caller verifies membership before reading organization usage.
export async function organizationPlanUsage(env, organizationId, now = new Date()) {
  const mode=await getBillingMode(env);
  const subscription=await findEntitlement(env,organizationId,mode,now.toISOString());
  const tier=subscription?'pro':'free', index=subscription?1:0;
  const start=subscription?.current_period_start || new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1)).toISOString();
  const dev=subscription?.dev_mode ?? 0;
  const {results}=await env.APP.prepare('SELECT feature,SUM(units) AS used FROM usage_ledger WHERE organization_id=? AND dev_mode=? AND created_at>=? AND created_at<=? GROUP BY feature')
    .bind(organizationId,dev,start,now.toISOString()).all();
  const used=new Map((results || []).map(row=>[row.feature,Number(row.used)]));
  const items=Object.entries(TOOL_LIMITS).map(([key,limits])=>({key,used:used.get('tool:'+key)||0,limit:limits[index]}));
  items.push({key:'documents',used:used.get('documents')||0,limit:DOCUMENT_LIMITS[index]});
  items.push({key:'ai',used:used.get('ai')||0,limit:subscription?AI_CYCLE_LIMIT:0});
  return {tier,periodStart:start,items};
}
