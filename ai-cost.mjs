// Estimated cost ceiling in microreais. Reservations remain after provider calls,
// including failed calls, because the provider may still charge for them.
export function aiCostPolicy(env) {
  const positive = (value, fallback) => {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
  };
  const input=positive(env.AI_INPUT_MICRO_BRL_PER_1K,0),output=positive(env.AI_OUTPUT_MICRO_BRL_PER_1K,0);
  const ceiling=input&&output?Math.ceil((24000*input+700*output)/1000):0;
  return {
    perCall: Math.max(positive(env.AI_ESTIMATED_COST_MICRO_BRL, 50000),Number.isSafeInteger(ceiling)?ceiling:0),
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
export async function recordAiUsage(env,id,usage,now=new Date()){
 const p=usage?.prompt_tokens,c=usage?.completion_tokens;
 if(!Number.isSafeInteger(p)||!Number.isSafeInteger(c)||p<0||c<0||p>1000000||c>1000000)return;
 const input=Number(env.AI_INPUT_MICRO_BRL_PER_1K),output=Number(env.AI_OUTPUT_MICRO_BRL_PER_1K);
 const priced=Number.isSafeInteger(input)&&input>0&&Number.isSafeInteger(output)&&output>0;
 const estimate=priced?Math.ceil((p*input+c*output)/1000):null;
 if(estimate!==null&&!Number.isSafeInteger(estimate))return;
 await env.APP.batch([
  env.APP.prepare('INSERT OR IGNORE INTO ai_usage_measurement VALUES(?,?,?,?,?)').bind(id,p,c,estimate,now.toISOString()),
  ...(estimate!==null?[env.APP.prepare('UPDATE ai_cost_reservation SET estimated_micro_brl=MAX(estimated_micro_brl,?) WHERE id=?').bind(estimate,id)]:[])
 ]);
}
