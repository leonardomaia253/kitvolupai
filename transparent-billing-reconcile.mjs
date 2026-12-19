import { readBoundedText } from './request-body.mjs';
import { sealCardToken } from './billing-card-vault.mjs';
import { settleTransparentOperation } from './transparent-billing-ledger.mjs';

// Never retry a charge based on absence in a paginated provider listing.
export async function reconcileTransparentOperation(db, { id, apiKey, vaultSecret }, fetcher=fetch) {
  const row=await db.prepare('SELECT * FROM transparent_billing_operation WHERE id=?').bind(id).first();
  if (!row || !['submitted','unknown'].includes(row.status)) return {status:row?.status || 'missing'};
  const mode=row.dev_mode===1?'sandbox':'production';
  if (typeof apiKey!=='string' || !apiKey.startsWith(mode==='sandbox'?'abc_dev_':'abc_prod_')) throw new Error('billing_environment_mismatch');
  const matches=new Map(), cursors=new Set(); let cursor;
  for(let page=0;page<10;page++) {
    const url=new URL('https://api.abacatepay.com/v2/transparents/list');
    url.searchParams.set('method','CARD'); url.searchParams.set('limit','100');
    if(cursor) url.searchParams.set('after',cursor);
    const response=await fetcher(url,{headers:{Authorization:`Bearer ${apiKey}`},redirect:'error',signal:AbortSignal.timeout(15000)});
    if(!response.ok) throw new Error('billing_reconciliation_unavailable');
    const body=JSON.parse(await readBoundedText(response,1024*1024));
    if(body.success!==true || !Array.isArray(body.data) || !body.pagination) throw new Error('billing_reconciliation_invalid');
    for(const item of body.data) if(item?.metadata?.billingReference===row.reference) matches.set(item.id,item);
    if(!body.pagination.hasMore) break;
    cursor=body.pagination.next;
    if(page===9 || typeof cursor!=='string' || cursors.has(cursor)) return {status:'unknown'};
    cursors.add(cursor);
  }
  if(matches.size!==1) return {status:'unknown'};
  const charge=[...matches.values()][0];
  if(!/^card_[A-Za-z0-9_-]+$/.test(charge.id || '') || charge.amount!==row.amount || charge.currency!=='BRL' ||
    charge.devMode!==(mode==='sandbox') || (row.provider_charge_id && row.provider_charge_id!==charge.id)) return {status:'unknown'};
  if(['FAILED','REJECTED'].includes(charge.status)) {
    const settled=await settleTransparentOperation(db,id,'rejected',charge.id);
    return {status:settled?'rejected':'unknown'};
  }
  if(!['APPROVED','PAID'].includes(charge.status) || !charge.cardToken) return {status:'unknown'};
  const cipher=await sealCardToken(vaultSecret,row.organization_id,mode,charge.cardToken);
  const result=await db.prepare(`UPDATE transparent_billing_operation SET status='approved',provider_charge_id=?,card_token_cipher=?,updated_at=?
    WHERE id=? AND status IN ('submitted','unknown') AND (provider_charge_id IS NULL OR provider_charge_id=?)`)
    .bind(charge.id,cipher,new Date().toISOString(),id,charge.id).run();
  if(result.meta?.changes!==1) return {status:'unknown'};
  return {status:'approved'};
}
