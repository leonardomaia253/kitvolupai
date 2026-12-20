// Card charges are not provider-managed subscriptions. Callers must durably claim
// each billing period before invoking this adapter and reconcile uncertain results.
import { readBoundedText } from './request-body.mjs';

export class TransparentChargeError extends Error {
  constructor(code, uncertain) { super(code); this.code = code; this.uncertain = uncertain; }
}

export async function chargeTransparentCard({ apiKey, mode, amount, token, cardToken, customer, reference }, fetcher = fetch) {
  const invalid = () => { throw new TransparentChargeError('invalid_charge_input', false); };
  if (!['sandbox','production'].includes(mode) || typeof apiKey !== 'string' || !apiKey.startsWith(mode === 'sandbox' ? 'abc_dev_' : 'abc_prod_') ||
    !Number.isSafeInteger(amount) || amount < 100 || amount > 100000000 || Boolean(token) === Boolean(cardToken) ||
    (token && (typeof token !== 'string' || !/^ctok_[A-Za-z0-9_-]{8,200}$/.test(token))) ||
    (cardToken && (typeof cardToken !== 'string' || !/^[A-Za-z0-9_-]{8,200}$/.test(cardToken) || (mode === 'production' && cardToken.startsWith('dev_')))) ||
    typeof reference !== 'string' || !/^[A-Za-z0-9_-]{12,100}$/.test(reference) ||
    !customer || typeof customer.name !== 'string' || !customer.name.trim() || customer.name.length > 150 ||
    typeof customer.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email) || customer.email.length > 150 ||
    typeof customer.taxId !== 'string' || !/^\d{11}(?:\d{3})?$/.test(customer.taxId.replace(/\D/g,'')) ||
    typeof customer.cellphone !== 'string' || !/^\d{10,13}$/.test(customer.cellphone.replace(/\D/g,''))) invalid();
  const data = { amount, ...(token ? { token } : { cardToken }), customer: {
    name: customer.name.trim(), email: customer.email, taxId: customer.taxId, cellphone: customer.cellphone,
  }, metadata: { billingReference: reference } };
  let response, body;
  try {
    response = await fetcher('https://api.abacatepay.com/v2/transparents/create', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'CARD', data }),
    });
    body = JSON.parse(await readBoundedText(response, 65536));
  } catch { throw new TransparentChargeError('provider_outcome_unknown', true); }
  if (!response.ok || body?.success !== true) {
    // Only explicit validation/authentication rejection is safe to classify as final.
    throw new TransparentChargeError('provider_rejected', !(body?.success === false && !body?.data && [400,401,403,422].includes(response.status)));
  }
  const result = body.data;
  if (!result || typeof result.id !== 'string' || !/^card_[A-Za-z0-9_-]+$/.test(result.id) || result.amount !== amount ||
    result.currency !== 'BRL' || result.devMode !== (mode === 'sandbox') || result.metadata?.billingReference !== reference ||
    !['APPROVED','PAID','PENDING','FAILED','REJECTED','CANCELLED'].includes(result.status)) {
    throw new TransparentChargeError('provider_response_mismatch', true);
  }
  const status = result.status === 'PAID' ? 'APPROVED' : result.status === 'FAILED' ? 'REJECTED' : result.status;
  return { id: result.id, status, cardToken: typeof result.cardToken === 'string' ? result.cardToken : null,
    lastFour: /^\d{4}$/.test(result.lastFour || '') ? result.lastFour : null };
}
