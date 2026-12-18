// A submitted operation is never automatically resubmitted. An unknown outcome
// must be reconciled with the provider before any further charge for that cycle.
export async function reserveTransparentCycle(db, { organizationId, mode, cycleStart, amount, retryRejected=false }) {
  if (typeof organizationId !== 'string' || !organizationId || organizationId.length > 128 || !['sandbox','production'].includes(mode) ||
    typeof cycleStart !== 'string' || !Number.isFinite(Date.parse(cycleStart)) || new Date(cycleStart).toISOString() !== cycleStart ||
    !Number.isSafeInteger(amount) || amount < 100 || amount > 100000000) throw new Error('invalid_billing_cycle');
  const id=crypto.randomUUID(), reference='kit_'+crypto.randomUUID(), now=new Date().toISOString(), dev=mode==='sandbox'?1:0;
  const cutoff=new Date(Date.now()-24*3600000).toISOString();
  const inserted=await db.prepare(`INSERT OR IGNORE INTO transparent_billing_operation
    (id,organization_id,dev_mode,cycle_start,amount,reference,status,created_at,updated_at)
    SELECT ?,?,?,?,?,?,'reserved',?,? WHERE NOT EXISTS (SELECT 1 FROM transparent_billing_operation WHERE organization_id=? AND dev_mode=? AND cycle_start=?)
    OR (?=1 AND (SELECT COUNT(*) FROM transparent_billing_operation WHERE organization_id=? AND dev_mode=? AND cycle_start=?)<3
      AND NOT EXISTS (SELECT 1 FROM transparent_billing_operation WHERE organization_id=? AND dev_mode=? AND cycle_start=? AND (status!='rejected' OR updated_at>?)))`)
    .bind(id,organizationId,dev,cycleStart,amount,reference,now,now,organizationId,dev,cycleStart,retryRejected?1:0,
      organizationId,dev,cycleStart,organizationId,dev,cycleStart,cutoff).run();
  if (inserted.meta?.changes===1) return { id, reference, created:true, status:'reserved' };
  const existing=await db.prepare('SELECT id,reference,status,amount FROM transparent_billing_operation WHERE organization_id=? AND dev_mode=? AND cycle_start=? ORDER BY created_at DESC,rowid DESC LIMIT 1')
    .bind(organizationId,dev,cycleStart).first();
  if (!existing || existing.amount!==amount) throw new Error('billing_cycle_conflict');
  return { id:existing.id, reference:existing.reference, created:false, status:existing.status };
}

export async function claimTransparentSubmission(db, id, subscriptionId=null) {
  const result=await db.prepare(`UPDATE transparent_billing_operation SET status='submitted',updated_at=? WHERE id=? AND status='reserved'
    AND NOT EXISTS (SELECT 1 FROM transparent_payment_incident i WHERE i.organization_id=transparent_billing_operation.organization_id
      AND i.dev_mode=transparent_billing_operation.dev_mode AND i.status='disputed')
    AND NOT EXISTS (SELECT 1 FROM transparent_payment_incident i JOIN transparent_billing_operation o ON o.id=i.operation_id
      WHERE o.organization_id=transparent_billing_operation.organization_id AND o.dev_mode=transparent_billing_operation.dev_mode
      AND o.cycle_start=transparent_billing_operation.cycle_start AND i.status='refunded')
    AND (? IS NULL OR EXISTS (SELECT 1 FROM abacate_subscription s JOIN transparent_subscription_profile p ON p.subscription_id=s.id
      WHERE s.id=? AND s.organization_id=transparent_billing_operation.organization_id AND s.dev_mode=transparent_billing_operation.dev_mode
      AND s.billing_kind='transparent' AND s.status IN ('creating','active','past_due') AND s.cancel_requested_at IS NULL))`)
    .bind(new Date().toISOString(),id,subscriptionId,subscriptionId).run();
  return result.meta?.changes===1;
}

export async function settleTransparentOperation(db, id, status, providerChargeId=null) {
  if (!['unknown','approved','rejected'].includes(status) ||
    (status==='approved' && !/^card_[A-Za-z0-9_-]+$/.test(providerChargeId || '')) ||
    (providerChargeId!==null && !/^card_[A-Za-z0-9_-]+$/.test(providerChargeId))) throw new Error('invalid_billing_settlement');
  const result=await db.prepare(`UPDATE transparent_billing_operation SET status=?,provider_charge_id=COALESCE(provider_charge_id,?),updated_at=?
    WHERE id=? AND status IN ('submitted','unknown') AND (provider_charge_id IS NULL OR provider_charge_id=?)`)
    .bind(status,providerChargeId,new Date().toISOString(),id,providerChargeId).run();
  return result.meta?.changes===1;
}
