// The global checkout mode controls new purchases. Paid production access
// remains valid when the operator switches the checkout to sandbox.
export async function findEntitlement(env, organizationId, mode, now = new Date().toISOString()) {
  return env.APP.prepare(`SELECT id,current_period_start,access_until,dev_mode FROM billing_entitlement
    WHERE organization_id=? AND (dev_mode=0 OR (dev_mode=1 AND ?=1))
      AND current_period_start IS NOT NULL AND current_period_start<=? AND access_until>?
    ORDER BY dev_mode ASC,created_at DESC LIMIT 1`)
    .bind(organizationId, mode === 'sandbox' ? 1 : 0, now, now).first();
}
