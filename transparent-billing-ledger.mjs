// A submitted operation is never automatically resubmitted. An unknown outcome
// must be reconciled with the provider before any further charge for that cycle.
export async function reserveTransparentCycle(db, { organizationId, mode, cycleStart, amount }) {
  if (typeof organizationId !== 'string' || !organizationId || organizationId.length > 128 || !['sandbox','production'].includes(mode) ||
    typeof cycleStart !== 'string' || !Number.isFinite(Date.parse(cycleStart)) || new Date(cycleStart).toISOString() !== cycleStart ||
    !Number.isSafeInteger(amount) || amount < 100 || amount > 100000000) throw new Error('invalid_billing_cycle');
  const id=crypto.randomUUID(), reference='kit_'+crypto.randomUUID(), now=new Date().toISOString(), dev=mode==='sandbox'?1:0;
  const inserted=await db.prepare(`INSERT OR IGNORE INTO transparent_billing_operation
    (id,organization_id,dev_mode,cycle_start,amount,reference,status,created_at,updated_at) VALUES (?,?,?,?,?,?,'reserved',?,?)`)
    .bind(id,organizationId,dev,cycleStart,amount,reference,now,now).run();
  if (inserted.meta?.changes===1) return { id, reference, created:true, status:'reserved' };
  const existing=await db.prepare('SELECT id,reference,status,amount FROM transparent_billing_operation WHERE organization_id=? AND dev_mode=? AND cycle_start=?')
    .bind(organizationId,dev,cycleStart).first();
  if (!existing || existing.amount!==amount) throw new Error('billing_cycle_conflict');
  return { id:existing.id, reference:existing.reference, created:false, status:existing.status };
}

export async function claimTransparentSubmission(db, id) {
  const result=await db.prepare("UPDATE transparent_billing_operation SET status='submitted',updated_at=? WHERE id=? AND status='reserved'")
    .bind(new Date().toISOString(),id).run();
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
