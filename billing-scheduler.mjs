import { abacateRefundCheckout, reconcileAbacateRow } from "./billing.mjs";
import { reconcileStripeRow, stripeRefundCharge } from "./stripe-billing.mjs";

async function reconcileRefunds(env) {
  const { results = [] } = await env.APP.prepare("SELECT * FROM financial_refund WHERE status IN ('requested','pending','unknown') ORDER BY updated_at ASC LIMIT 4").all();
  for (const row of results) {
    const mode = row.dev_mode ? "sandbox" : "production";
    try {
      let result;
      if (row.provider === "stripe") {
        result = await stripeRefundCharge(env, mode, row.payment_id, row.organization_id, row.operation_id, false);
      } else {
        const sub = await env.APP.prepare("SELECT external_id FROM abacate_subscription WHERE organization_id=? AND dev_mode=? AND checkout_id=?")
          .bind(row.organization_id, row.dev_mode, row.payment_id).first();
        if (!sub) throw new Error("checkout_missing");
        result = { status: await abacateRefundCheckout(env, mode, row.payment_id, sub.external_id, row.reason) };
      }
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

export async function reconcileScheduled(env) {
  if (!env.APP) return;
  const now = new Date().toISOString(), cutoff = new Date(Date.now() - 10 * 60000).toISOString();
  for (const [table, reconcile] of [["abacate_subscription", reconcileAbacateRow], ["stripe_subscription", reconcileStripeRow]]) {
    const { results = [] } = await env.APP.prepare(
      `SELECT * FROM ${table} WHERE status IN ('creating','pending','active','past_due') AND (last_reconciled_at IS NULL OR last_reconciled_at < ?) ORDER BY COALESCE(last_reconciled_at,created_at) LIMIT 4`
    ).bind(cutoff).all();
    for (const row of results) {
      const claim = await env.APP.prepare(`UPDATE ${table} SET last_reconciled_at=? WHERE id=? AND (last_reconciled_at IS NULL OR last_reconciled_at < ?)`)
        .bind(now, row.id, cutoff).run();
      if (!claim.meta?.changes) continue;
      try {
        const result = await reconcile(env, row);
        if (result?.status === "unknown" || (row.status === "active" && (!row.period_end || Date.parse(row.period_end) <= Date.now()))) {
          console.error("Billing reconciliation requires review.", { provider: table, id: row.id });
        }
      }
      catch { console.error("Scheduled billing reconciliation requires review.", { provider: table, id: row.id }); }
    }
  }
  await reconcileRefunds(env);
}
