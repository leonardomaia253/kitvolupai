import {summary} from './auth-latency.mjs';
import { createAuth, verifiedSession } from "./auth.mjs";
import { billingConfigured, getBillingMode, productionCheckoutAllowed } from "./billing.mjs";
import { checkBillingProvider } from "./billing-health.mjs";
import { readBoundedText } from "./request-body.mjs";
import { integrationReadiness } from "./integrations.mjs";
import { observabilitySummary } from './budget-alerts.mjs';
import { retentionSummary } from './retention.mjs';

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Vary": "Cookie" },
  });
}

function equalSecret(a, b) {
  const left = new TextEncoder().encode(a), right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) diff |= (left[i] || 0) ^ (right[i] || 0);
  return diff === 0;
}

export async function platformBillingMode(request, env, url) {
  if (!env.APP || !env.AUTH_SECRET || !env.PLATFORM_ADMIN_EMAIL) return response({ error: "Painel administrativo indisponível." }, 503);
  if (request.headers.get("Sec-Fetch-Site")?.toLowerCase() === "cross-site") return response({ error: "Origem inválida." }, 403);
  const origin = request.headers.get("Origin");
  if (origin) {
    try { if (new URL(origin).origin !== url.origin) return response({ error: "Origem inválida." }, 403); }
    catch { return response({ error: "Origem inválida." }, 403); }
  }

  let current;
  try { current = await verifiedSession(createAuth(env, request), env, request.headers); } catch { /* unsigned request */ }
  if (!current?.user?.id || !current.user.emailVerified) return response({ error: "Entre na conta administrativa com e-mail verificado." }, 401);
  if (String(current.user.email || "").toLowerCase() !== env.PLATFORM_ADMIN_EMAIL.toLowerCase()) return response({ error: "Acesso restrito ao administrador Volup." }, 403);

  if (request.method === "GET") {
    const mode = await getBillingMode(env);
    const configured = mode => billingConfigured(env, mode);
    const { results = [] } = await env.APP.prepare('SELECT mode,checked_at,result FROM billing_provider_health').all();
    const providerHealth = Object.fromEntries(results.map(row => {
      let result = {}; try { result = JSON.parse(row.result || '{}'); } catch { /* unavailable */ }
      return [row.mode, { checkedAt: row.checked_at, product: result.product, webhook: result.webhook,
        missingEvents: Array.isArray(result.missingEvents) ? result.missingEvents : [] }];
    }));
    const schedulerHealth = await env.APP.prepare("SELECT scheduled_at,completed_at,processed,review_required FROM billing_scheduler_health WHERE id='billing'").first();
    const ledger = await env.APP.prepare(`SELECT organization_id,dev_mode,kind,operation_id,charge_id,previous_status,status,amount_delta_brl_cents,recorded_at FROM billing_transition ORDER BY seq DESC LIMIT 100`).all();
    const funnel = (await env.APP.prepare("SELECT event,tool,SUM(total) AS total FROM funnel_daily WHERE day>=? GROUP BY event,tool ORDER BY event,tool")
      .bind(new Date(Date.now()-29*86400000).toISOString().slice(0,10)).all()).results || [];
    return response({
      mode,
      configured: configured(mode),
      sandboxConfigured: configured("sandbox"),
      productionConfigured: configured("production"),
      productionCheckoutEnabled: await productionCheckoutAllowed(env),
      integrations: integrationReadiness(env),
      providerHealth,
      schedulerHealth,
      latency:await summary(env.APP),
      support: await env.APP.prepare(`WITH recent AS (
        SELECT t.created_at, (SELECT MIN(m.created_at) FROM support_message m
          WHERE m.ticket_id=t.id AND m.author_role='admin') AS first_reply
        FROM support_ticket t WHERE t.created_at>=?
      ) SELECT COUNT(*) AS received, COUNT(first_reply) AS answered,
        ROUND(AVG((julianday(first_reply)-julianday(created_at))*1440)) AS minutes,
        (SELECT COUNT(*) FROM support_ticket WHERE status IN ('open','in_progress')) AS pending,
        (SELECT COUNT(*) FROM support_notification WHERE sent_at IS NULL) AS notifications
        FROM recent`).bind(new Date(Date.now()-30*86400000).toISOString()).first(),
      billingTransitions: ledger.results || [],
      funnel,
      retention: await retentionSummary(env.APP),
      observability: await observabilitySummary(env),
    });
  }
  if (request.method !== "POST") return response({ error: "Método não permitido." }, 405);
  if (!env.PLATFORM_ADMIN_TOKEN || !equalSecret(request.headers.get("X-Platform-Admin-Token") || "", env.PLATFORM_ADMIN_TOKEN)) return response({ error: "Chave operacional inválida." }, 401);
  if (request.headers.get("Content-Type") !== "application/json") return response({ error: "Envie JSON com Content-Type application/json." }, 415);

  let input;
  try {
    const raw = await readBoundedText(request, 1024);
    input = JSON.parse(raw);
    if (!input || Array.isArray(input) || typeof input !== "object" || Object.keys(input).some((key) => key !== "mode") || !["sandbox", "production"].includes(input.mode)) throw new Error();
  } catch (error) {
    return response({ error: error?.code === "body_too_large" ? "Requisição muito grande." : "Modo inválido." }, error?.code === "body_too_large" ? 413 : 400);
  }
  if (!billingConfigured(env, input.mode)) return response({ error: `Credenciais de ${input.mode === "sandbox" ? "sandbox" : "produção"} incompletas; o modo não foi alterado.` }, 409);
  let verifiedHealth;
  if (input.mode === "production") {
    const health = await checkBillingProvider(env, "production");
    if (health.product !== "ok" || health.webhook !== "ok") return response({ error: "Produto ou webhook de produção não validado na AbacatePay. O modo não foi alterado." }, 409);
    verifiedHealth = health;
  }
  const now = new Date().toISOString();
  const setting = env.APP.prepare("INSERT INTO platform_setting (id,value,updated_at,updated_by) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,updated_by=excluded.updated_by");
  await env.APP.batch([
    setting.bind("billing_mode", input.mode, now, current.user.id),
    env.APP.prepare("INSERT INTO platform_setting (id,value,updated_at,updated_by) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,updated_by=excluded.updated_by")
      .bind("billing_production_authorized", input.mode, now, current.user.id),
    ...(verifiedHealth ? [env.APP.prepare("INSERT INTO billing_provider_health (mode,next_check_at,checked_at,result) VALUES ('production',?,?,?) ON CONFLICT(mode) DO UPDATE SET next_check_at=excluded.next_check_at,checked_at=excluded.checked_at,result=excluded.result")
      .bind(new Date(Date.now() + 86400000).toISOString(), now, JSON.stringify(verifiedHealth))] : []),
  ]);
  return response({ mode: input.mode, configured: true });
}
