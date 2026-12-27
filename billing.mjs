import { createAuth, verifiedSession } from "./auth.mjs";
import { hasCurrentLegalAcceptance, recordCurrentLegalAcceptance } from "./legal.mjs";
import { readBoundedText } from "./request-body.mjs";

const API = "https://api.abacatepay.com/v2";
const encoder = new TextEncoder();

export function billingConfigured(env, mode = "production") {
  const config = billingSettings(env, mode);
  const keyMatchesMode = typeof config.apiKey === "string" &&
    config.apiKey.startsWith(mode === "sandbox" ? "abc_dev_" : "abc_prod_");
  return Boolean(keyMatchesMode && config.webhookSecret && config.productId);
}

export async function getBillingMode(env) {
  const setting = await env.APP.prepare("SELECT value FROM platform_setting WHERE id='billing_mode' LIMIT 1").first();
  return setting?.value === "sandbox" ? "sandbox" : "production";
}

export async function productionCheckoutAllowed(env) {
  if (!env.APP || !billingConfigured(env, "production")) return false;
  const row = await env.APP.prepare("SELECT value FROM platform_setting WHERE id='billing_production_authorized' LIMIT 1").first();
  if (row?.value !== "production") return false;
  const health = await env.APP.prepare("SELECT checked_at,result FROM billing_provider_health WHERE mode='production'").first();
  if (!health?.checked_at || !Number.isFinite(Date.parse(health.checked_at)) ||
      Date.now() - Date.parse(health.checked_at) > 26 * 3600000 || Date.parse(health.checked_at) > Date.now() + 60000) return false;
  try {
    const result = JSON.parse(health.result);
    return result.product === 'ok' && result.webhook === 'ok';
  } catch { return false; }
}

function billingSettings(env, mode = "production") {
  if (mode === "sandbox") {
    return {
      apiKey: env.ABACATEPAY_API_KEY_SANDBOX,
      webhookSecret: env.ABACATEPAY_WEBHOOK_SECRET_SANDBOX,
      productId: env.ABACATEPAY_PRO_PRODUCT_ID_SANDBOX,
    };
  }
  return {
    apiKey: env.ABACATEPAY_API_KEY,
    webhookSecret: env.ABACATEPAY_WEBHOOK_SECRET,
    productId: env.ABACATEPAY_PRO_PRODUCT_ID,
  };
}

export function subscriptionStatusForProvider(value, currentStatus) {
  if (currentStatus === "cancelled") return "cancelled";
  const status = String(value || "").toUpperCase();
  if (status === "ACTIVE") return "active";
  if (["CANCELLED", "CANCELED"].includes(status)) return "cancelled";
  if (["PAST_DUE", "PAYMENT_FAILED", "OVERDUE"].includes(status)) return "past_due";
  return currentStatus;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Vary": "Cookie" } });
}

function failure(message, status) { return json({ error: message }, status); }

function sameOrigin(request, url) {
  if (request.headers.get("Sec-Fetch-Site")?.toLowerCase() === "cross-site") return false;
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try { return new URL(origin).origin === url.origin; } catch { return false; }
}

export async function getContext(request, env, url, extraFields=[]) {
  if (!env.APP || !env.AUTH_SECRET) return { response: failure("Cobrança indisponível neste ambiente.", 503) };
  if (!sameOrigin(request, url)) return { response: failure("Origem da requisição inválida.", 403) };
  const auth = createAuth(env);
  let current;
  try { current = await verifiedSession(auth, env, request.headers); } catch { /* no session */ }
  if (!current?.user?.id) return { response: failure("Entre na sua conta para continuar.", 401) };
  if (request.headers.get("Content-Type") !== "application/json") return { response: failure("Envie JSON com Content-Type application/json.", 415) };
  let input;
  try {
    const raw = await readBoundedText(request, 4096);
    input = JSON.parse(raw);
    if (!input || Array.isArray(input) || typeof input !== "object" || Object.keys(input).some(k => !["organizationId", "acceptLegal", ...extraFields].includes(k)) || typeof input.organizationId !== "string" || input.organizationId.length > 128 || (input.acceptLegal !== undefined && typeof input.acceptLegal !== "boolean")) throw new Error();
  } catch (error) {
    if (error?.code === "body_too_large") return { response: failure("Requisição muito grande.", 413) };
    return { response: failure("Organização inválida.", 400) };
  }
  const member = await env.APP.prepare("SELECT o.id, o.name, m.role FROM organization o JOIN member m ON m.organizationId=o.id WHERE o.id=? AND m.userId=? LIMIT 1").bind(input.organizationId, current.user.id).first();
  if (!member) return { response: failure("Você não tem acesso a esta organização.", 403) };
  if (!["owner", "admin"].includes(member.role)) return { response: failure("Somente proprietários e administradores podem gerenciar a assinatura.", 403) };
  return { member, userId: current.user.id, acceptLegal: input.acceptLegal === true, input };
}

class ProviderRequestError extends Error {
  constructor(message, uncertain) { super(message); this.uncertain = uncertain; }
}

async function providerRequest(env, path, { mode = "production", method = "GET", body, query, envelope = false } = {}) {
  const config = billingSettings(env, mode);
  const target = new URL(`${API}${path}`);
  if (query) for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== null) target.searchParams.set(key, String(value));
  let response, raw;
  try {
    response = await fetch(target, {
      method, redirect: "error", signal: AbortSignal.timeout(12000),
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    raw = await response.text();
  } catch {
    throw new ProviderRequestError("provider_network_outcome_unknown", true);
  }
  if (raw.length > 65536) throw new ProviderRequestError("provider_response_too_large", true);
  let data;
  try { data = JSON.parse(raw); } catch { throw new ProviderRequestError("provider_invalid_response", true); }
  if (!response.ok) throw new ProviderRequestError("provider_rejected_request", response.status === 408 || response.status >= 500);
  if (data?.error || data?.success === false) throw new ProviderRequestError("provider_rejected_request", false);
  return envelope ? data : data?.data ?? data;
}

async function api(env, path, body, mode = "production") {
  return providerRequest(env, path, { mode, method: "POST", body });
}

async function apiGet(env, path, query, mode = "production") {
  return providerRequest(env, path, { mode, method: "GET", query });
}

export async function abacateRefundCheckout(env, mode, id, externalId, reason, execute = false) {
  const result = await apiGet(env, "/subscriptions/checkouts/get", { id }, mode);
  const checkout = result?.checkout || result;
  if (checkout?.id !== id || checkout?.externalId !== externalId || checkout?.devMode !== (mode === "sandbox")) throw new Error("checkout_owner_mismatch");
  const status = String(checkout.status || "").toUpperCase();
  if (status === "REFUNDED") return "succeeded";
  if (status !== "PAID" && status !== "APPROVED") throw new Error("checkout_not_paid");
  // AbacatePay v2 rejects refunds of subscription charges via /checkouts/refund.
  // The operator must handle these in the provider dashboard.
  return "manual_required";
}

function providerCheckoutUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && /(^|\.)abacatepay\.com$/i.test(url.hostname) ? url.href : null;
  } catch { return null; }
}

export async function findPaidSubscription(env, checkoutId, externalId, mode) {
  // The provider supports lookup by the checkout's externalId. Avoid scanning
  // a bounded list, which misses older subscriptions in larger accounts.
  if (!externalId) return null;
  const result = await apiGet(env, "/subscriptions/get", { externalId }, mode);
  const sub = result?.subscription || result;
  return typeof sub?.id === "string" && sub.checkoutId === checkoutId &&
    typeof sub.devMode === "boolean" && sub.devMode === (mode === "sandbox") ? sub : null;
}

async function reconcileCheckout(env, checkout, mode) {
  let listed;
  try { listed = await apiGet(env, "/subscriptions/checkouts/list", { externalId: checkout.external_id, limit: 10 }, mode); }
  catch { return { status: "unknown" }; }
  const candidates = Array.isArray(listed) ? listed : Array.isArray(listed?.data) ? listed.data : [];
  const matches = candidates.filter((item) => item?.externalId === checkout.external_id && item?.devMode === (mode === "sandbox"));
  if (matches.length > 1) {
    await env.APP.prepare("UPDATE abacate_subscription SET checkout_state='duplicate',updated_at=? WHERE id=? AND status='creating'").bind(new Date().toISOString(), checkout.id).run();
    return { status: "duplicate" };
  }
  if (matches.length === 0) {
    await env.APP.prepare("UPDATE abacate_subscription SET checkout_state='unknown',updated_at=? WHERE id=? AND status='creating' AND checkout_state='in_flight'").bind(new Date().toISOString(), checkout.id).run();
    return { status: "unknown" };
  }
  const found = matches[0], checkoutUrl = providerCheckoutUrl(found.url);
  if (typeof found.id !== "string" || !checkoutUrl) {
    await env.APP.prepare("UPDATE abacate_subscription SET checkout_state='unknown',updated_at=? WHERE id=? AND status='creating'").bind(new Date().toISOString(), checkout.id).run();
    return { status: "unknown" };
  }
  const now = new Date().toISOString();
  const checkoutStatus = String(found.status || "").toUpperCase();
  if (["EXPIRED", "CANCELLED", "REFUNDED"].includes(checkoutStatus)) {
    await env.APP.prepare("UPDATE abacate_subscription SET checkout_id=?,status=?,checkout_state='failed',period_end=NULL,updated_at=? WHERE id=? AND status IN ('creating','pending')")
      .bind(found.id, checkoutStatus === "EXPIRED" ? "failed" : "cancelled", now, checkout.id).run();
    return { status: "closed" };
  }
  if (checkoutStatus === "PAID") {
    const sub = await findPaidSubscription(env, found.id, checkout.external_id, mode);
    if (!sub?.id) return { status: "unknown" };
    await env.APP.prepare("UPDATE abacate_subscription SET checkout_id=?,checkout_url=?,checkout_state='ready' WHERE id=?")
      .bind(found.id, checkoutUrl, checkout.id).run();
    const reconciled = await reconcileProviderSubscription(env, { ...checkout, checkout_id: found.id, provider_subscription_id: sub.id }, mode);
    if (reconciled.status === "active" && !checkout.current_period_start && sub.createdAt) {
      await recordPaidPeriod(env, checkout, { id: `reconcile_checkout_${found.id}`, event: "subscription.completed", createdAt: sub.createdAt }, { frequency: sub.frequency || "MONTHLY" }, {});
    }
    return { status: reconciled.status };
  }
  if (checkoutStatus !== "PENDING") return { status: "unknown" };
  await env.APP.prepare("UPDATE abacate_subscription SET checkout_id=?,checkout_url=?,checkout_state='ready',status=CASE WHEN status='creating' THEN 'pending' ELSE status END,updated_at=? WHERE id=? AND checkout_state IN ('in_flight','unknown')")
    .bind(found.id, checkoutUrl, now, checkout.id).run();
  const current = await env.APP.prepare("SELECT status,checkout_url FROM abacate_subscription WHERE id=?").bind(checkout.id).first();
  return { status: current?.status === "pending" || current?.status === "active" ? "ready" : "unknown", checkoutUrl: current?.checkout_url || checkoutUrl };
}

async function reconcileProviderSubscription(env, row, mode) {
  if (!row?.provider_subscription_id) return { status: row?.status || "missing" };
  const data = await apiGet(env, "/subscriptions/get", { id: row.provider_subscription_id }, mode);
  const remote = data?.subscription || data;
  if (typeof remote?.id !== "string" || remote.id !== row.provider_subscription_id || remote.devMode !== (mode === "sandbox")) {
    throw new ProviderRequestError("provider_subscription_mismatch", false);
  }
  if (row.checkout_id && remote.checkoutId !== row.checkout_id) {
    throw new ProviderRequestError("provider_checkout_mismatch", false);
  }
  const providerUpdated = remote.updatedAt && !Number.isNaN(Date.parse(remote.updatedAt)) ? new Date(remote.updatedAt).toISOString() : new Date().toISOString();
  const local = await env.APP.prepare("SELECT status,provider_updated_at,cancel_requested_at FROM abacate_subscription WHERE id=?").bind(row.id).first();
  if (!local) throw new ProviderRequestError("local_subscription_missing", false);
  const status = subscriptionStatusForProvider(remote.status, local.status);
  const now = new Date().toISOString();
  const result = await env.APP.prepare("UPDATE abacate_subscription SET status=CASE WHEN ?='active' AND (payment_grace_until IS NOT NULL OR (payment_failure_at IS NOT NULL AND (current_period_start IS NULL OR payment_failure_at>current_period_start))) THEN 'past_due' ELSE ? END,payment_grace_until=CASE WHEN ?='past_due' THEN COALESCE(payment_grace_until,strftime('%Y-%m-%dT%H:%M:%fZ',period_end,'+7 days')) ELSE payment_grace_until END,provider_subscription_id=COALESCE(?,provider_subscription_id),provider_customer_id=COALESCE(?,provider_customer_id),method=COALESCE(?,method),provider_updated_at=?,canceled_at=CASE WHEN ?='cancelled' THEN COALESCE(canceled_at,?) WHEN ?='active' THEN NULL ELSE canceled_at END,cancel_at_period_end=CASE WHEN ?='active' THEN 0 ELSE cancel_at_period_end END,updated_at=? WHERE id=? AND (status!='cancelled' OR ?='cancelled') AND (provider_updated_at IS NULL OR provider_updated_at<=?)")
    .bind(status, status, status, remote.id, typeof remote.customerId === "string" ? remote.customerId : null, typeof remote.method === "string" ? remote.method : null, providerUpdated, status, now, status, status, now, row.id, status, providerUpdated).run();
  if (status === "active" && result.meta?.changes) {
    // The provider documents these as the paid cycle. A missed renewal webhook
    // must not leave the account on an expired period indefinitely.
    const start = Date.parse(remote.currentPeriodStart), end = Date.parse(remote.currentPeriodEnd);
    const trialEnd = remote.trialEndsAt ? Date.parse(remote.trialEndsAt) : null;
    const paidCycle = !remote.trialDays || (Number.isFinite(trialEnd) && start >= trialEnd);
    if (Number.isFinite(start) && Number.isFinite(end) && start <= Date.now() + 300000 && end > start && paidCycle) {
      const from = new Date(start).toISOString(), until = new Date(end).toISOString();
      await env.APP.prepare("UPDATE abacate_subscription SET current_period_start=?,period_end=?,status='active',payment_grace_until=NULL,payment_retry_cancelled=0,updated_at=? WHERE id=? AND status IN ('active','past_due') AND (current_period_start IS NULL OR current_period_start<?) AND (payment_failure_at IS NULL OR payment_failure_at<?) AND provider_updated_at=?")
        .bind(from, until, now, row.id, from, from, providerUpdated).run();
    }
  }
  if (status === "cancelled" && (typeof remote.cancelledDueTo === "string" || remote.cancelPolicy === "NEXT_CYCLE") && result.meta?.changes &&
      !local.cancel_requested_at) {
    await recordProviderCancellation(env, row.id, remote.cancelledDueTo, providerUpdated, remote.cancelPolicy);
  }
  const current = await env.APP.prepare("SELECT status FROM abacate_subscription WHERE id=?").bind(row.id).first();
  return { status: current?.status || status, changed: Boolean(result.meta?.changes) };
}

export async function recordProviderCancellation(env, id, reason, eventTime, policy) {
  // A partial or repeated webhook must not erase a cancellation policy already
  // recovered from the provider's subscription endpoint.
  if (!reason && !policy) return;
  const exhausted = reason === "max_payment_retries_exceeded";
  const paidUntilEnd = policy === "NEXT_CYCLE" || (typeof reason === "string" && reason.startsWith("Cancelada pelo cliente no portal"));
  const timestamp = Date.parse(eventTime);
  if (!Number.isFinite(timestamp)) return;
  await env.APP.prepare("UPDATE abacate_subscription SET cancel_at_period_end=?,payment_retry_cancelled=?,payment_grace_until=CASE WHEN ?=1 THEN strftime('%Y-%m-%dT%H:%M:%fZ',period_end,'+7 days') ELSE NULL END WHERE id=? AND status='cancelled' AND cancel_requested_at IS NULL")
    .bind(paidUntilEnd ? 1 : 0, exhausted ? 1 : 0, exhausted ? 1 : 0, id).run();
}

export async function reconcileAbacateRow(env, row) {
  const mode = row.dev_mode ? "sandbox" : "production";
  if (!billingConfigured(env, mode)) return;
  if (row.provider_subscription_id) return reconcileProviderSubscription(env, row, mode);
  if (["creating", "pending"].includes(row.status)) return reconcileCheckout(env, row, mode);
}

function newId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return `${prefix}_${[...bytes].map(x => x.toString(16).padStart(2, "0")).join("")}`;
}

export async function createCheckout(request, env, url) {
  const context = await getContext(request, env, url);
  if (context.response) return context.response;
  const mode = await getBillingMode(env);
  if (mode === "production" && !await productionCheckoutAllowed(env)) return failure("Cobranças de produção aguardam autorização operacional.", 503);
  const billing = billingSettings(env, mode);
  if (!billingConfigured(env, mode)) return failure("Assinaturas ainda não estão configuradas.", 503);
  const { member, userId, acceptLegal } = context;
  if (!await hasCurrentLegalAcceptance(env, userId)) {
    if (!acceptLegal) return failure("Leia e aceite os Termos de Uso e a Política de Privacidade atuais antes de assinar.", 428);
    try { await recordCurrentLegalAcceptance(env, userId); }
    catch { return failure("Não foi possível registrar o aceite. Tente novamente.", 503); }
  }
  const devMode = billing.apiKey.startsWith("abc_dev_") ? 1 : 0;
  const prepaidCancellation = await env.APP.prepare("SELECT id FROM abacate_subscription WHERE organization_id=? AND dev_mode=? AND status='cancelled' AND cancel_at_period_end=1 AND period_end>? LIMIT 1")
    .bind(member.id, devMode, new Date().toISOString()).first();
  if (prepaidCancellation) return failure("O acesso já está pago até o fim do ciclo. Uma nova assinatura estará disponível depois dessa data.", 409);
  const existing = await env.APP.prepare("SELECT id,external_id,checkout_id,checkout_url,checkout_state,status,created_at FROM abacate_subscription WHERE organization_id=? AND ((dev_mode=? AND status IN ('creating','pending','active','past_due')) OR (dev_mode=0 AND ?=1 AND status IN ('active','past_due'))) ORDER BY CASE WHEN status IN ('active','past_due') THEN 0 ELSE 1 END,dev_mode ASC,created_at DESC LIMIT 1").bind(member.id, devMode, devMode).first();
  if (existing?.status === "active" || existing?.status === "past_due") return failure("Esta organização já tem uma assinatura ativa.", 409);
  if (existing?.status === "pending" && existing.checkout_url) return json({ checkoutUrl: existing.checkout_url });
  if (existing?.status === "creating") {
    if (existing.checkout_state === "duplicate") return failure("Encontramos mais de um checkout com a mesma referência. A equipe precisa reconciliar essa cobrança antes de continuar.", 409);
    if (existing.checkout_state === "in_flight" && Date.now() - Date.parse(existing.created_at) < 30000) return failure("O checkout ainda está sendo criado. Aguarde alguns segundos e tente novamente.", 409);
    const reconciled = await reconcileCheckout(env, existing, mode);
    if (reconciled.status === "ready" && reconciled.checkoutUrl) return json({ checkoutUrl: reconciled.checkoutUrl });
    return failure("A AbacatePay ainda está confirmando este checkout. Não crie outro; tente novamente em instantes.", 409);
  }
  if (existing?.status === "pending") return failure("Já existe uma solicitação de checkout em andamento. Tente novamente em instantes.", 409);

  const now = new Date().toISOString(), id = newId("org"), externalId = newId("kit");
  try {
    await env.APP.prepare("INSERT INTO abacate_subscription (id,organization_id,external_id,plan,status,dev_mode,checkout_state,created_at,updated_at) VALUES (?,?,?,'pro','creating',?,'in_flight',?,?)")
      .bind(id, member.id, externalId, devMode, now, now).run();
  } catch { return failure("Já existe uma assinatura ou checkout aberto para esta organização.", 409); }

  let result;
  try {
    const origin = url.origin;
    result = await api(env, "/subscriptions/create", {
      items: [{ id: billing.productId, quantity: 1 }],
      externalId,
      completionUrl: `${origin}/conta/?billing=success`,
      returnUrl: `${origin}/conta/?billing=cancelled`,
      methods: ["CARD"],
      retryPolicy: { maxRetry: 3, retryEvery: 2 },
    }, mode);
  } catch (error) {
    const now = new Date().toISOString();
    if (error instanceof ProviderRequestError && error.uncertain) {
      await env.APP.prepare("UPDATE abacate_subscription SET checkout_state='unknown',updated_at=? WHERE id=? AND status='creating'").bind(now, id).run();
      console.error("AbacatePay checkout outcome requires reconciliation.");
      return failure("A AbacatePay ainda está confirmando este checkout. Não crie outro; tente novamente em instantes.", 503);
    }
    await env.APP.prepare("UPDATE abacate_subscription SET status='failed',checkout_state='failed',updated_at=? WHERE id=? AND status='creating'").bind(now, id).run();
    console.error("AbacatePay checkout request failed:", error?.message || "unknown error");
    return failure("Não foi possível abrir o checkout agora. Tente novamente.", 502);
  }
  const checkoutUrl = providerCheckoutUrl(result?.url);
  if (typeof result?.id !== "string" || !checkoutUrl) {
    await env.APP.prepare("UPDATE abacate_subscription SET checkout_state='unknown',updated_at=? WHERE id=? AND status='creating'").bind(new Date().toISOString(), id).run();
    return failure("A AbacatePay retornou um checkout que precisa ser reconciliado. Não crie outro.", 503);
  }
  try {
    await env.APP.prepare("UPDATE abacate_subscription SET checkout_id=?,checkout_url=?,status='pending',checkout_state='ready',updated_at=? WHERE id=? AND status='creating' AND checkout_state='in_flight'")
      .bind(result.id, checkoutUrl, new Date().toISOString(), id).run();
    return json({ checkoutUrl });
  } catch {
    await env.APP.prepare("UPDATE abacate_subscription SET checkout_state='unknown',updated_at=? WHERE id=? AND status='creating'").bind(new Date().toISOString(), id).run().catch(() => {});
    return failure("O checkout foi criado e estamos reconciliando o registro. Não crie outro.", 503);
  }
}

// The provider cancels immediately. Keep access through the already paid period.
export async function markVoluntaryCancellation(env, id, now) {
  return env.APP.prepare("UPDATE abacate_subscription SET status='cancelled',cancel_at_period_end=CASE WHEN current_period_start IS NOT NULL AND period_end>? THEN 1 ELSE 0 END,payment_grace_until=NULL,payment_retry_cancelled=0,canceled_at=?,provider_updated_at=?,updated_at=? WHERE id=? AND status IN ('active','past_due')")
    .bind(now, now, now, now, id).run();
}

export async function cancelSubscription(request, env, url) {
  const context = await getContext(request, env, url);
  if (context.response) return context.response;
  const mode = await getBillingMode(env);
  const active = await env.APP.prepare("SELECT id,provider_subscription_id,checkout_id,status,dev_mode,cancel_requested_at,billing_kind FROM abacate_subscription WHERE organization_id=? AND (dev_mode=0 OR (dev_mode=1 AND ?=1)) AND status IN ('active','past_due','cancelled') ORDER BY CASE WHEN status IN ('active','past_due') THEN 0 ELSE 1 END,dev_mode ASC,created_at DESC LIMIT 1").bind(context.member.id, mode === "sandbox" ? 1 : 0).first();
  if (active && !billingConfigured(env, active.dev_mode === 1 ? "sandbox" : "production")) return failure("Assinatura indisponível neste ambiente.", 503);
  if (active?.status === "cancelled") return json({ ok: true, status: "cancelled" });
  if (active?.billing_kind === 'transparent') {
    const now=new Date().toISOString();
    const reserved=await env.APP.prepare(`UPDATE abacate_subscription SET cancel_requested_at=COALESCE(cancel_requested_at,?),updated_at=?
      WHERE id=? AND status IN ('active','past_due') AND NOT EXISTS (SELECT 1 FROM transparent_billing_operation o
      WHERE o.organization_id=abacate_subscription.organization_id AND o.dev_mode=abacate_subscription.dev_mode
      AND (o.status IN ('submitted','unknown') OR (o.status='approved' AND o.cycle_start=abacate_subscription.period_end)))`).bind(now,now,active.id).run();
    if(!reserved.meta?.changes) return failure('Há uma cobrança em conciliação. Tente cancelar após a confirmação.',409);
    await markVoluntaryCancellation(env,active.id,now);
    return json({ok:true,status:'cancelled'});
  }
  if (!active?.provider_subscription_id) return failure("Nenhuma assinatura ativa foi encontrada.", 404);
  const now = new Date().toISOString();
  if (!active.cancel_requested_at) {
    const reserved = await env.APP.prepare("UPDATE abacate_subscription SET cancel_requested_at=?,updated_at=? WHERE id=? AND status IN ('active','past_due') AND cancel_requested_at IS NULL")
      .bind(now, now, active.id).run();
    if (!reserved.meta?.changes) return json({ ok: true, status: "cancellation_in_progress" }, 202);
  } else {
    try {
      const current = await apiGet(env, "/subscriptions/get", { id: active.provider_subscription_id }, active.dev_mode === 1 ? "sandbox" : "production");
      const remote = current?.subscription || current;
      if (remote?.id !== active.provider_subscription_id || remote.devMode !== (active.dev_mode === 1) || (active.checkout_id && remote.checkoutId !== active.checkout_id)) return json({ ok: true, status: "cancellation_in_progress" }, 202);
      const providerStatus = String(remote.status || "").toUpperCase();
      if (["CANCELLED", "CANCELED"].includes(providerStatus)) {
        await markVoluntaryCancellation(env, active.id, now);
        return json({ ok: true, status: "cancelled" });
      }
      if (Date.now() - Date.parse(active.cancel_requested_at) < 30000) return json({ ok: true, status: "cancellation_in_progress" }, 202);
    } catch { return json({ ok: true, status: "cancellation_in_progress" }, 202); }
  }
  try {
    await api(env, "/subscriptions/cancel", { id: active.provider_subscription_id }, active.dev_mode === 1 ? "sandbox" : "production");
    const finishedAt = new Date().toISOString();
    await markVoluntaryCancellation(env, active.id, finishedAt);
    return json({ ok: true, status: "cancelled" });
  } catch (error) {
    console.error("AbacatePay cancellation failed:", error?.message || "unknown error");
    if (error instanceof ProviderRequestError && !error.uncertain) {
      await env.APP.prepare("UPDATE abacate_subscription SET cancel_requested_at=NULL,updated_at=? WHERE id=? AND status IN ('active','past_due')").bind(new Date().toISOString(), active.id).run();
      return failure("A AbacatePay recusou o cancelamento. Você pode tentar novamente.", 502);
    }
    return json({ ok: true, status: "cancellation_in_progress" }, 202);
  }
}

export async function reconcileBilling(request, env, url) {
  const context = await getContext(request, env, url);
  if (context.response) return context.response;
  const selectedMode = await getBillingMode(env);
  const row = await env.APP.prepare("SELECT id,external_id,checkout_id,checkout_url,checkout_state,status,created_at,provider_subscription_id,provider_updated_at,cycle,period_end,dev_mode,billing_kind FROM abacate_subscription WHERE organization_id=? AND (dev_mode=0 OR (dev_mode=1 AND ?=1)) AND status IN ('creating','pending','active','past_due','cancelled') ORDER BY CASE WHEN status IN ('active','past_due') THEN 0 WHEN status IN ('creating','pending') THEN 1 ELSE 2 END,dev_mode ASC,created_at DESC LIMIT 1")
    .bind(context.member.id, selectedMode === "sandbox" ? 1 : 0).first();
  if (!row) return json({ ok: true, status: "none" });
  const mode = row.dev_mode === 1 ? "sandbox" : "production";
  if (!billingConfigured(env, mode)) return failure("Assinaturas ainda não estão configuradas.", 503);
  try {
    if(row.billing_kind==='transparent') {
      const {reconcileTransparentSubscription}=await import('./transparent-subscription.mjs');
      const result=await reconcileTransparentSubscription(env,row.id);
      return json({ok:true,status:result.status},result.status==='unknown'?202:200);
    }
    if (row.provider_subscription_id) {
      const result = await reconcileProviderSubscription(env, row, mode);
      return json({ ok: true, status: result.status, changed: result.changed });
    }
    if (["creating", "pending"].includes(row.status)) {
      const result = await reconcileCheckout(env, row, mode);
      if (result.status === "ready") return json({ ok: true, status: "pending", checkoutUrl: result.checkoutUrl || row.checkout_url });
      return json({ ok: true, status: result.status }, 202);
    }
    return json({ ok: true, status: row.status });
  } catch (error) {
    console.error("Billing reconciliation failed:", error?.message || "unknown error");
    return failure("Não foi possível reconciliar a assinatura agora. Tente novamente.", 503);
  }
}

async function boundedText(request, limit) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks = []; let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) { await reader.cancel(); throw new Error("body_too_large"); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function constantEqual(a, b) {
  const aa = encoder.encode(a), bb = encoder.encode(b);
  let diff = aa.length ^ bb.length;
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) diff |= (aa[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}

function base64(bytes) { let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary); }

async function validSignature(raw, supplied) {
  if (!supplied || supplied.length > 256) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode("t9dXRhHHo3yDEj5pVDYz0frf7q6bMKyMRmxxCPIPp3RCplBfXRxqlC6ZpiWmOqj4L63qEaeUOtrCI8P0VMUgo6iIga2ri9ogaHFs0WIIywSMg0q7RmBfybe1E5XJcfC4IW3alNqym0tXoAKkzvfEjZxV6bE0oG2zJrNNYmUCKZyV0KZ3JS8Votf9EAWWYdiDkMkpbMdPggfh1EqHlVkMiTady6jOR3hyzGEHrIz2Ret0xHKMbiqkr9HS1JhNHDX9"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(raw));
  return constantEqual(base64(new Uint8Array(sig)), supplied);
}

export function addCycle(date, cycle) {
  const result = new Date(date);
  if (Number.isNaN(result.getTime())) return null;
  const normalizedCycle = String(cycle || "").toUpperCase().replace(/[-_]/g, "");
  if (normalizedCycle === "DAILY") result.setUTCDate(result.getUTCDate() + 1);
  else if (normalizedCycle === "WEEKLY") result.setUTCDate(result.getUTCDate() + 7);
  else {
    const monthOffsets = {
      MONTHLY: 1,
      QUARTERLY: 3,
      SEMIANNUALLY: 6,
      ANNUAL: 12,
      ANNUALLY: 12,
      YEAR: 12,
      YEARLY: 12,
    };
    const offset = monthOffsets[normalizedCycle];
    if (!offset) return null;

    const originalDay = result.getUTCDate();
    result.setUTCDate(1);
    result.setUTCMonth(result.getUTCMonth() + offset);
    const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
    result.setUTCDate(Math.min(originalDay, lastDay));
  }
  if (Number.isNaN(result.getTime())) return null;
  return result.toISOString();
}

export async function recordPaidPeriod(env, row, event, sub, payment) {
  if (!["subscription.completed", "subscription.renewed"].includes(event.event)) return;
  const paidAt = payment.paidAt || payment.updatedAt || event.createdAt;
  const timestamp = Date.parse(paidAt);
  if (!Number.isFinite(timestamp) || timestamp > Date.now() + 300000) throw new Error("invalid_payment_timestamp");
  // The Kit Pro product is configured as a monthly subscription.
  const cycle = String(sub.frequency || "MONTHLY").toUpperCase();
  const end = addCycle(paidAt, cycle);
  if (!end) throw new Error("unknown_billing_cycle");
  const start = new Date(timestamp).toISOString(), now = new Date().toISOString();
  await env.APP.batch([
    env.APP.prepare("INSERT OR IGNORE INTO abacate_billing_event (event_id,event_type,received_at) VALUES (?,?,?)").bind(event.id, event.event, now),
    env.APP.prepare("UPDATE abacate_subscription SET status='active',cycle=?,current_period_start=?,period_end=?,updated_at=?,payment_grace_until=NULL,payment_retry_cancelled=0 WHERE id=? AND status IN ('active','past_due') AND changes()=1 AND (current_period_start IS NULL OR current_period_start<?) AND (payment_failure_at IS NULL OR payment_failure_at<?)")
      .bind(cycle, start, end, now, row.id, start, start),
  ]);
}

export async function recordFailedPayment(env, row, event, payment) {
  if (event.event !== "subscription.payment_failed") return;
  const timestamp = Date.parse(payment.updatedAt || payment.createdAt);
  if (!Number.isFinite(timestamp) || timestamp > Date.now() + 300000) throw new Error("invalid_payment_timestamp");
  const failedAt = new Date(timestamp).toISOString(), now = new Date().toISOString();
  await env.APP.batch([
    env.APP.prepare("INSERT OR IGNORE INTO abacate_billing_event (event_id,event_type,received_at) VALUES (?,?,?)").bind(event.id, event.event, now),
    env.APP.prepare("UPDATE abacate_subscription SET payment_failure_at=?,status='past_due',payment_grace_until=strftime('%Y-%m-%dT%H:%M:%fZ',period_end,'+7 days'),updated_at=? WHERE id=? AND status IN ('active','past_due') AND changes()=1 AND (current_period_start IS NULL OR current_period_start<?) AND (payment_failure_at IS NULL OR payment_failure_at<?)")
      .bind(failedAt, now, row.id, failedAt, failedAt),
  ]);
}

export async function abacateWebhook(request, env, url) {
  if (!env.APP) return failure("Webhook não configurado.", 503);
  if (request.method !== "POST") return failure("Método não permitido.", 405);
  let raw, event;
  try { raw = await boundedText(request, 262144); event = JSON.parse(raw); }
  catch (error) { return failure(error?.message === "body_too_large" ? "Webhook muito grande." : "Webhook inválido.", error?.message === "body_too_large" ? 413 : 400); }
  if (!event || event.apiVersion !== 2 || typeof event.id !== "string" || typeof event.event !== "string" || typeof event.devMode !== "boolean" || !event.data || typeof event.data !== "object") return failure("Evento inválido.", 400);
  const mode = event.devMode ? "sandbox" : "production";
  const config = billingSettings(env, mode);
  if (!config.webhookSecret || !config.apiKey) return failure("Webhook não configurado.", 503);
  const givenSecret = request.headers.get("X-Webhook-Secret") || url.searchParams.get("webhookSecret") || "";
  if (!constantEqual(givenSecret, config.webhookSecret)) return failure("Assinatura inválida.", 401);
  try { if (!await validSignature(raw, request.headers.get("X-Webhook-Signature") || "")) return failure("Assinatura inválida.", 401); }
  catch { return failure("Assinatura inválida.", 401); }
  const isDevKey = config.apiKey.startsWith("abc_dev_");
  if (Boolean(event.devMode) !== isDevKey) return failure("Modo do evento não corresponde à chave configurada.", 403);

  if (event.event === 'transparent.completed') {
    try {
      const { reconcileTransparentCompletion } = await import('./transparent-subscription.mjs');
      const result = await reconcileTransparentCompletion(env,event);
      if (result === 'review') return failure("Conclusão pendente de conciliação.",503);
      return json({received:true});
    } catch { return failure("Não foi possível conciliar esta cobrança.",503); }
  }

  if (['transparent.refunded','transparent.disputed','transparent.lost'].includes(event.event)) {
    try {
      const {recordTransparentIncident}=await import('./transparent-payment-incidents.mjs');
      const result=await recordTransparentIncident(env.APP,event);
      if (!result.matched && event.data?.transparent?.metadata?.billingReference) {
        return failure("Ocorrência pendente de conciliação.",503);
      }
      return json({received:true,matched:result.matched});
    } catch {
      return failure("Não foi possível registrar a ocorrência financeira.",503);
    }
  }

  const supported = new Set(["subscription.completed", "subscription.trial_started", "subscription.renewed", "subscription.payment_failed", "subscription.plan_changed", "subscription.cancelled"]);
  if (!supported.has(event.event)) return json({ received: true });
  const checkout = event.data.checkout || {}, sub = event.data.subscription || {}, customer = event.data.customer || {}, payment = event.data.payment || {};
  const checkoutId = typeof checkout.id === "string" ? checkout.id : null;
  const externalId = typeof checkout.externalId === "string" ? checkout.externalId : null;
  const providerId = typeof sub.id === "string" ? sub.id : null;
  if (!providerId) return failure("Evento de assinatura sem identificador da assinatura.", 400);
  const row = await env.APP.prepare("SELECT id,status,external_id,checkout_id,provider_updated_at,cycle,period_end,provider_subscription_id FROM abacate_subscription WHERE dev_mode=? AND ((checkout_id=? AND ? IS NOT NULL) OR (external_id=? AND ? IS NOT NULL) OR (provider_subscription_id=? AND ? IS NOT NULL)) LIMIT 1").bind(isDevKey ? 1 : 0, checkoutId, checkoutId, externalId, externalId, providerId, providerId).first();
  if (!row) return json({ received: true });
  if ((row.provider_subscription_id && row.provider_subscription_id !== providerId) ||
      (row.checkout_id && checkoutId && row.checkout_id !== checkoutId) ||
      (row.external_id && externalId && row.external_id !== externalId) ||
      (!row.provider_subscription_id && (!checkoutId || (!row.checkout_id && !externalId)))) {
    return failure("Identificadores da cobrança não correspondem.", 409);
  }
  if (providerId) {
    try {
      const reconciled = await reconcileProviderSubscription(env, { ...row, checkout_id: row.checkout_id || checkoutId, provider_subscription_id: providerId }, mode);
      if (["active", "past_due"].includes(reconciled.status)) {
        await recordPaidPeriod(env, row, event, sub, payment);
        await recordFailedPayment(env, row, event, payment);
      }
      if (event.event === "subscription.cancelled" && reconciled.status === "cancelled") {
        await recordProviderCancellation(env, row.id, sub.cancelledDueTo, sub.canceledAt || sub.updatedAt || event.createdAt, sub.cancelPolicy);
      }
      const now = new Date().toISOString();
      await env.APP.prepare("INSERT OR IGNORE INTO abacate_billing_event (event_id,event_type,received_at) VALUES (?,?,?)").bind(event.id, event.event, now).run();
      return json({ received: true, reconciled: true });
    } catch (error) {
      console.error("AbacatePay webhook reconciliation failed:", error?.message || "unknown error");
      return failure("Não foi possível reconciliar este evento agora.", 503);
    }
  }
}
