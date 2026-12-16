import { reconcileAbacateRow } from "./billing.mjs";
import { reconcileStripeRow } from "./stripe-billing.mjs";

export async function reconcileScheduled(env) {
  if (!env.APP) return;
  const now = new Date().toISOString(), cutoff = new Date(Date.now() - 10 * 60000).toISOString();
  for (const [table, reconcile] of [["abacate_subscription", reconcileAbacateRow], ["stripe_subscription", reconcileStripeRow]]) {
    const { results = [] } = await env.APP.prepare(
      `SELECT * FROM ${table} WHERE status IN ('creating','pending','active','past_due') AND (last_reconciled_at IS NULL OR last_reconciled_at < ?) ORDER BY COALESCE(last_reconciled_at,created_at) LIMIT 15`
    ).bind(cutoff).all();
    for (const row of results) {
      const claim = await env.APP.prepare(`UPDATE ${table} SET last_reconciled_at=? WHERE id=? AND (last_reconciled_at IS NULL OR last_reconciled_at < ?)`)
        .bind(now, row.id, cutoff).run();
      if (!claim.meta?.changes) continue;
      try { await reconcile(env, row); }
      catch { console.error("Scheduled billing reconciliation requires review.", { provider: table, id: row.id }); }
    }
  }
}
