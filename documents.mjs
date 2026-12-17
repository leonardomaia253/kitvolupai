import { createAuth, verifiedSession } from "./auth.mjs";
import { getBillingMode } from "./billing.mjs";
import { readBoundedText } from "./request-body.mjs";

const FREE_MONTHLY_UNITS = 30;
const PRO_PERIOD_UNITS = 1000;

function reply(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Vary": "Cookie" },
  });
}

function sameOrigin(request, url) {
  if (request.headers.get("Sec-Fetch-Site")?.toLowerCase() === "cross-site") return false;
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try { return new URL(origin).origin === url.origin; } catch { return false; }
}

async function getUser(request, env) {
  if (!env.APP || !env.AUTH_SECRET) return { error: reply({ code: "accounts_unavailable", error: "Contas não estão configuradas." }, 503) };
  try {
    const session = await verifiedSession(createAuth(env, request), env, request.headers);
    if (session?.user?.id) return { user: session.user };
  } catch { /* treat an invalid session as unsigned */ }
  return { error: reply({ code: "authentication_required", error: "Entre na sua conta para acompanhar o uso da organização." }, 401) };
}

async function getQuota(env, organizationId, devMode) {
  const now = Date.now();
  const subscription = await env.APP.prepare(
    "SELECT id,current_period_start,access_until,dev_mode FROM billing_entitlement WHERE organization_id=? AND dev_mode=? AND current_period_start IS NOT NULL AND access_until>? ORDER BY created_at DESC LIMIT 1",
  ).bind(organizationId, devMode, new Date(now).toISOString()).first();
  if (subscription && Date.parse(subscription.current_period_start) <= now && Date.parse(subscription.access_until) > now) {
    return { tier: "pro", limit: PRO_PERIOD_UNITS, devMode: subscription.dev_mode, periodStart: subscription.current_period_start, periodEnd: subscription.access_until };
  }
  const monthStart = new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1)).toISOString();
  return { tier: "free", limit: FREE_MONTHLY_UNITS, devMode: 0, periodStart: monthStart, periodEnd: new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth() + 1, 1)).toISOString() };
}

async function usage(env, organizationId, policy) {
  const row = await env.APP.prepare(
    "SELECT COALESCE(SUM(units),0) AS used FROM usage_ledger WHERE organization_id=? AND feature='documents' AND dev_mode=? AND created_at>=?",
  ).bind(organizationId, policy.devMode, policy.periodStart).first();
  const used = Number(row?.used || 0);
  return { tier: policy.tier, used, limit: policy.limit, remaining: Math.max(0, policy.limit - used), periodEnd: policy.periodEnd };
}

export async function documentUsage(request, env, url) {
  if (!env.APP || !env.AUTH_SECRET) return reply({ code: "accounts_unavailable", error: "Contas não estão configuradas." }, 503);
  if (!sameOrigin(request, url)) return reply({ code: "invalid_origin", error: "Origem inválida." }, 403);
  if (request.method !== "GET" && request.method !== "POST") return reply({ code: "method_not_allowed", error: "Método não permitido." }, 405);
  const { user, error: authError } = await getUser(request, env);
  if (!user) return authError;

  let organizationId, idempotencyKey, units = 0;
  if (request.method === "GET") {
    organizationId = url.searchParams.get("organizationId");
  } else {
    if (request.headers.get("Content-Type") !== "application/json") return reply({ code: "invalid_content_type", error: "Envie JSON válido." }, 415);
    try {
      const payload = JSON.parse(await readBoundedText(request, 2048));
      if (!payload || Array.isArray(payload) || typeof payload !== "object" || Object.keys(payload).some(key => !["organizationId", "idempotencyKey", "units"].includes(key))) throw new Error();
      organizationId = payload.organizationId;
      idempotencyKey = payload.idempotencyKey;
      units = payload.units;
      if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9_-]{12,80}$/.test(idempotencyKey) || !Number.isSafeInteger(units) || units < 1 || units > 30) throw new Error();
    } catch (cause) {
      if (cause?.code === "body_too_large") return reply({ code: "payload_too_large", error: "Requisição muito grande." }, 413);
      return reply({ code: "invalid_input", error: "Dados de uso inválidos." }, 400);
    }
  }
  if (typeof organizationId !== "string" || organizationId.length < 1 || organizationId.length > 128) return reply({ code: "invalid_input", error: "Selecione uma organização válida." }, 400);

  try {
    const member = await env.APP.prepare("SELECT id FROM organization WHERE id=? AND EXISTS (SELECT 1 FROM member WHERE organizationId=? AND userId=?) LIMIT 1")
      .bind(organizationId, organizationId, user.id).first();
    if (!member) return reply({ code: "workspace_forbidden", error: "Você não tem acesso a esta organização." }, 403);

    if (request.method === "POST" && env.LINKS) {
      const now = Date.now(), key = `document-usage:${user.id}:${request.headers.get("CF-Connecting-IP") || "unknown"}`;
      const rate = await env.LINKS.prepare(
        "INSERT INTO durable_rate_limits (key,window_start,hits) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN excluded.window_start-durable_rate_limits.window_start>=60000 THEN 1 ELSE MIN(durable_rate_limits.hits+1,21) END,window_start=CASE WHEN excluded.window_start-durable_rate_limits.window_start>=60000 THEN excluded.window_start ELSE durable_rate_limits.window_start END RETURNING hits",
      ).bind(key, now).first();
      if (Number(rate?.hits || 0) > 20) return reply({ code: "rate_limited", error: "Muitas solicitações. Aguarde um minuto." }, 429);
    }

    const billingMode = await getBillingMode(env);
    const policy = await getQuota(env, member.id, billingMode === "sandbox" ? 1 : 0);
    if (request.method === "GET") return reply(await usage(env, member.id, policy));

    const ledgerKey = `documents:${idempotencyKey}`;
    const existing = await env.APP.prepare("SELECT id,units,user_id,feature FROM usage_ledger WHERE organization_id=? AND idempotency_key=? LIMIT 1").bind(member.id, ledgerKey).first();
    if (existing) {
      if (existing.feature !== "documents" || existing.user_id !== user.id || Number(existing.units) !== units) return reply({ code: "idempotency_conflict", error: "Esta chave de uso já foi utilizada." }, 409);
      return reply(await usage(env, member.id, policy));
    }

    const now = new Date().toISOString();
    const inserted = await env.APP.prepare(
      "INSERT OR IGNORE INTO usage_ledger (id,organization_id,user_id,feature,units,idempotency_key,created_at,dev_mode) SELECT ?,?,?, 'documents',?,?,?,? WHERE COALESCE((SELECT SUM(units) FROM usage_ledger WHERE organization_id=? AND feature='documents' AND dev_mode=? AND created_at>=?),0)+?<=?",
    ).bind(crypto.randomUUID(), member.id, user.id, units, ledgerKey, now, policy.devMode, member.id, policy.devMode, policy.periodStart, units, policy.limit).run();
    if (Number(inserted?.meta?.changes || 0) !== 1) {
      // A concurrent request may have reserved this key after the initial read.
      const concurrent = await env.APP.prepare("SELECT units,user_id,feature FROM usage_ledger WHERE organization_id=? AND idempotency_key=?").bind(member.id, ledgerKey).first();
      if (concurrent) {
        if (concurrent.feature !== "documents" || concurrent.user_id !== user.id || Number(concurrent.units) !== units) return reply({ code: "idempotency_conflict", error: "Esta chave de uso já foi utilizada." }, 409);
        return reply(await usage(env, member.id, policy));
      }
      return reply({ code: "usage_limit_reached", error: policy.tier === "free" ? "Sua cota gratuita deste mês foi usada. Assine o Pro para continuar." : "A cota Pro deste ciclo foi atingida.", ...(await usage(env, member.id, policy)) }, 402);
    }
    return reply(await usage(env, member.id, policy));
  } catch (error) {
    console.error("Document quota request failed:", error?.name || "Error");
    return reply({ code: "quota_unavailable", error: "Não foi possível conferir o limite agora. Tente novamente." }, 503);
  }
}
