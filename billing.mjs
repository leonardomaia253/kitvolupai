import { createAuth } from "./auth.mjs";
import { hasCurrentLegalAcceptance, recordCurrentLegalAcceptance } from "./legal.mjs";
import { readBoundedText } from "./request-body.mjs";

const API = "https://api.abacatepay.com/v2";
const encoder = new TextEncoder();

export function billingConfigured(env, mode = "production") {
  const config = billingSettings(env, mode);
  return Boolean(config.apiKey && config.webhookSecret && config.productId);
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

async function getContext(request, env, url) {
  if (!env.APP || !env.AUTH_SECRET) return { response: failure("Cobrança indisponível neste ambiente.", 503) };
  if (!sameOrigin(request, url)) return { response: failure("Origem da requisição inválida.", 403) };
  const auth = createAuth(env);
  let current;
  try { current = await auth.api.getSession({ headers: request.headers }); } catch { /* no session */ }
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

async function api(env, path, body, mode = "production") {
  const config = billingSettings(env, mode);
  const response = await fetch(`${API}${path}`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const raw = await response.text();
  if (raw.length > 65536) throw new Error("Resposta do provedor acima do limite.");
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error("Resposta inválida do provedor."); }
  if (!response.ok || data?.error || data?.success === false) throw new Error("O provedor recusou a solicitação.");
  return data?.data ?? data;
}

function newId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return `${prefix}_${[...bytes].map(x => x.toString(16).padStart(2, "0")).join("")}`;
}

export async function createCheckout(request, env, url) {
  const context = await getContext(request, env, url);
  if (context.response) return context.response;
  const mode = await getBillingMode(env);
  const billing = billingSettings(env, mode);
  if (!billing.apiKey || !billing.webhookSecret || !billing.productId) return failure("Assinaturas ainda não estão configuradas.", 503);
  const { member, userId, acceptLegal } = context;
  if (!await hasCurrentLegalAcceptance(env, userId)) {
    if (!acceptLegal) return failure("Leia e aceite os Termos de Uso e a Política de Privacidade atuais antes de assinar.", 428);
    try { await recordCurrentLegalAcceptance(env, userId); }
    catch { return failure("Não foi possível registrar o aceite. Tente novamente.", 503); }
  }
  const devMode = billing.apiKey.startsWith("abc_dev_") ? 1 : 0;
  const existing = await env.APP.prepare("SELECT id,status,checkout_url FROM abacate_subscription WHERE organization_id=? AND ((dev_mode=? AND status IN ('creating','pending','active','past_due')) OR (dev_mode=0 AND ?=1 AND status IN ('active','past_due'))) ORDER BY CASE WHEN status IN ('active','past_due') THEN 0 ELSE 1 END,dev_mode ASC,created_at DESC LIMIT 1").bind(member.id, devMode, devMode).first();
  if (existing?.status === "active" || existing?.status === "past_due") return failure("Esta organização já tem uma assinatura ativa.", 409);
  if (existing?.status === "pending" && existing.checkout_url) return json({ checkoutUrl: existing.checkout_url });
  if (existing?.status === "creating" || existing?.status === "pending") return failure("Já existe uma solicitação de checkout em andamento. Tente novamente em instantes.", 409);

  const now = new Date().toISOString(), id = newId("org"), externalId = newId("kit");
  try {
    await env.APP.prepare("INSERT INTO abacate_subscription (id,organization_id,external_id,plan,status,dev_mode,created_at,updated_at) VALUES (?,?,?,'pro','creating',?,?,?)")
      .bind(id, member.id, externalId, devMode, now, now).run();
  } catch { return failure("Já existe uma assinatura ou checkout aberto para esta organização.", 409); }

  try {
    const origin = new URL(env.APP_ORIGIN || url.origin).origin;
    const result = await api(env, "/subscriptions/create", {
      items: [{ id: billing.productId, quantity: 1 }],
      externalId,
      completionUrl: `${origin}/conta/?billing=success`,
      returnUrl: `${origin}/conta/?billing=cancelled`,
      methods: ["CARD"],
    }, mode);
    const checkoutUrl = new URL(result.url);
    if (checkoutUrl.protocol !== "https:" || !/(^|\.)abacatepay\.com$/i.test(checkoutUrl.hostname) || !result.id) throw new Error("Checkout do provedor inválido.");
    await env.APP.prepare("UPDATE abacate_subscription SET checkout_id=?,checkout_url=?,status='pending',updated_at=? WHERE id=? AND status='creating'")
      .bind(result.id, checkoutUrl.href, new Date().toISOString(), id).run();
    return json({ checkoutUrl: checkoutUrl.href });
  } catch (error) {
    await env.APP.prepare("UPDATE abacate_subscription SET status='failed',updated_at=? WHERE id=? AND status='creating'").bind(new Date().toISOString(), id).run();
    console.error("AbacatePay checkout request failed:", error?.message || "unknown error");
    return failure("Não foi possível abrir o checkout agora. Tente novamente.", 502);
  }
}

export async function cancelSubscription(request, env, url) {
  const context = await getContext(request, env, url);
  if (context.response) return context.response;
  const mode = await getBillingMode(env), billing = billingSettings(env, mode);
  if (!billing.apiKey || !billing.webhookSecret || !billing.productId) return failure("Assinaturas ainda não estão configuradas.", 503);
  const devMode = billing.apiKey.startsWith("abc_dev_") ? 1 : 0;
  const active = await env.APP.prepare("SELECT id,provider_subscription_id,status,dev_mode FROM abacate_subscription WHERE organization_id=? AND (dev_mode=? OR dev_mode=0) AND (dev_mode=0 OR ?=1) AND status IN ('active','past_due') ORDER BY dev_mode ASC,created_at DESC LIMIT 1").bind(context.member.id, devMode, devMode).first();
  if (!active?.provider_subscription_id) return failure("Nenhuma assinatura ativa foi encontrada.", 404);
  try {
    await api(env, "/subscriptions/cancel", { id: active.provider_subscription_id }, active.dev_mode === 1 ? "sandbox" : "production");
    const now = new Date().toISOString();
    await env.APP.prepare("UPDATE abacate_subscription SET status='cancelled',cancel_at_period_end=0,canceled_at=?,provider_updated_at=?,updated_at=? WHERE id=?").bind(now, now, now, active.id).run();
    return json({ ok: true, status: "cancelled" });
  } catch (error) {
    console.error("AbacatePay cancellation failed:", error?.message || "unknown error");
    return failure("Não foi possível cancelar a assinatura agora. Tente novamente.", 502);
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
  const row = await env.APP.prepare("SELECT id,status,provider_updated_at,cycle,period_end FROM abacate_subscription WHERE dev_mode=? AND ((checkout_id=? AND ? IS NOT NULL) OR (external_id=? AND ? IS NOT NULL) OR (provider_subscription_id=? AND ? IS NOT NULL)) LIMIT 1").bind(isDevKey ? 1 : 0, checkoutId, checkoutId, externalId, externalId, providerId, providerId).first();
  if (!row) return json({ received: true });
  const providerUpdated = payment.updatedAt || sub.updatedAt || event.createdAt || new Date().toISOString();
  const now = new Date().toISOString();
  const cycle = String(sub.frequency || row.cycle || "").toUpperCase();
  const paidAt = payment.updatedAt || now;
  const periodEnd = addCycle(paidAt, cycle) || row.period_end;
  const status = subscriptionStatusForEvent(event.event, row.status);
  const statements = [
    env.APP.prepare("INSERT OR IGNORE INTO abacate_billing_event (event_id,event_type,received_at) VALUES (?,?,?)").bind(event.id, event.event, now),
    env.APP.prepare("UPDATE abacate_subscription SET provider_subscription_id=COALESCE(?,provider_subscription_id),provider_customer_id=COALESCE(?,provider_customer_id),method=COALESCE(?,method),cycle=COALESCE(?,cycle),status=?,current_period_start=CASE WHEN ? IN ('subscription.completed','subscription.trial_started','subscription.renewed') THEN ? ELSE current_period_start END,period_end=CASE WHEN ? IN ('subscription.completed','subscription.trial_started','subscription.renewed') THEN ? ELSE period_end END,canceled_at=CASE WHEN ?='subscription.cancelled' THEN ? ELSE canceled_at END,provider_updated_at=?,updated_at=? WHERE id=? AND changes()=1 AND (provider_updated_at IS NULL OR provider_updated_at<=?)")
      .bind(providerId, typeof customer.id === "string" ? customer.id : null, typeof sub.method === "string" ? sub.method : null, cycle || null, status, event.event, paidAt, event.event, periodEnd, event.event, now, providerUpdated, now, row.id, providerUpdated),
  ];
  await env.APP.batch(statements);
  return json({ received: true });
}
