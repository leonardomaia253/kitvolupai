import { readBoundedText } from './request-body.mjs';
import { recordTransparentIncident } from './transparent-payment-incidents.mjs';

// The caller must authenticate the platform operator and reserve financial_refund.
export async function reconcileTransparentRefund(env,row,execute=false,fetcher=fetch) {
  const key=row.dev_mode?env.ABACATEPAY_API_KEY_SANDBOX:env.ABACATEPAY_API_KEY;
  if(typeof key!=='string' || !key.startsWith(row.dev_mode?'abc_dev_':'abc_prod_')) throw Error('billing_environment_mismatch');
  const op=await env.APP.prepare(`SELECT * FROM transparent_billing_operation WHERE organization_id=? AND dev_mode=?
    AND provider_charge_id=? AND status='approved'`).bind(row.organization_id,row.dev_mode,row.payment_id).first();
  if(!op) throw Error('payment_owner_mismatch');
  async function read(path,options={}) {
    const response=await fetcher('https://api.abacatepay.com/v2'+path,{...options,redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'}});
    const body=JSON.parse(await readBoundedText(response,65536));
    if(!response.ok || body.success!==true) throw Error('provider_outcome_unknown');
    return body.data;
  }
  const inspect=async()=>{
    const charge=await read('/transparents/get?id='+encodeURIComponent(row.payment_id));
    if(charge?.id!==row.payment_id || charge.devMode!==Boolean(row.dev_mode) || charge.amount!==op.amount || charge.currency!=='BRL' ||
      charge.metadata?.billingReference!==op.reference) throw Error('provider_payment_mismatch');
    return charge;
  };
  async function confirmRefund(charge) {
    const result=await recordTransparentIncident(env.APP,{
      event:'transparent.refunded',devMode:Boolean(row.dev_mode),data:{transparent:charge}
    });
    return result.matched ? 'succeeded' : 'unknown';
  }
  let charge=await inspect();
  if(charge.status==='REFUNDED') return confirmRefund(charge);
  if(!execute || !['APPROVED','PAID'].includes(charge.status) ||
    ['refundedAmount','amountRefunded','refundAmount'].some(key=>Object.hasOwn(charge,key) && charge[key]!==0)) return 'unknown';
  // Claim before POST. A timeout is reconciled through GET, never a second POST.
  const claim=await env.APP.prepare(`UPDATE financial_refund SET status='unknown',updated_at=?
    WHERE provider='abacatepay' AND dev_mode=? AND payment_id=? AND operation_id=? AND status='requested'`)
    .bind(new Date().toISOString(),row.dev_mode,row.payment_id,row.operation_id).run();
  if(!claim.meta?.changes) return 'unknown';
  try {
    await read('/transparents/refund',{method:'POST',body:JSON.stringify({id:row.payment_id,reason:row.reason})});
  } catch { return 'unknown'; }
  charge=await inspect();
  if(charge.status!=='REFUNDED') return 'unknown';
  return confirmRefund(charge);
}
