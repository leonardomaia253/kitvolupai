import { PLAN_PRICE_CENTS } from './pricing-catalog.mjs';
import { billingConfigured } from './billing.mjs';

export const BILLING_WEBHOOK_EVENTS = ['subscription.completed', 'subscription.renewed', 'subscription.payment_failed', 'subscription.plan_changed', 'subscription.cancelled',
  'transparent.completed','transparent.refunded','transparent.disputed','transparent.lost'];
const EVENTS = BILLING_WEBHOOK_EVENTS;

// Explicit one-time deployment operation. Never retries an uncertain POST.
export async function registerMissingProductionWebhook(env, fetcher = fetch) {
  if (env.REGISTER_KIT_PRODUCTION_WEBHOOK_ONCE !== 'true' || env.APP_ORIGIN !== 'https://kit.volupai.com' ||
      !billingConfigured(env, 'production') || env.ABACATEPAY_WEBHOOK_SECRET.length < 32) return;
  const health = await checkBillingProvider(env, 'production', fetcher);
  if (health.product !== 'ok' || health.webhook !== 'missing') return;
  const now = new Date().toISOString();
  const claim = await env.APP.prepare("INSERT OR IGNORE INTO billing_webhook_registration (mode,status,updated_at) VALUES ('production','sending',?) RETURNING mode").bind(now).first();
  if (!claim) return;
  let status = 'unknown';
  try {
    const response = await fetcher('https://api.abacatepay.com/v2/webhooks/create', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { Authorization: `Bearer ${env.ABACATEPAY_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Kit Comercial Volup AI', endpoint: 'https://kit.volupai.com/api/webhooks/abacatepay', secret: env.ABACATEPAY_WEBHOOK_SECRET,
        events: [...EVENTS, 'subscription.trial_started'] }),
    });
    if (response.ok) {
      const verification = await checkBillingProvider(env, 'production', fetcher);
      if (verification.webhook === 'ok') status = 'confirmed';
    }
  } catch { /* A lost response must be reviewed before any further creation. */ }
  await env.APP.prepare("UPDATE billing_webhook_registration SET status=?,updated_at=? WHERE mode='production'").bind(status, new Date().toISOString()).run();
  await env.APP.prepare("UPDATE billing_provider_health SET next_check_at=? WHERE mode='production'").bind(now).run();
}
export async function checkBillingProvider(env, mode, fetcher = fetch) {
  if (!billingConfigured(env, mode)) return { product: 'not_configured', webhook: 'not_configured' };
  const sandbox = mode === 'sandbox';
  const key = sandbox ? env.ABACATEPAY_API_KEY_SANDBOX : env.ABACATEPAY_API_KEY;
  const productId = sandbox ? env.ABACATEPAY_PRO_PRODUCT_ID_SANDBOX : env.ABACATEPAY_PRO_PRODUCT_ID;
  let endpoint;
  try { endpoint = new URL('/api/webhooks/abacatepay', env.APP_ORIGIN).href; } catch { return { product: 'invalid_origin', webhook: 'invalid_origin' }; }
  async function read(path, params) {
    const url = new URL('https://api.abacatepay.com/v2' + path);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    try {
      const response = await fetcher(url, { headers: { Authorization: `Bearer ${key}` }, redirect: 'error', signal: AbortSignal.timeout(12000) });
      if (!response.ok) return { error: `http_${response.status}` };
      const data = await response.json();
      return data.success === true && !data.error ? { data: data.data, pagination: data.pagination } : { error: 'invalid_response' };
    } catch { return { error: 'unavailable' }; }
  }
  const [product, hooks] = await Promise.all([
    read('/products/get', { id: productId }), read('/webhooks/list', { search: endpoint, limit: 100 }),
  ]);
  const p = product.data;
  const productStatus = product.error || (p?.id === productId && p.devMode === sandbox && p.status === 'ACTIVE' && p.currency === 'BRL' && p.price === PLAN_PRICE_CENTS && String(p.cycle).toUpperCase() === 'MONTHLY' ? 'ok' : 'mismatch');
  const matches = Array.isArray(hooks.data) ? hooks.data.filter(h => h.endpoint === endpoint && h.devMode === sandbox) : [];
  const missingEvents = matches.length === 1 && matches[0].v2 === true
    ? EVENTS.filter(event => !Array.isArray(matches[0].events) || !matches[0].events.includes(event)) : [];
  const webhook = hooks.error || (!Array.isArray(hooks.data) ? 'invalid_response' : matches.length === 0 ? (hooks.pagination?.hasMore ? 'incomplete_list' : 'missing') : matches.length > 1 ? 'duplicate' : matches[0].v2 !== true ? 'wrong_version' : missingEvents.length === 0 ? 'ok' : 'missing_events');
  return { product: productStatus, webhook, ...(webhook === 'missing_events' ? { missingEvents } : {}) };
}

export async function refreshBillingHealth(env) {
  if (!env.APP) return;
  const now = new Date().toISOString(), next = new Date(Date.now() + 86400000).toISOString();
  for (const mode of ['sandbox', 'production']) {
    const claimed = await env.APP.prepare('INSERT INTO billing_provider_health (mode,next_check_at) VALUES (?,?) ON CONFLICT(mode) DO UPDATE SET next_check_at=excluded.next_check_at WHERE billing_provider_health.next_check_at<=? RETURNING mode')
      .bind(mode, next, now).first();
    if (!claimed) continue;
    const result = await checkBillingProvider(env, mode);
    await env.APP.prepare('UPDATE billing_provider_health SET checked_at=?,result=? WHERE mode=? AND next_check_at=?')
      .bind(now, JSON.stringify(result), mode, next).run();
  }
}
