// Called only after webhook signature and environment validation.
export async function recordTransparentIncident(db,event) {
  const charge=event.data?.transparent;
  if(!charge || !/^card_[A-Za-z0-9_-]+$/.test(charge.id || '') ||
    typeof charge.metadata?.billingReference!=='string') return {matched:false};
  let status;
  if(event.event==='transparent.refunded' || event.event==='transparent.lost') {
    if(charge.status!=='REFUNDED') return {matched:false};
    status='refunded';
  } else if(event.event==='transparent.disputed') {
    status=charge.status==='UNDER_DISPUTE'?'disputed':charge.status==='PAID'?'resolved':charge.status==='REFUNDED'?'refunded':null;
  }
  const updated=charge.updatedAt;
  if (charge.currency !== undefined && charge.currency !== 'BRL') return {matched:false};
  // Never interpret an ambiguous refund as a full reversal.
  if (status==='refunded' && ['refundedAmount','amountRefunded','refundAmount'].some(
    key=>Object.hasOwn(charge,key) && charge[key]!==charge.amount
  )) return {matched:false};
  if(!status || charge.devMode!==event.devMode || !Number.isSafeInteger(charge.amount) ||
    typeof updated!=='string' || !Number.isFinite(Date.parse(updated)) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(updated)) return {matched:false};
  const op=await db.prepare(`SELECT id,organization_id FROM transparent_billing_operation WHERE reference=? AND dev_mode=?
    AND NOT EXISTS (SELECT 1 FROM transparent_payment_incident i WHERE i.operation_id=transparent_billing_operation.id AND i.provider_charge_id<>?) AND amount=? AND (provider_charge_id IS NULL OR provider_charge_id=?) AND status IN ('submitted','unknown','approved')`)
    .bind(charge.metadata.billingReference,event.devMode?1:0,charge.id,charge.amount,charge.id).first();
  if(!op) return {matched:false};
  const now=new Date().toISOString();
  await db.batch([
    db.prepare(`INSERT INTO transparent_payment_incident
      (operation_id,organization_id,dev_mode,provider_charge_id,status,provider_updated_at,updated_at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(operation_id) DO UPDATE SET status=excluded.status,provider_updated_at=excluded.provider_updated_at,updated_at=excluded.updated_at
      WHERE transparent_payment_incident.provider_charge_id=excluded.provider_charge_id AND transparent_payment_incident.status!='refunded' AND
      (excluded.provider_updated_at>transparent_payment_incident.provider_updated_at OR
        (excluded.provider_updated_at=transparent_payment_incident.provider_updated_at AND excluded.status='refunded'))`)
      .bind(op.id,op.organization_id,event.devMode?1:0,charge.id,status,new Date(updated).toISOString(),now),
    db.prepare(`UPDATE abacate_subscription SET status='cancelled',cancel_at_period_end=0,payment_grace_until=NULL,
      payment_retry_cancelled=0,cancel_requested_at=COALESCE(cancel_requested_at,?),updated_at=?
      WHERE billing_kind='transparent' AND organization_id=? AND dev_mode=? AND status IN ('creating','active','past_due')
      AND EXISTS (SELECT 1 FROM transparent_payment_incident i JOIN transparent_billing_operation o ON o.id=i.operation_id
        JOIN transparent_subscription_profile p ON p.subscription_id=abacate_subscription.id
        WHERE i.operation_id=? AND i.status='refunded' AND (o.cycle_start=abacate_subscription.current_period_start
          OR (abacate_subscription.status='creating' AND o.cycle_start=p.initial_cycle_start)))`)
      .bind(now,now,op.organization_id,event.devMode?1:0,op.id),
  ]);
  return {matched:true};
}
