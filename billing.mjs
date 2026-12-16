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

export function subscriptionStatusForEvent(eventType, currentStatus) {
  if (currentStatus === "cancelled") return "cancelled";
  if (eventType === "subscription.payment_failed") return "past_due";
  if (eventType === "subscription.cancelled") return "cancelled";
  if (["subscription.completed", "subscription.trial_started", "subscription.renewed"].includes(eventType)) return "active";
  return currentStatus;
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

export async function getContext(request, env, url) {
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
    if (!input || Array.isArray(input) || typeof input !== "object" || Object.keys(input).some(k => !["organizationId", "acceptLegal"].includes(k)) || typeof input.organizationId !== "string" || input.organizationId.length > 128 || (input.acceptLegal !== undefined && typeof input.acceptLegal !== "boolean")) throw new Error();
  } catch (error) {
    if (error?.code === "body_too_large") return { response: failure("Requisição muito grande.", 413) };
    return { response: failure("Organização inválida.", 400) };
  }
  const member = await env.APP.prepare("SELECT o.id, o.name, m.role FROM organization o JOIN member m ON m.organizationId=o.id WHERE o.id=? AND m.userId=? LIMIT 1").bind(input.organizationId, current.user.id).first();
  if (!member) return { response: failure("Você não tem acesso a esta organização.", 403) };
  if (!["owner", "admin"].includes(member.role)) return { response: failure("Somente proprietários e administradores podem gerenciar a assinatura.", 403) };
  return { member, userId: current.user.id, acceptLegal: input.acceptLegal === true };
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
  if (checkout?.id !== id || checkout?.externalId !== externalId || Boolean(checkout?.devMode) !== (mode === "sandbox")) throw new Error("checkout_owner_mismatch");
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

async function findPaidSubscription(env, checkoutId, mode) {
  let after;
  for (let page = 0; page < 3; page++) {
    const result = await providerRequest(env, "/subscriptions/list", { mode, query: { limit: 100, after }, envelope: true });
    const found = Array.isArray(result.data) && result.data.find(item =>
      item.checkoutId === checkoutId && Boolean(item.devMode) === (mode === "sandbox"));
    if (found) return found;
    if (!result.pagination?.hasMore || !result.pagination?.next || result.pagination.next === after) break;
    after = result.pagination.next;
  }
  return null;
}

async function reconcileCheckout(env, checkout, mode) {
  let listed;
  try { listed = await apiGet(env, "/subscriptions/checkouts/list", { externalId: checkout.external_id, limit: 10 }, mode); }
  catch { return { status: "unknown" }; }
  const candidates = Array.isArray(listed) ? listed : Array.isArray(listed?.data) ? listed.data : [];
  const matches = candidates.filter((item) => item?.externalId === checkout.external_id && Boolean(item?.devMode) === (mode === "sandbox"));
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
    const sub = await findPaidSubscription(env, found.id, mode);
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
  if (typeof remote?.id !== "string" || remote.id !== row.provider_subscription_id || Boolean(remote.devMode) !== (mode === "sandbox")) {
    throw new ProviderRequestError("provider_subscription_mismatch", false);
  }
  if (row.checkout_id && remote.checkoutId && remote.checkoutId !== row.checkout_id) {
    throw new ProviderRequestError("provider_checkout_mismatch", false);
  }
  const providerUpdated = remote.updatedAt && !Number.isNaN(Date.parse(remote.updatedAt)) ? new Date(remote.updatedAt).toISOString() : new Date().toISOString();
  const status = subscriptionStatusForProvider(remote.status, row.status);
  if (status === row.status && providerUpdated === row.provider_updated_at) return { status, changed: false };
  const now = new Date().toISOString();
  const result = await env.APP.prepare("UPDATE abacate_subscription SET status=?,provider_subscription_id=COALESCE(?,provider_subscription_id),provider_customer_id=COALESCE(?,provider_customer_id),method=COALESCE(?,method),provider_updated_at=?,cancel_requested_at=CASE WHEN ?='cancelled' THEN COALESCE(cancel_requested_at,?) WHEN ?='active' THEN NULL ELSE cancel_requested_at END,canceled_at=CASE WHEN ?='cancelled' THEN COALESCE(canceled_at,?) WHEN ?='active' THEN NULL ELSE canceled_at END,cancel_at_period_end=CASE WHEN ?='cancelled' THEN 0 ELSE cancel_at_period_end END,updated_at=? WHERE id=? AND (status!='cancelled' OR ?='cancelled') AND (provider_updated_at IS NULL OR provider_updated_at<=?)")
    .bind(status, remote.id, typeof remote.customerId === "string" ? remote.customerId : null, typeof remote.method === "string" ? remote.method : null, providerUpdated, status, now, status, status, now, status, status, now, row.id, status, providerUpdated).run();
  const current = await env.APP.prepare("SELECT status FROM abacate_subscription WHERE id=?").bind(row.id).first();
  return { status: current?.status || status, changed: Boolean(result.meta?.changes) };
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
  if (mode === "production" && env.BILLING_PRODUCTION_ENABLED !== "true") return failure("Cobranças de produção aguardam validação operacional.", 503);
  const billing = billingSettings(env, mode);
  if (!billingConfigured(env, mode)) return failure("Assinaturas ainda não estão configuradas.", 503);
  const { member, userId, acceptLegal } = context;
  if (!await hasCurrentLegalAcceptance(env, userId)) {
    if (!acceptLegal) return failure("Leia e aceite os Termos de Uso e a Política de Privacidade atuais antes de assinar.", 428);
    try { await recordCurrentLegalAcceptance(env, userId); }
    catch { return failure("Não foi possível registrar o aceite. Tente novamente.", 503); }
  }
  const devMode = billing.apiKey.startsWith("abc_dev_") ? 1 : 0;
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

export async function cancelSubscription(request, env, url) {
  const context = await getContext(request, env, url);
  if (context.response) return context.response;
  const mode = await getBillingMode(env), billing = billingSettings(env, mode);
  if (!billingConfigured(env, mode)) return failure("Assinaturas ainda não estão configuradas.", 503);
  const devMode = billing.apiKey.startsWith("abc_dev_") ? 1 : 0;
  const active = await env.APP.prepare("SELECT id,provider_subscription_id,status,dev_mode,cancel_requested_at FROM abacate_subscription WHERE organization_id=? AND dev_mode=? AND status IN ('active','past_due','cancelled') ORDER BY created_at DESC LIMIT 1").bind(context.member.id, devMode).first();
  if (active?.status === "cancelled") return json({ ok: true, status: "cancelled" });
  if (!active?.provider_subscription_id) return failure("Nenhuma assinatura ativa foi encontrada.", 404);
  const now = new Date().toISOString();
  if (!active.cancel_requested_at) {
    const reserved = await env.APP.prepare("UPDATE abacate_subscription SET cancel_requested_at=?,updated_at=? WHERE id=? AND status IN ('active','past_due') AND cancel_requested_at IS NULL")
      .bind(now, now, active.id).run();
    if (!reserved.meta?.changes) return json({ ok: true, status: "cancellation_in_progress" }, 202);
  } else {
    try {
      const current = await apiGet(env, "/subscriptions/get", { id: active.provider_subscription_id }, active.dev_mode === 1 ? "sandbox" : "production");
      const providerStatus = String(current?.status || current?.subscription?.status || "").toUpperCase();
      if (["CANCELLED", "CANCELED"].includes(providerStatus)) {
        await env.APP.prepare("UPDATE abacate_subscription SET status='cancelled',cancel_at_period_end=0,canceled_at=?,provider_updated_at=?,updated_at=? WHERE id=? AND status IN ('active','past_due')")
          .bind(now, now, now, active.id).run();
        return json({ ok: true, status: "cancelled" });
      }
      if (Date.now() - Date.parse(active.cancel_requested_at) < 30000) return json({ ok: true, status: "cancellation_in_progress" }, 202);
    } catch { return json({ ok: true, status: "cancellation_in_progress" }, 202); }
  }
  try {
    await api(env, "/subscriptions/cancel", { id: active.provider_subscription_id }, active.dev_mode === 1 ? "sandbox" : "production");
    const finishedAt = new Date().toISOString();
    await env.APP.prepare("UPDATE abacate_subscription SET status='cancelled',cancel_at_period_end=0,canceled_at=?,provider_updated_at=?,updated_at=? WHERE id=? AND status IN ('active','past_due')").bind(finishedAt, finishedAt, finishedAt, active.id).run();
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
  const mode = await getBillingMode(env), config = billingSettings(env, mode);
  if (!billingConfigured(env, mode)) return failure("Assinaturas ainda não estão configuradas.", 503);
  const devMode = config.apiKey.startsWith("abc_dev_") ? 1 : 0;
  const row = await env.APP.prepare("SELECT id,external_id,checkout_id,checkout_url,checkout_state,status,created_at,provider_subscription_id,provider_updated_at,cycle,period_end,dev_mode FROM abacate_subscription WHERE organization_id=? AND dev_mode=? AND status IN ('creating','pending','active','past_due','cancelled') ORDER BY created_at DESC LIMIT 1")
    .bind(context.member.id, devMode).first();
  if (!row) return json({ ok: true, status: "none" });
  try {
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
    env.APP.prepare("UPDATE abacate_subscription SET cycle=?,current_period_start=?,period_end=?,updated_at=? WHERE id=? AND status='active' AND changes()=1 AND (current_period_start IS NULL OR current_period_start<?)")
      .bind(cycle, start, end, now, row.id, start),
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

  const supported = new Set(["subscription.completed", "subscription.trial_started", "subscription.renewed", "subscription.payment_failed", "subscription.plan_changed", "subscription.cancelled"]);
  if (!supported.has(event.event)) return json({ received: true });
  const checkout = event.data.checkout || {}, sub = event.data.subscription || {}, customer = event.data.customer || {}, payment = event.data.payment || {};
  const checkoutId = typeof checkout.id === "string" ? checkout.id : null;
  const externalId = typeof checkout.externalId === "string" ? checkout.externalId : null;
  const providerId = typeof sub.id === "string" ? sub.id : null;
  if (!checkoutId && !externalId && !providerId) return json({ received: true });
  const row = await env.APP.prepare("SELECT id,status,checkout_id,provider_updated_at,cycle,period_end,provider_subscription_id FROM abacate_subscription WHERE dev_mode=? AND ((checkout_id=? AND ? IS NOT NULL) OR (external_id=? AND ? IS NOT NULL) OR (provider_subscription_id=? AND ? IS NOT NULL)) LIMIT 1").bind(isDevKey ? 1 : 0, checkoutId, checkoutId, externalId, externalId, providerId, providerId).first();
  if (!row) return json({ received: true });
  if (providerId) {
    try {
      const reconciled = await reconcileProviderSubscription(env, { ...row, provider_subscription_id: providerId }, mode);
      if (reconciled.status === "active") await recordPaidPeriod(env, row, event, sub, payment);
      const now = new Date().toISOString();
      await env.APP.prepare("INSERT OR IGNORE INTO abacate_billing_event (event_id,event_type,received_at) VALUES (?,?,?)").bind(event.id, event.event, now).run();
      return json({ received: true, reconciled: true });
    } catch (error) {
      console.error("AbacatePay webhook reconciliation failed:", error?.message || "unknown error");
      return failure("Não foi possível reconciliar este evento agora.", 503);
    }
  }
  const providerUpdated = payment.updatedAt || sub.updatedAt || event.createdAt || new Date().toISOString();
  if (Number.isNaN(Date.parse(providerUpdated))) return json({ received: true });
  const now = new Date().toISOString();
  const cycle = String(sub.frequency || row.cycle || "").toUpperCase();
  const paidAt = payment.updatedAt || now;
  const periodEnd = addCycle(paidAt, cycle) || row.period_end;
  const status = subscriptionStatusForEvent(event.event, row.status);
  const statements = [
    env.APP.prepare("INSERT OR IGNORE INTO abacate_billing_event (event_id,event_type,received_at) VALUES (?,?,?)").bind(event.id, event.event, now),
    env.APP.prepare("UPDATE abacate_subscription SET provider_subscription_id=COALESCE(?,provider_subscription_id),provider_customer_id=COALESCE(?,provider_customer_id),method=COALESCE(?,method),cycle=COALESCE(?,cycle),status=?,checkout_state=CASE WHEN checkout_state IN ('in_flight','unknown') THEN 'ready' ELSE checkout_state END,cancel_requested_at=CASE WHEN ?='subscription.cancelled' THEN COALESCE(cancel_requested_at,?) ELSE cancel_requested_at END,current_period_start=CASE WHEN ? IN ('subscription.completed','subscription.trial_started','subscription.renewed') THEN ? ELSE current_period_start END,period_end=CASE WHEN ? IN ('subscription.completed','subscription.trial_started','subscription.renewed') THEN ? ELSE period_end END,canceled_at=CASE WHEN ?='subscription.cancelled' THEN ? ELSE canceled_at END,provider_updated_at=?,updated_at=? WHERE id=? AND changes()=1 AND (provider_updated_at IS NULL OR provider_updated_at<?)")
      .bind(providerId, typeof customer.id === "string" ? customer.id : null, typeof sub.method === "string" ? sub.method : null, cycle || null, status, event.event, now, event.event, paidAt, event.event, periodEnd, event.event, now, providerUpdated, now, row.id, providerUpdated),
  ];
  await env.APP.batch(statements);
  return json({ received: true });
}
