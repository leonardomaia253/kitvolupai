import { aiCostPolicy } from './ai-cost.mjs';

export async function budgetSnapshot(env,now=new Date()) {
  const month=now.toISOString().slice(0,7);
  const [ai,seo]=await Promise.all([
    env.APP.prepare('SELECT estimated_micro_brl AS used FROM ai_cost_monthly WHERE dev_mode=0 AND month_utc=?').bind(month).first(),
    env.APP.prepare("SELECT requests AS used FROM service_monthly_usage WHERE service='pagespeed' AND month_utc=?").bind(month).first(),
  ]);
  const raw=Number(env.SEO_MONTHLY_REQUEST_BUDGET);
  return {month,services:[
    {service:'ai',used:Number(ai?.used||0),budget:aiCostPolicy(env).monthlyBudget},
    {service:'seo',used:Number(seo?.used||0),budget:Number.isSafeInteger(raw)&&raw>0?raw:10000},
  ]};
}

export async function checkBudgetAlerts(env,now=new Date()) {
  if(!env.APP) return;
  const snapshot=await budgetSnapshot(env,now),stamp=now.toISOString();
  for(const {service,used,budget} of snapshot.services) {
    const threshold=used>=budget?100:used>=budget*.8?80:0;
    if(!threshold) continue;
    await env.APP.prepare(`INSERT OR IGNORE INTO budget_alert
      (service,month_utc,threshold,observed,budget,created_at) VALUES(?,?,?,?,?,?)`)
      .bind(service,snapshot.month,threshold,used,budget,stamp).run();
    if(env.BUDGET_ALERT_EMAIL_ENABLED!=='true' || !env.EMAIL || !env.AUTH_EMAIL_FROM || !env.PLATFORM_ADMIN_EMAIL) continue;
    const cutoff=new Date(now.getTime()-3600000).toISOString();
    const claim=await env.APP.prepare(`UPDATE budget_alert SET last_attempt_at=?
      WHERE service=? AND month_utc=? AND threshold=? AND notified_at IS NULL
      AND (last_attempt_at IS NULL OR last_attempt_at<?) RETURNING service`)
      .bind(stamp,service,snapshot.month,threshold,cutoff).first();
    if(!claim) continue;
    try {
      const label=service==='ai'?'IA':'SEO';
      await env.EMAIL.send({from:env.AUTH_EMAIL_FROM,to:env.PLATFORM_ADMIN_EMAIL,
        subject:`Kit Volup AI · orçamento de ${label} em ${threshold}%`,
        text:`O consumo de ${label} atingiu ${threshold}% do limite operacional em ${snapshot.month}. Consulte https://kit.volupai.com/admin/ para os detalhes.`});
      await env.APP.prepare('UPDATE budget_alert SET notified_at=? WHERE service=? AND month_utc=? AND threshold=?')
        .bind(stamp,service,snapshot.month,threshold).run();
    } catch { console.error('Budget alert delivery requires review.',{service,threshold}); }
  }
}

export async function observabilitySummary(env,now=new Date()) {
  const since=new Date(now.getTime()-29*86400000).toISOString().slice(0,10);
  const [budget,alerts,vitals]=await Promise.all([
    budgetSnapshot(env,now),
    env.APP.prepare('SELECT service,month_utc,threshold,observed,budget,created_at,notified_at,last_attempt_at FROM budget_alert ORDER BY created_at DESC LIMIT 20').all(),
    env.APP.prepare('SELECT route,metric,bucket,SUM(samples) AS samples FROM web_vital_histogram WHERE day>=? GROUP BY route,metric,bucket').bind(since).all(),
  ]);
  const {summarizeVitals}=await import('./web-vitals-api.mjs');
  return {budget,alerts:alerts.results||[],vitals:summarizeVitals(vitals.results||[])};
}
