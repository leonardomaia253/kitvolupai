import { chargeTransparentCard } from './abacate-transparent.mjs';
import { sealCardToken } from './billing-card-vault.mjs';
import { reserveTransparentCycle, claimTransparentSubmission, settleTransparentOperation } from './transparent-billing-ledger.mjs';

// Internal orchestration only. Callers must authenticate the organization, enforce
// consent, and select the price, period and credentials on the server.
export async function submitTransparentCycle(db, input, charge = chargeTransparentCard) {
  const { organizationId, mode, cycleStart, amount, vaultSecret, apiKey, customer, token, cardToken, subscriptionId } = input;
  // Validate vault configuration before any external financial side effect.
  await sealCardToken(vaultSecret, organizationId, mode, 'vault_probe');
  const operation = await reserveTransparentCycle(db, { organizationId, mode, cycleStart, amount, retryRejected:input.retryRejected===true });
  if (!await claimTransparentSubmission(db, operation.id, subscriptionId)) {
    const current=await db.prepare('SELECT status FROM transparent_billing_operation WHERE id=?').bind(operation.id).first();
    return { id:operation.id, status:current?.status || 'unknown', submitted:false };
  }
  let result;
  try { result=await charge({ apiKey, mode, amount, customer, token, cardToken, reference:operation.reference }); }
  catch (error) {
    const status=error?.uncertain === false ? 'rejected' : 'unknown';
    await settleTransparentOperation(db,operation.id,status);
    return {id:operation.id,status,submitted:true};
  }
  if (result.status === 'APPROVED' && result.cardToken) {
    try {
      const cipher=await sealCardToken(vaultSecret,organizationId,mode,result.cardToken);
      const saved=await db.prepare("UPDATE transparent_billing_operation SET status='approved',provider_charge_id=?,card_token_cipher=?,updated_at=? WHERE id=? AND status IN ('submitted','unknown') AND (provider_charge_id IS NULL OR provider_charge_id=?)")
        .bind(result.id,cipher,new Date().toISOString(),operation.id,result.id).run();
      if (saved.meta?.changes!==1) throw new Error('billing_settlement_conflict');
      return {id:operation.id,status:'approved',submitted:true};
    } catch {
      await settleTransparentOperation(db,operation.id,'unknown',result.id);
      return {id:operation.id,status:'unknown',submitted:true};
    }
  }
  const status=result.status==='REJECTED'?'rejected':'unknown';
  await settleTransparentOperation(db,operation.id,status,result.id);
  return {id:operation.id,status,submitted:true};
}
