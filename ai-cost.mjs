// Estimated cost ceiling in microreais. Reservations remain after provider calls,
// including failed calls, because the provider may still charge for them.
export function aiCostPolicy(env) {
  const positive = (value, fallback) => {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
  };
  return {
    perCall: positive(env.AI_ESTIMATED_COST_MICRO_BRL, 50000),
    monthlyBudget: positive(env.AI_MONTHLY_BUDGET_MICRO_BRL, 500000000),
  };
}

export async function reserveAiCost(env, id, organizationId, devMode, now = new Date()) {
  const { perCall, monthlyBudget } = aiCostPolicy(env);
  const month = now.toISOString().slice(0, 7);
  const result = await env.APP.prepare(`INSERT INTO ai_cost_reservation
    (id,organization_id,dev_mode,month_utc,estimated_micro_brl,created_at)
    SELECT ?,?,?,?,?,? WHERE COALESCE((SELECT estimated_micro_brl FROM ai_cost_monthly
    WHERE dev_mode=? AND month_utc=?),0)+?<=? RETURNING id`)
    .bind(id,organizationId,devMode,month,perCall,now.toISOString(),devMode,month,perCall,monthlyBudget).first();
  return Boolean(result);
}

export async function reserveServiceRequest(env, service, limit, now = new Date()) {
  const result=await env.APP.prepare(`INSERT INTO service_monthly_usage(service,month_utc,requests) VALUES(?,?,1)
    ON CONFLICT(service,month_utc) DO UPDATE SET requests=requests+1 WHERE requests<? RETURNING requests`)
    .bind(service,now.toISOString().slice(0,7),limit).first();
  return Boolean(result);
}
