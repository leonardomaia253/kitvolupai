import Stripe from "stripe";
import { getBillingMode, getContext } from "./billing.mjs";
import { hasCurrentLegalAcceptance, recordCurrentLegalAcceptance } from "./legal.mjs";

const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Cookie" } });
const fail = (error, status) => reply({ error }, status);
function settings(env, mode) {
  const suffix = mode === "sandbox" ? "_SANDBOX" : "";
  const key = env["STRIPE_SECRET_KEY" + suffix], secret = env["STRIPE_WEBHOOK_SECRET" + suffix], price = env["STRIPE_PRICE_ID" + suffix];
  if (!key || !secret || !price || !key.startsWith(mode === "sandbox" ? "sk_test_" : "sk_live_") || !price.startsWith("price_")) return null;
  return { secret, price, client: new Stripe(key, { apiVersion: "2024-06-20", httpClient: Stripe.createFetchHttpClient(), maxNetworkRetries: 0 }) };
}
export function stripeConfigured(env, mode) { return Boolean(settings(env, mode)); }
export async function stripeRefundCharge(env, mode, paymentId, organizationId, operationId, execute = false) {
  const config = settings(env, mode);
  if (!config || !organizationId || !/^ch_[A-Za-z0-9]+$/.test(paymentId)) throw new Error("invalid_refund");
  const charge = await config.client.charges.retrieve(paymentId);
  if (charge.livemode !== (mode === "production") || !charge.paid || typeof charge.invoice !== "string") throw new Error("charge_mismatch");
  const invoice = await config.client.invoices.retrieve(charge.invoice);
  const owner = await env.APP.prepare("SELECT id FROM stripe_subscription WHERE organization_id=? AND dev_mode=? AND provider_subscription_id=? LIMIT 1")
    .bind(organizationId, mode === "sandbox" ? 1 : 0, invoice.subscription || "").first();
  if (!owner) throw new Error("invoice_owner_mismatch");
  const refunds = await config.client.refunds.list({ charge: paymentId, limit: 100 });
  const existing = refunds.data.find(item => item.metadata?.kit_refund_operation === operationId);
  if (existing) return { id: existing.id, status: existing.status === "succeeded" ? "succeeded" : existing.status === "failed" || existing.status === "canceled" ? "failed" : "pending" };
  if (charge.refunded) return { status: "succeeded" };
  if (charge.amount_refunded > 0) throw new Error("partial_refund_requires_review");
  if (!execute) return { status: "unknown" };
  const refund = await config.client.refunds.create({ charge: paymentId, metadata: { kit_refund_operation: operationId } }, { idempotencyKey: `kit-refund-${operationId}` });
  return { id: refund.id, status: refund.status === "succeeded" ? "succeeded" : refund.status === "failed" ? "failed" : "pending" };
}
const iso = seconds => Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : null;
export function stripeStatus(sub) {
  if (sub.status === "canceled" || sub.status === "incomplete_expired") return "cancelled";
  if (["past_due", "unpaid", "paused"].includes(sub.status)) return "past_due";
  if (sub.status === "active" && sub.latest_invoice && typeof sub.latest_invoice === "object" && sub.latest_invoice.paid === true) return "active";
  return "pending";
}
async function reconcileSubscription(env, config, mode, subscriptionId, expectedId) {
  const sub = await config.client.subscriptions.retrieve(subscriptionId, { expand: ["latest_invoice"] });
  const id = sub.metadata?.kit_subscription_id;
  if (!id || (expectedId && id !== expectedId) || sub.livemode !== (mode === "production")) throw new Error("stripe_subscription_mismatch");
  const row = await env.APP.prepare("SELECT id,organization_id,provider_subscription_id,status FROM stripe_subscription WHERE id=? AND dev_mode=?").bind(id, mode === "sandbox" ? 1 : 0).first();
  if (!row || sub.metadata?.organization_id !== row.organization_id || (row.provider_subscription_id && row.provider_subscription_id !== sub.id)) throw new Error("stripe_owner_mismatch");
  if (!sub.items?.data?.some(item => item.price?.id === config.price)) throw new Error("stripe_price_mismatch");
  const status = stripeStatus(sub);
  // A terminal local cancellation cannot be reversed by delayed webhook delivery.
  if (row.status === "cancelled" && status !== "cancelled") return "cancelled";
  await env.APP.prepare("UPDATE stripe_subscription SET provider_subscription_id=?,status=?,current_period_start=?,period_end=?,cancel_at_period_end=?,updated_at=? WHERE id=?")
    .bind(sub.id, status, iso(sub.current_period_start), iso(sub.current_period_end), sub.cancel_at_period_end ? 1 : 0, new Date().toISOString(), id).run();
  return status;
}
async function reconcileSession(env, config, mode, row) {
  const session = await config.client.checkout.sessions.retrieve(row.checkout_id);
  if (session.livemode !== (mode === "production") || session.metadata?.kit_subscription_id !== row.id || session.metadata?.organization_id !== row.organization_id) throw new Error("stripe_session_mismatch");
  if (session.status === "expired") {
    await env.APP.prepare("UPDATE stripe_subscription SET status='failed',updated_at=? WHERE id=? AND status IN ('creating','pending')").bind(new Date().toISOString(), row.id).run();
    return "failed";
  }
  if (typeof session.subscription === "string") return reconcileSubscription(env, config, mode, session.subscription, row.id);
  return "pending";
}
export async function reconcileStripeRow(env, row) {
  const mode = row.dev_mode ? "sandbox" : "production", config = settings(env, mode);
  if (!config) return;
  if (row.provider_subscription_id) return reconcileSubscription(env, config, mode, row.provider_subscription_id, row.id);
  if (row.checkout_id) return reconcileSession(env, config, mode, row);
}
export async function stripeAction(request, env, url, action) {
  const context = await getContext(request, env, url);
  if (context.response) return context.response;
  const mode = await getBillingMode(env), config = settings(env, mode);
  if (!config) return fail("Stripe ainda não está configurado.", 503);
  if (action === "checkout" && mode === "production" && env.BILLING_PRODUCTION_ENABLED !== "true") return fail("Cobranças de produção aguardam validação operacional.", 503);
  const org = context.member.id, dev = mode === "sandbox" ? 1 : 0;
  if (action === "checkout") {
    if (!await hasCurrentLegalAcceptance(env, context.userId)) {
      if (!context.acceptLegal) return fail("Aceite os Termos e a Política de Privacidade.", 428);
      await recordCurrentLegalAcceptance(env, context.userId);
    }
    let row = await env.APP.prepare("SELECT * FROM stripe_subscription WHERE organization_id=? AND status IN ('creating','pending','active','past_due')").bind(org).first();
    if (!row) {
      const id = crypto.randomUUID(), now = new Date().toISOString();
      try {
        await env.APP.prepare("INSERT INTO stripe_subscription (id,organization_id,status,dev_mode,created_at,updated_at) VALUES (?,?,'creating',?,?,?)").bind(id, org, dev, now, now).run();
      } catch { return fail("Já existe uma assinatura ou checkout para esta organização.", 409); }
      row = { id, organization_id: org, status: "creating", created_at: now, dev_mode: dev };
    }
    if (row.dev_mode !== dev || ["active", "past_due"].includes(row.status)) return fail("Esta organização já possui uma assinatura aberta.", 409);
    if (row.checkout_id) {
      const status = await reconcileSession(env, config, mode, row);
      if (status !== "pending") return fail("O checkout mudou de estado. Atualize sua conta.", 409);
      return reply({ checkoutUrl: row.checkout_url });
    }
    if (Date.now() - Date.parse(row.created_at) > 20 * 3600000) return fail("Checkout pendente de conciliação manual. Não crie outra cobrança.", 409);
    try {
      const metadata = { kit_subscription_id: row.id, organization_id: org };
      const session = await config.client.checkout.sessions.create({
        mode: "subscription", line_items: [{ price: config.price, quantity: 1 }],
        success_url: `${url.origin}/conta/?billing=success`, cancel_url: `${url.origin}/conta/?billing=cancelled`,
        metadata, subscription_data: { metadata },
      }, { idempotencyKey: `kit-checkout-${row.id}` });
      if (!session.url || !session.url.startsWith("https://checkout.stripe.com/")) throw new Error("invalid_checkout_url");
      await env.APP.prepare("UPDATE stripe_subscription SET checkout_id=?,checkout_url=?,status='pending',updated_at=? WHERE id=? AND status='creating'").bind(session.id, session.url, new Date().toISOString(), row.id).run();
      return reply({ checkoutUrl: session.url });
    } catch { return fail("Checkout em conciliação. Tente novamente sem criar outra cobrança.", 503); }
  }
  const row = await env.APP.prepare("SELECT * FROM stripe_subscription WHERE organization_id=? AND dev_mode=? AND status IN ('creating','pending','active','past_due','cancelled') ORDER BY created_at DESC LIMIT 1").bind(org, dev).first();
  if (!row) return reply({ status: "none" });
  try {
    if (action === "cancel") {
      if (!row.provider_subscription_id) return fail("Assinatura ainda não confirmada.", 409);
      await config.client.subscriptions.cancel(row.provider_subscription_id, {}, { idempotencyKey: `kit-cancel-${row.id}` });
      return reply({ status: await reconcileSubscription(env, config, mode, row.provider_subscription_id, row.id) });
    }
    if (row.provider_subscription_id) return reply({ status: await reconcileSubscription(env, config, mode, row.provider_subscription_id, row.id) });
    if (row.checkout_id) return reply({ status: await reconcileSession(env, config, mode, row) });
    return reply({ status: row.status }, 202);
  } catch { return fail("Não foi possível conciliar a assinatura agora.", 503); }
}
export async function stripeWebhook(request, env, url) {
  if (request.method !== "POST") return fail("Método inválido.", 405);
  const mode = url.searchParams.get("mode") === "sandbox" ? "sandbox" : "production", config = settings(env, mode);
  if (!config) return fail("Webhook indisponível.", 503);
  let event;
  try {
    const { readBoundedText } = await import("./request-body.mjs");
    const raw = await readBoundedText(request, 262144);
    event = await config.client.webhooks.constructEventAsync(raw, request.headers.get("stripe-signature") || "", config.secret, undefined, Stripe.createSubtleCryptoProvider());
    if (event.livemode !== (mode === "production")) throw new Error("mode_mismatch");
  } catch { return fail("Assinatura de webhook inválida.", 400); }
  try {
    const seen = await env.APP.prepare("SELECT id FROM stripe_event WHERE id=?").bind(event.id).first();
    if (seen) return reply({ received: true });
    const object = event.data.object;
    if (event.type.startsWith("customer.subscription.")) {
      if (object.metadata?.kit_subscription_id) await reconcileSubscription(env, config, mode, object.id, object.metadata.kit_subscription_id);
    } else if (event.type === "checkout.session.completed" || event.type === "checkout.session.expired") {
      const id = object.metadata?.kit_subscription_id;
      if (id) {
        const row = await env.APP.prepare("SELECT * FROM stripe_subscription WHERE id=? AND dev_mode=?").bind(id, mode === "sandbox" ? 1 : 0).first();
        if (row) {
          if (object.metadata?.organization_id !== row.organization_id || (row.checkout_id && row.checkout_id !== object.id)) throw new Error("stripe_session_mismatch");
          await env.APP.prepare("UPDATE stripe_subscription SET checkout_id=? WHERE id=?").bind(object.id, id).run();
          await reconcileSession(env, config, mode, { ...row, checkout_id: object.id });
        }
      }
    } else if (["invoice.paid", "invoice.payment_failed", "invoice.voided"].includes(event.type) && typeof object.subscription === "string") {
      const row = await env.APP.prepare("SELECT id FROM stripe_subscription WHERE provider_subscription_id=? AND dev_mode=?").bind(object.subscription, mode === "sandbox" ? 1 : 0).first();
      if (row) await reconcileSubscription(env, config, mode, object.subscription, row.id);
    }
    await env.APP.prepare("INSERT OR IGNORE INTO stripe_event (id,received_at) VALUES (?,?)").bind(event.id, new Date().toISOString()).run();
    return reply({ received: true });
  } catch { return fail("Falha na conciliação do evento.", 503); }
}
