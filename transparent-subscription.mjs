import { PLAN_PRICE_CENTS } from './pricing-catalog.mjs';
import { addCycle } from './billing.mjs';
import { sealBillingCustomer, openBillingCustomer, openCardToken } from './billing-card-vault.mjs';
import { submitTransparentCycle } from './transparent-billing-submit.mjs';
import { reconcileTransparentOperation } from './transparent-billing-reconcile.mjs';

export const TRANSPARENT_MONTHLY_AMOUNT=PLAN_PRICE_CENTS;

// A crash before submission must not permanently occupy the one-open-subscription slot.
// The conditional update races safely with claimTransparentSubmission, which checks
// the subscription status in the same database write as the submission claim.
export async function recoverAbandonedTransparentSignup(env, subscriptionId) {
  const cutoff=new Date(Date.now()-15*60000).toISOString(), now=new Date().toISOString();
  const result=await env.APP.prepare(`UPDATE abacate_subscription SET status='failed',updated_at=?
    WHERE id=? AND billing_kind='transparent' AND status='creating' AND created_at<?
    AND EXISTS (SELECT 1 FROM transparent_subscription_profile p WHERE p.subscription_id=abacate_subscription.id)
    AND NOT EXISTS (SELECT 1 FROM transparent_billing_operation o JOIN transparent_subscription_profile p
      ON p.subscription_id=abacate_subscription.id AND p.initial_cycle_start=o.cycle_start
      WHERE o.organization_id=abacate_subscription.organization_id AND o.dev_mode=abacate_subscription.dev_mode
      AND o.status IN ('submitted','unknown','approved'))`).bind(now,subscriptionId,cutoff).run();
  return result.meta?.changes===1;
}

// The caller must authenticate an organization owner/admin and record legal acceptance.
export async function createTransparentSubscription(env, { organizationId, userId, mode, customer, token, consent }, charge) {
  if(consent!==true || !['sandbox','production'].includes(mode) || !userId) throw new Error('billing_consent_required');
  const vaultSecret=env.BILLING_VAULT_KEY, apiKey=mode==='sandbox'?env.ABACATEPAY_API_KEY_SANDBOX:env.ABACATEPAY_API_KEY;
  if(typeof apiKey!=='string' || !apiKey.startsWith(mode==='sandbox'?'abc_dev_':'abc_prod_')) throw new Error('billing_environment_mismatch');
  const cipher=await sealBillingCustomer(vaultSecret,organizationId,mode,customer);
  const id=crypto.randomUUID(), now=new Date().toISOString(), amount=TRANSPARENT_MONTHLY_AMOUNT, dev=mode==='sandbox'?1:0;
  await env.APP.batch([
    env.APP.prepare(`INSERT INTO abacate_subscription (id,organization_id,external_id,status,dev_mode,billing_kind,cycle,amount,created_at,updated_at)
      VALUES (?,?,?,'creating',?,'transparent','MONTHLY',?,?,?)`).bind(id,organizationId,'kit_'+id,dev,amount,now,now),
    env.APP.prepare(`INSERT INTO transparent_subscription_profile (subscription_id,customer_cipher,consent_user_id,consent_at,consent_amount,initial_cycle_start,updated_at)
      VALUES (?,?,?,?,?,?,?)`).bind(id,cipher,userId,now,amount,now,now),
  ]);
  const result=await submitTransparentCycle(env.APP,{subscriptionId:id,organizationId,mode,cycleStart:now,amount,vaultSecret,apiKey,customer,token},charge);
  if(result.status==='approved') await applyTransparentPeriod(env,id,result.id);
  if(result.status==='rejected') await env.APP.prepare("UPDATE abacate_subscription SET status='failed',updated_at=? WHERE id=? AND status='creating'").bind(new Date().toISOString(),id).run();
  return {id,status:result.status};
}

export async function applyTransparentPeriod(env, subscriptionId, operationId) {
  const row=await env.APP.prepare(`SELECT s.organization_id,s.dev_mode,s.status,s.current_period_start,s.period_end,s.cancel_requested_at,
    p.consent_amount,p.initial_cycle_start,o.cycle_start,o.amount,o.status AS operation_status,o.card_token_cipher
    FROM abacate_subscription s JOIN transparent_subscription_profile p ON p.subscription_id=s.id
    JOIN transparent_billing_operation o ON o.organization_id=s.organization_id AND o.dev_mode=s.dev_mode
    WHERE s.id=? AND s.billing_kind='transparent' AND o.id=?`).bind(subscriptionId,operationId).first();
  if(!row || row.operation_status!=='approved' || !row.card_token_cipher || row.amount!==row.consent_amount || row.cancel_requested_at ||
    !['creating','active','past_due'].includes(row.status)) return false;
  if(row.status==='creating' ? row.cycle_start!==row.initial_cycle_start : row.cycle_start!==row.period_end) return false;
  const end=addCycle(row.cycle_start,'MONTHLY'); if(!end) return false;
  const result=await env.APP.prepare(`UPDATE abacate_subscription SET status='active',current_period_start=?,period_end=?,payment_grace_until=NULL,
    payment_retry_cancelled=0,updated_at=? WHERE id=? AND billing_kind='transparent' AND status IN ('creating','active','past_due')
    AND cancel_requested_at IS NULL AND (period_end=? OR (status='creating' AND period_end IS NULL))
    AND NOT EXISTS (SELECT 1 FROM transparent_payment_incident WHERE operation_id=? AND status IN ('disputed','refunded'))`)
    .bind(row.cycle_start,end,new Date().toISOString(),subscriptionId,row.cycle_start,operationId).run();
  return result.meta?.changes===1;
}

export async function renewTransparentSubscription(env, subscriptionId, charge) {
  const row=await env.APP.prepare(`SELECT s.*,p.customer_cipher,p.consent_amount,p.initial_cycle_start FROM abacate_subscription s
    JOIN transparent_subscription_profile p ON p.subscription_id=s.id WHERE s.id=? AND s.billing_kind='transparent'`).bind(subscriptionId).first();
  if(!row || !['active','past_due'].includes(row.status) || row.cancel_requested_at || !row.period_end || Date.parse(row.period_end)>Date.now()) return {status:'not_due'};
  if(Date.now()-Date.parse(row.period_end)>7*86400000) return {status:'review_required'};
  const mode=row.dev_mode?'sandbox':'production', apiKey=row.dev_mode?env.ABACATEPAY_API_KEY_SANDBOX:env.ABACATEPAY_API_KEY;
  if(mode==='production' && env.TRANSPARENT_BILLING_PRODUCTION_ENABLED!=='true') return {status:'review_required'};
  const initial=await env.APP.prepare(`SELECT card_token_cipher FROM transparent_billing_operation WHERE organization_id=? AND dev_mode=? AND cycle_start=? AND status='approved'`)
    .bind(row.organization_id,row.dev_mode,row.initial_cycle_start).first();
  if(!initial?.card_token_cipher) throw new Error('billing_card_missing');
  const customer=await openBillingCustomer(env.BILLING_VAULT_KEY,row.organization_id,mode,row.customer_cipher);
  const cardToken=await openCardToken(env.BILLING_VAULT_KEY,row.organization_id,mode,initial.card_token_cipher);
  const result=await submitTransparentCycle(env.APP,{subscriptionId,organizationId:row.organization_id,mode,cycleStart:row.period_end,
    amount:row.consent_amount,vaultSecret:env.BILLING_VAULT_KEY,apiKey,customer,cardToken,retryRejected:true},charge);
  if(result.status==='approved') await applyTransparentPeriod(env,subscriptionId,result.id);
  return result;
}

export async function reconcileTransparentSubscription(env, subscriptionId, fetcher) {
  const row=await env.APP.prepare(`SELECT o.id,o.dev_mode,o.status FROM transparent_billing_operation o JOIN abacate_subscription s
    ON s.organization_id=o.organization_id AND s.dev_mode=o.dev_mode WHERE s.id=? AND s.billing_kind='transparent'
    AND (o.cycle_start=s.period_end OR (s.status='creating' AND o.cycle_start=(SELECT initial_cycle_start FROM transparent_subscription_profile WHERE subscription_id=s.id)))
    AND o.status IN ('submitted','unknown','approved') ORDER BY o.created_at DESC LIMIT 1`).bind(subscriptionId).first();
  if(!row) return {status:'missing'};
  if(row.status==='approved') { await applyTransparentPeriod(env,subscriptionId,row.id); return {status:'approved'}; }
  const apiKey=row.dev_mode?env.ABACATEPAY_API_KEY_SANDBOX:env.ABACATEPAY_API_KEY;
  const result=await reconcileTransparentOperation(env.APP,{id:row.id,apiKey,vaultSecret:env.BILLING_VAULT_KEY},fetcher);
  if(result.status==='approved') await applyTransparentPeriod(env,subscriptionId,row.id);
  if(result.status==='rejected') await env.APP.prepare(`UPDATE abacate_subscription SET status='failed',updated_at=?
    WHERE id=? AND billing_kind='transparent' AND status='creating' AND cancel_requested_at IS NULL`)
    .bind(new Date().toISOString(),subscriptionId).run();
  return result;
}

// A completion notification only triggers a fresh provider reconciliation.
// The notification itself never grants access.
export async function reconcileTransparentCompletion(env, event, fetcher) {
  const charge = event.data?.transparent, reference = charge?.metadata?.billingReference;
  if (typeof reference !== 'string' || !/^kit_[0-9a-f-]{36}$/i.test(reference)) return 'unrelated';
  if (!/^card_[A-Za-z0-9_-]+$/.test(charge.id || '') || !Number.isSafeInteger(charge.amount) ||
      charge.devMode !== event.devMode || !['PAID','APPROVED'].includes(charge.status)) return 'review';
  const row = await env.APP.prepare(`SELECT o.id,o.status,s.id AS subscription_id FROM transparent_billing_operation o
    JOIN abacate_subscription s ON s.organization_id=o.organization_id AND s.dev_mode=o.dev_mode
    JOIN transparent_subscription_profile p ON p.subscription_id=s.id
    WHERE o.reference=? AND o.dev_mode=? AND o.amount=? AND s.billing_kind='transparent'
    AND (o.provider_charge_id IS NULL OR o.provider_charge_id=?)
    AND (o.cycle_start=s.period_end OR (s.status='creating' AND o.cycle_start=p.initial_cycle_start)
      OR (o.status='approved' AND o.cycle_start=s.current_period_start)) LIMIT 1`)
    .bind(reference,event.devMode?1:0,charge.amount,charge.id).first();
  if (!row) return 'review';
  if (row.status==='approved') return 'confirmed';
  if (!['submitted','unknown'].includes(row.status)) return 'review';
  const result = await reconcileTransparentSubscription(env,row.subscription_id,fetcher);
  return result.status==='approved' ? 'confirmed' : 'review';
}
