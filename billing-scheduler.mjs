import { abacateRefundCheckout, reconcileAbacateRow } from "./billing.mjs";

async function reconcileRefunds(env) {
  const cutoff = new Date(Date.now() - 15 * 60000).toISOString();
  const { results = [] } = await env.APP.prepare("SELECT * FROM financial_refund WHERE provider='abacatepay' AND status IN ('requested','pending','unknown') AND updated_at<=? ORDER BY updated_at ASC LIMIT 2").bind(cutoff).all();
  for (const row of results) {
    const mode = row.dev_mode ? "sandbox" : "production";
    try {
      if(row.payment_id.startsWith('card_')) {
        const {reconcileTransparentRefund}=await import('./transparent-refunds.mjs');
        const result=await reconcileTransparentRefund(env,row,false);
        await env.APP.prepare("UPDATE financial_refund SET status=?,updated_at=? WHERE operation_id=? AND status!='succeeded'")
          .bind(result==='succeeded'?'succeeded':'unknown',new Date().toISOString(),row.operation_id).run();
        continue;
      }
      const sub = await env.APP.prepare("SELECT external_id FROM abacate_subscription WHERE organization_id=? AND dev_mode=? AND checkout_id=?")
        .bind(row.organization_id, row.dev_mode, row.payment_id).first();
      if (!sub) throw new Error("checkout_missing");
      const result = { status: await abacateRefundCheckout(env, mode, row.payment_id, sub.external_id, row.reason) };
      const status = result.status === "manual_required" || result.status === "unknown" ? "pending" : result.status;
      await env.APP.prepare("UPDATE financial_refund SET status=?,provider_refund_id=COALESCE(?,provider_refund_id),updated_at=? WHERE provider=? AND dev_mode=? AND payment_id=? AND status IN ('requested','pending','unknown')")
        .bind(status, result.id || null, new Date().toISOString(), row.provider, row.dev_mode, row.payment_id).run();
    } catch {
      await env.APP.prepare("UPDATE financial_refund SET updated_at=? WHERE provider=? AND dev_mode=? AND payment_id=?")
        .bind(new Date().toISOString(), row.provider, row.dev_mode, row.payment_id).run();
      console.error("Refund reconciliation requires review.", { operation: row.operation_id });
    }
  }
}

export const BILLING_BATCH_SIZE = 12;
export const BILLING_CONCURRENCY = 3;

export async function reconcileScheduled(env, { includeRefunds = true } = {}) {
  if (!env.APP) return;
  const stats = { processed: 0, reviewRequired: 0 };
  const now = new Date().toISOString(), cutoff = new Date(Date.now() - 10 * 60000).toISOString();
  const activeCutoff = new Date(Date.now() - 24 * 3600000).toISOString();
  const nearRenewal = new Date(Date.now() + 3600000).toISOString();
  const due = "(last_reconciled_at IS NULL OR last_reconciled_at < CASE WHEN status='active' AND period_end>? THEN ? ELSE ? END)";
  for (const [table, reconcile] of [["abacate_subscription", reconcileAbacateRow]]) {
    const select = async (priority) => (await env.APP.prepare(
      `SELECT * FROM ${table} WHERE status IN ('creating','pending','active','past_due') AND COALESCE(billing_kind,'hosted')='hosted' AND ${due} AND ${priority} ORDER BY COALESCE(last_reconciled_at,created_at) LIMIT ?`
    ).bind(nearRenewal, activeCutoff, cutoff, nearRenewal, BILLING_BATCH_SIZE).all()).results || [];
    const urgent = await select("(status!='active' OR period_end IS NULL OR period_end<=?)");
    const stable = await select("(status='active' AND period_end>?)");
    const results = urgent.slice(0, 4);
    results.push(...stable.slice(0, BILLING_BATCH_SIZE - results.length));
    results.push(...urgent.slice(4, 4 + BILLING_BATCH_SIZE - results.length));
    let index = 0;
    async function processNext() {
      while (index < results.length) {
        const row = results[index++];
        try {
          const claim = await env.APP.prepare(`UPDATE ${table} SET last_reconciled_at=? WHERE id=? AND status IN ('creating','pending','active','past_due') AND ${due}`)
            .bind(now, row.id, nearRenewal, activeCutoff, cutoff).run();
          if (!claim.meta?.changes) continue;
          stats.processed++;
          const result = await reconcile(env, row);
          let expired = false;
          if (row.status === 'active' && (!row.period_end || Date.parse(row.period_end) <= Date.now())) {
            const current = await env.APP.prepare('SELECT status,period_end FROM abacate_subscription WHERE id=?').bind(row.id).first();
            expired = current?.status === 'active' && (!current.period_end || Date.parse(current.period_end) <= Date.now());
          }
          if (result?.status === "unknown" || expired) {
            stats.reviewRequired++;
            console.error("Billing reconciliation requires review.", { provider: table, id: row.id });
          }
        } catch (error) { stats.reviewRequired++; console.error("Scheduled billing reconciliation requires review.", { provider: table, id: row.id, reason: error?.name || 'Error' }); }
        }
    }
    await Promise.all(Array.from({ length: Math.min(BILLING_CONCURRENCY, results.length) }, processNext));
  }
  if (includeRefunds) await reconcileRefunds(env);
  return stats;
}

export async function recordBillingSchedulerHealth(env, scheduledTime, stats) {
  if (!env.APP || !stats) return;
  await env.APP.prepare(`INSERT INTO billing_scheduler_health (id,scheduled_at,completed_at,processed,review_required) VALUES ('billing',?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET scheduled_at=excluded.scheduled_at,completed_at=excluded.completed_at,processed=excluded.processed,review_required=excluded.review_required
    WHERE excluded.scheduled_at >= billing_scheduler_health.scheduled_at`)
    .bind(new Date(scheduledTime).toISOString(), new Date().toISOString(), stats.processed, stats.reviewRequired).run();
}
