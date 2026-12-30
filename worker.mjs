import {timed} from './auth-latency.mjs';
import { findEntitlement } from './entitlements.mjs';
import { createAuth, verifiedSession } from "./auth.mjs";
import { abacateWebhook, billingConfigured, cancelSubscription, getBillingMode, reconcileBilling } from "./billing.mjs";
import { platformBillingMode } from "./platform-admin.mjs";
import {adminStepup,hasAdminStepup} from './admin-stepup.mjs';
import {publicLinkTarget,reportLink,moderateLinks} from './link-abuse.mjs';
import { partnerFinance, reconcilePartnerPayouts, runAutomaticPartnerPayout } from './partner-finance.mjs';
import { partnerPortal, partnerReferral, referralLanding } from './partner-portal.mjs';
import { partnerApplications } from './partner-applications.mjs';
import { aiFeature } from "./ai.mjs";
import { supportApi } from "./support.mjs";
import { notifySupport } from './support-notifications.mjs';
import { notifyPartners, redactOldPartnerEmails } from './partner-notifications.mjs';
import { notifyFinanceAlerts } from './finance-alerts.mjs';
import { readiness } from './health.mjs';
import { acceptCurrentLegal, hasCurrentLegalAcceptance, PRIVACY_VERSION, TERMS_VERSION } from "./legal.mjs";
import { readBoundedBytes, readBoundedText } from "./request-body.mjs";
import { integrationApi, materialsApi } from "./integrations.mjs";
import { documentUsage } from "./documents.mjs";
import { signupConfigured, verifySignup } from "./signup-protection.mjs";
import { refundPayment } from "./refunds.mjs";
import { reconcileScheduled, recordBillingSchedulerHealth } from "./billing-scheduler.mjs";
import { scheduleTransparentSubscriptions } from './transparent-subscription-scheduler.mjs';
import { transparentBillingApi, transparentCheckoutAvailable } from './transparent-billing-api.mjs';
import { refreshBillingHealth, registerMissingProductionWebhook, registerTransparentWebhookSupplement } from "./billing-health.mjs";
import { reserveSeoQuota, reserveOrganizationSeo } from "./seo-quota.mjs";
import { needsLighthouseReview } from "./lighthouse-audits.mjs";
import { scanPlayRepository, validPlayInput } from "./play-audit.mjs";
import { signPlayCursor, readPlayCursor } from "./play-cursor.mjs";
import { cleanDurableRateLimits } from "./durable-rate-cleanup.mjs";
import { saveProposal, savedProposalApi } from "./saved-proposals.mjs";

import { validWorkspaceTimestamp, validPricingPolicy, validLeadPolicy, upsertWorkspaceChange, upsertWorkspaceDeletion } from './workspace-records.mjs';
import { pricingApprovals, verifyProposalPricing, consumePricingApproval } from './pricing-approvals.mjs';
import { funnelMetricsApi } from './funnel-metrics.mjs';
import { webVitalsApi } from './web-vitals-api.mjs';
import { checkBudgetAlerts } from './budget-alerts.mjs';
import { TOOL_LIMITS, SEO_LIMITS, publicPricing } from './pricing-catalog.mjs';
import { organizationPlanUsage } from './pricing-usage.mjs';
import { reserveServiceRequest } from './ai-cost.mjs';

const encoder = new TextEncoder();
const memory = new Map();
const windows = new Map();

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
}

function clientKey(request) {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

function allow(request, key, max, windowMs, subject = clientKey(request)) {
  const now = Date.now();
  const id = `${key}:${subject}`;
  const kept = (windows.get(id) || []).filter(at => now - at < windowMs);
  if (kept.length >= max) return false;
  kept.push(now);
  windows.set(id, kept);
  return true;
}

async function allowDurable(env, request, key, max, windowMs, subject = clientKey(request)) {
  if (!env.LINKS) return allow(request, key, max, windowMs, subject);
  const now = Date.now(), id = `${key}:${subject}`;
  const row = await env.LINKS.prepare(
    "INSERT INTO durable_rate_limits (key, window_start, hits) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET hits = CASE WHEN excluded.window_start - durable_rate_limits.window_start >= ? THEN 1 ELSE MIN(durable_rate_limits.hits + 1, ?) END, window_start = CASE WHEN excluded.window_start - durable_rate_limits.window_start >= ? THEN excluded.window_start ELSE durable_rate_limits.window_start END RETURNING hits",
  ).bind(id, now, windowMs, max + 1, windowMs).first();
  if (Math.random() < 0.01) await cleanDurableRateLimits(env.LINKS, now).catch(() => {});
  return Number(row?.hits || 0) <= max;
}

function owner(request) {
  const value = request.headers.get("Cookie")?.split(";").map(x => x.trim()).find(x => x.startsWith("kit_owner="))?.slice(10);
  if (value && /^[A-Za-z0-9_-]{24}$/.test(value)) return { value, cookie: null };
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  const created = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { value: created, cookie: `kit_owner=${created}; Path=/api/links; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict` };
}

function cookieHeaders(ownerData) {
  return ownerData.cookie ? { "Set-Cookie": ownerData.cookie } : {};
}

async function readLinks(env, own) {
  if (env.LINKS) {
    const { results } = await env.LINKS.prepare("SELECT code, url, clicks, owner FROM short_links WHERE owner = ? ORDER BY created_at DESC LIMIT 1000").bind(own).all();
    return results || [];
  }
  return [...memory.values()].filter(item => item.owner === own);
}

async function putLink(env, item) {
  if (env.LINKS) {
    await env.LINKS.prepare("INSERT INTO short_links (code, url, clicks, owner, created_at) VALUES (?, ?, 0, ?, ?)").bind(item.code, item.url, item.owner, new Date().toISOString()).run();
  } else memory.set(item.code, item);
}

async function getLink(env, code, increment = false) {
  if (env.LINKS) {
    if (increment) await env.LINKS.prepare("UPDATE short_links SET clicks = clicks + 1 WHERE code = ?").bind(code).run();
    return env.LINKS.prepare("SELECT code, url, clicks, owner FROM short_links WHERE code = ? AND disabled_at IS NULL").bind(code).first();
  }
  const item = memory.get(code);
  if (item && increment) item.clicks++;
  return item;
}

function safeSameOrigin(request, url) {
  if (request.headers.get("Sec-Fetch-Site")?.toLowerCase() === "cross-site") return false;
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.host === url.host && ["http:", "https:"].includes(parsed.protocol);
  } catch { return false; }
}

function headersFor(request, contentType) {
  const headers = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com https://static.cloudflareinsights.com; style-src 'self'; img-src 'self'; connect-src 'self' https://challenges.cloudflare.com https://cloudflareinsights.com; frame-src https://challenges.cloudflare.com; font-src 'self'",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Type": contentType,
  };
  if (new URL(request.url).protocol === "https:") headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  if (new URL(request.url).pathname === '/conta/' || new URL(request.url).pathname === '/conta') {
    headers['Content-Security-Policy']=headers['Content-Security-Policy']
      .replace("script-src 'self'", "script-src 'self' https://abacatepay.com https://*.abacatepay.com")
      .replace("connect-src 'self'", "connect-src 'self' https://abacatepay.com https://*.abacatepay.com")
      .replace('frame-src https://challenges.cloudflare.com', 'frame-src https://challenges.cloudflare.com https://abacatepay.com https://*.abacatepay.com');
  }
  return headers;
}

function error(message, status) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

function noStoreJson(data, status = 200, headers = {}) {
  return json(data, status, { "Cache-Control": "no-store", "Vary": "Cookie", ...headers });
}

async function currentSession(auth, request, env) {
  try { return await verifiedSession(auth, env, request.headers); }
  catch { return null; }
}

async function organizationMembership(env, organizationId, userId) {
  if (typeof organizationId !== "string" || organizationId.length > 128) return null;
  return env.APP.prepare(
    "SELECT o.id, o.name, o.slug, m.role FROM organization o JOIN member m ON m.organizationId = o.id WHERE o.id = ? AND m.userId = ? LIMIT 1",
  ).bind(organizationId, userId).first();
}

async function proposalAccess(request, env, organizationId) {
  if (!env.APP || !env.AUTH_SECRET) return noStoreJson({ error: "Contas indisponíveis." }, 503);
  if (request.method !== "GET" && !safeSameOrigin(request, new URL(request.url))) return error("Origem inválida.", 403);
  const current = await currentSession(createAuth(env), request, env);
  if (!current?.user?.id) return noStoreJson({ error: "Entre na conta para acessar propostas salvas." }, 401);
  const member=await organizationMembership(env,organizationId,current.user.id);
  if (!member) return noStoreJson({ error: "Organização inválida." }, 403);
  return { userId: current.user.id,role:member.role };
}

async function linksOwner(request, env) {
  const cookie = request.headers.get("Cookie") || "";
  if (env.APP && env.AUTH_SECRET && /(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=/.test(cookie)) {
    const auth = createAuth(env), current = await currentSession(auth, request, env);
    const organizationId = current?.session?.activeOrganizationId;
    if (current?.user?.id && organizationId && await organizationMembership(env, organizationId, current.user.id)) {
      return { value: `org_${organizationId}`, cookie: null, shared: true };
    }
  }
  return { ...owner(request), shared: false };
}

const workspaceCollections = new Set(["companies", "followups", "goal-scenarios", "leads", "stale", "tool-history", "pricing-policy", "lead-policy"]);

async function workspaceApi(request, env, url) {
  if (!env.APP || !env.AUTH_SECRET) return error("Contas ainda não estão configuradas neste ambiente.", 503);
  const auth = createAuth(env);
  const current = await currentSession(auth, request, env);
  if (!current?.user?.id) return noStoreJson({ error: "Entre na sua conta para continuar." }, 401);

  if (url.pathname === "/api/workspace" && request.method === "GET") {
    const [billingMode, organizationQuery, legalAccepted] = await Promise.all([
      getBillingMode(env),
      env.APP.prepare("SELECT o.id, o.name, o.slug, m.role FROM organization o JOIN member m ON m.organizationId = o.id WHERE m.userId = ? ORDER BY o.createdAt ASC LIMIT 100").bind(current.user.id).all(),
      hasCurrentLegalAcceptance(env, current.user.id),
    ]);
    const devMode = billingMode === "sandbox" ? 1 : 0;
    const { results = [] } = organizationQuery;
    const subscriptionByOrg = new Map();
    if (results.length) {
      const subscriptions = await env.APP.prepare(`
        WITH ranked AS (
          SELECT b.organization_id, b.id, b.plan, b.status, b.current_period_start, b.period_end, b.cancel_at_period_end, b.dev_mode, b.created_at, b.provider, e.access_until,
            ROW_NUMBER() OVER (PARTITION BY b.organization_id ORDER BY CASE WHEN e.access_until > ? THEN 0 ELSE 1 END, b.dev_mode ASC, b.created_at DESC) AS position
          FROM billing_subscription b LEFT JOIN billing_entitlement e ON e.id=b.id AND e.provider=b.provider
          WHERE b.organization_id IN (SELECT value FROM json_each(?)) AND (b.status IN ('creating','pending','active','past_due') OR (b.status='cancelled' AND e.access_until>?))
            AND (b.dev_mode = 0 OR (b.dev_mode = 1 AND ? = 1))
        )
        SELECT s.organization_id, s.plan, s.status, s.current_period_start AS currentPeriodStart,
          s.period_end AS periodEnd, s.access_until AS accessUntil, s.cancel_at_period_end AS cancelAtPeriodEnd, s.dev_mode AS devMode, s.provider,
          CASE WHEN s.access_until > ? AND s.current_period_start IS NOT NULL THEN COUNT(u.id) ELSE 0 END AS aiUsed
        FROM ranked s
        LEFT JOIN usage_ledger u ON u.organization_id = s.organization_id AND u.feature = 'ai'
          AND u.dev_mode = s.dev_mode AND u.created_at >= s.current_period_start
        WHERE s.position = 1
        GROUP BY s.id
      `).bind(new Date().toISOString(), JSON.stringify(results.map((org) => org.id)), new Date().toISOString(), devMode, new Date().toISOString()).all();
      for (const subscription of subscriptions.results || []) subscriptionByOrg.set(subscription.organization_id, subscription);
    }
    const organizations = results.map((org) => {
      const subscription = subscriptionByOrg.get(org.id);
      const used = subscription?.accessUntil > new Date().toISOString() ? Number(subscription.aiUsed || 0) : 0;
      if (subscription) delete subscription.organization_id;
      return { ...org, subscription: subscription || { plan: "free", status: "free" }, aiUsage: { used, limit: 100, remaining: Math.max(0, 100 - used) } };
    });
    const checkoutAllowed = await transparentCheckoutAvailable(env, billingMode);
    const billingProviders = { abacatepay: billingConfigured(env, billingMode) };
    const billingEnabled = Object.values(billingProviders).some(Boolean);
    const platformAdmin = String(current.user.email || "").toLowerCase() === String(env.PLATFORM_ADMIN_EMAIL || "").toLowerCase();
    return noStoreJson({ user: { id: current.user.id, name: current.user.name, email: current.user.email }, organizations, billingEnabled, billingProviders, checkoutAllowed, billingMode, platformAdmin, accountEmailEnabled: Boolean(env.EMAIL && env.AUTH_EMAIL_FROM && env.ACCOUNT_EMAIL_ENABLED === "true"), legalAccepted, termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION });
  }

  if (url.pathname !== "/api/workspace/data" || !["GET", "PUT"].includes(request.method)) return error("Método não permitido.", 405);
  if (request.method === "PUT" && (!safeSameOrigin(request, url) || request.headers.get("Content-Type") !== "application/json")) return error("Origem ou formato da requisição inválido.", 403);

  let organizationId = url.searchParams.get("organizationId"), payload;
  if (request.method === "PUT") {
    try {
      const raw = await readBoundedText(request, 1_000_000);
      payload = JSON.parse(raw);
      if (!payload || Array.isArray(payload) || typeof payload !== "object" || Object.keys(payload).some(key => !["organizationId", "stores"].includes(key)) || !payload.stores || Array.isArray(payload.stores) || typeof payload.stores !== "object") throw new Error();
      organizationId = payload.organizationId;
    } catch (cause) {
      if (cause?.code === "body_too_large") return error("Os dados excedem o limite de sincronização.", 413);
      return error("Envie uma lista válida de dados comerciais.", 400);
    }
  }
  const member = await organizationMembership(env, organizationId, current.user.id);
  if (!member) return noStoreJson({ error: "Você não tem acesso a esta organização." }, 403);

  if (request.method === "GET") {
    const cursorToken = url.searchParams.get("cursor");
    let cursorCollection = "", cursorRecordId = "";
    if (cursorToken) {
      try {
        if (cursorToken.length > 256) throw new Error();
        const base64 = cursorToken.replace(/-/g, "+").replace(/_/g, "/");
        const decoded = JSON.parse(atob(base64 + "=".repeat((4 - base64.length % 4) % 4)));
        if (!Array.isArray(decoded) || decoded.length !== 2 || !workspaceCollections.has(decoded[0]) || typeof decoded[1] !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(decoded[1])) throw new Error();
        [cursorCollection, cursorRecordId] = decoded;
      } catch { return error("Cursor de leitura inválido.", 400); }
    }
    const pageSize = 250;
    const [recordResult, state] = await Promise.all([env.APP.prepare(
      "SELECT collection, record_id, payload, updated_at, deleted FROM commercial_record WHERE organization_id = ? AND (collection > ? OR (collection = ? AND record_id > ?)) ORDER BY collection, record_id LIMIT ?",
    ).bind(member.id, cursorCollection, cursorCollection, cursorRecordId, pageSize + 1).all(), env.APP.prepare("SELECT initialized FROM workspace_state WHERE organization_id = ?").bind(member.id).first()]);
    const { results = [] } = recordResult;
    const hasMore = results.length > pageSize;
    const page = hasMore ? results.slice(0, pageSize) : results;
    const stores = Object.fromEntries([...workspaceCollections].map(key => [key, []]));
    for (const row of page) {
      if (!workspaceCollections.has(row.collection)) continue;
      try { stores[row.collection].push({ id: row.record_id, record: JSON.parse(row.payload), updatedAt: row.updated_at, deleted: Boolean(row.deleted) }); } catch { /* Ignore a corrupt row without exposing SQL details. */ }
    }
    const last = page.at(-1);
    const nextCursor = hasMore && last ? btoa(JSON.stringify([last.collection, last.record_id])).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : null;
    return noStoreJson({ organizationId: member.id, initialized: Boolean(state?.initialized), stores, nextCursor });
  }

  const entries = Object.entries(payload.stores);
  if (entries.some(([key, value]) => key === 'pricing-policy' && (value?.changes?.length || value?.deletedIds?.length)) &&
      !String(member.role || '').split(',').some(role => ['owner','admin'].includes(role.trim())))
    return noStoreJson({error:'Somente administradores podem alterar a política de preços.'},403);
  if (!entries.length || entries.some(([collection, records]) => !workspaceCollections.has(collection) || !records || Array.isArray(records) || typeof records !== "object" || !Array.isArray(records.changes) || records.changes.length > 1000 || !Array.isArray(records.deletedIds) || records.deletedIds.length > 1000)) return error("Confira as coleções e o limite de mil alterações por ferramenta.", 400);
  const now = new Date().toISOString();
  const statements = [];
  for (const [collection, records] of entries) {
    const seen = new Set();
    for (const item of records.changes) {
      if (!item || Array.isArray(item) || typeof item !== "object" || Object.keys(item).some(key => !["id", "record", "updatedAt"].includes(key)) || !item.record || Array.isArray(item.record) || typeof item.record !== "object") return error("Há um registro com formato inválido.", 400);
      const id = String(item.id || ""), updatedAt = String(item.updatedAt || "");
      if (!/^[A-Za-z0-9_-]{1,120}$/.test(id) || seen.has(id) || !validWorkspaceTimestamp(updatedAt)) return error("Cada registro precisa ter identificador e data de atualização válidos.", 400);
      if (collection === "pricing-policy" && !validPricingPolicy(id, item.record)) return error("A política de preços é inválida.", 400);
      if (collection === "lead-policy" && !validLeadPolicy(id, item.record)) return error("Os pesos da qualificação são inválidos.", 400);
      const serialized = JSON.stringify(item.record);
      if (encoder.encode(serialized).length > 65536) return error("Um registro excede 64 KB.", 413);
      seen.add(id);
    }
    for (const item of records.deletedIds) {
      if (!item || Array.isArray(item) || typeof item !== "object" || Object.keys(item).some(key => !["id", "updatedAt"].includes(key))) return error("Há uma exclusão com formato inválido.", 400);
      const id = String(item.id || ""), updatedAt = String(item.updatedAt || "");
      if (!/^[A-Za-z0-9_-]{1,120}$/.test(id) || seen.has(id) || !validWorkspaceTimestamp(updatedAt)) return error("Cada exclusão precisa ter identificador e data de atualização válidos.", 400);
      seen.add(id);
    }
    if (records.changes.length) statements.push(env.APP.prepare(
      upsertWorkspaceChange,
    ).bind(member.id, collection, current.user.id, JSON.stringify(records.changes)));
    if (records.deletedIds.length) statements.push(env.APP.prepare(
      upsertWorkspaceDeletion,
    ).bind(member.id, collection, current.user.id, JSON.stringify(records.deletedIds)));
  }
  statements.push(env.APP.prepare(
    "INSERT INTO workspace_state (organization_id, initialized, updated_at) VALUES (?, 1, ?) ON CONFLICT(organization_id) DO UPDATE SET initialized = 1, updated_at = excluded.updated_at",
  ).bind(member.id, now));
  await env.APP.batch(statements);
  return noStoreJson({ ok: true, updatedAt: now });
}

const toolQuotas = TOOL_LIMITS;

async function playAudit(request, env, url) {
  if (request.method !== 'POST' || !safeSameOrigin(request, url) || request.headers.get('Content-Type') !== 'application/json')
    return noStoreJson({ error: 'Origem ou formato inválido.' }, 403);
  let input;
  try {
    input = JSON.parse(await readBoundedText(request, 8192));
    if (!input || Array.isArray(input) || Object.keys(input).some(k => !['repository', 'token', 'organizationId', 'cursor'].includes(k))) throw new Error();
  } catch { return noStoreJson({ error: 'Solicitação inválida.' }, 400); }
  if (!validPlayInput(input)) return noStoreJson({ error: 'Informe owner/repositório e um token GitHub válido.' }, 400);
  if (input.token) {
    const current = env.APP && env.AUTH_SECRET ? await currentSession(createAuth(env, request), request, env) : null;
    if (!current?.user?.id) return noStoreJson({ error: 'Entre na conta do Kit para usar um token GitHub.' }, 401);
  }
  const continuation = input.cursor ? await readPlayCursor(env.AUTH_SECRET, input.repository, input.cursor) : null;
  if (input.cursor && !continuation) return noStoreJson({ error: 'Continuação inválida ou expirada. Inicie outra análise.' }, 400);
  if (!await allowDurable(env, request, continuation ? 'play-continue' : 'play-scan', continuation ? 120 : 30, 3600000)) return noStoreJson({ error: 'Limite de análises por hora atingido.' }, 429);
  if (continuation) {
    try {
      const { next, ...report } = await scanPlayRepository({ repository: input.repository, token: input.token, continuation });
      return noStoreJson({ ...report, nextCursor: next ? await signPlayCursor(env.AUTH_SECRET, input.repository, next, continuation.expires) : null });
    } catch { return noStoreJson({ error: 'Não foi possível continuar a leitura do repositório.' }, 502); }
  }
  const quotaRequest = new Request(url.origin + '/api/tools/usage', { method: 'POST', headers: request.headers,
    body: JSON.stringify({ tool: 'play', ...(input.organizationId ? { organizationId: input.organizationId } : {}) }) });
  const reservation = {};
  const quota = await toolUsage(quotaRequest, env, new URL(quotaRequest.url), reservation);
  if (!quota.ok) { if (reservation.release) await reservation.release().catch(() => {}); return quota; }
  try {
    const { next, ...report } = await scanPlayRepository(input);
    const nextCursor = next && env.AUTH_SECRET ? await signPlayCursor(env.AUTH_SECRET, input.repository, next) : null;
    return noStoreJson({ ...report, nextCursor, coverageLimited: report.coverageLimited || Boolean(next && !nextCursor), quota: await quota.json() });
  } catch (error) {
    if (reservation.release) await reservation.release().catch(() => console.error('Play audit quota release failed.'));
    const messages = { invalid_input: 'Informe owner/repositório e um token GitHub válido.', github_rate_limited: 'GitHub limitou as consultas. Tente mais tarde.', github_access_denied: 'Repositório indisponível ou sem permissão de leitura.' };
    return noStoreJson({ error: messages[error.message] || 'Não foi possível concluir a leitura do repositório.' }, error.message === 'invalid_input' ? 400 : error.message === 'github_rate_limited' ? 429 : 502);
  }
}

const quotaAuth = new WeakMap();
async function toolUsage(request, env, url, reservation = null) {
  if (request.method !== "POST" || !safeSameOrigin(request, url) || request.headers.get("Content-Type") !== "application/json") return error("Origem ou formato inválido.", 403);
  if (!env.LINKS) return noStoreJson({ code: "quota_unavailable", error: "Não foi possível validar a cota agora." }, 503);
  let body;
  try { body = JSON.parse(await readBoundedText(request, 4096)); } catch { return error("Solicitação inválida.", 400); }
  const tool = String(body?.tool || ""), policy = Object.hasOwn(toolQuotas, tool) ? toolQuotas[tool] : null;
  if (!policy || Object.keys(body).some((key) => key !== "tool" && key !== "organizationId")) return error("Ferramenta inválida.", 400);
  let current = null;
  if (body.organizationId && env.APP && env.AUTH_SECRET) {
    // Reuse the auth client only. Session and membership are read on every request.
    let auth = quotaAuth.get(env);
    if (!auth) { auth = createAuth(env); quotaAuth.set(env,auth); }
    current = await currentSession(auth,request,env);
    if (!current?.user?.id) return noStoreJson({error:"Entre novamente para usar a organização."},401);
  }
  const calendarStart = new Date();
  let organizationId = "", tier = "free", limit = policy[0], periodStart = new Date(Date.UTC(calendarStart.getUTCFullYear(), calendarStart.getUTCMonth(), 1)), devMode = 0;
  if (current?.user?.id && body.organizationId) {
    organizationId = String(body.organizationId);
    if (organizationId.length>128) return noStoreJson({error:"Organização inválida."},403);
    const stamp=calendarStart.toISOString();
    const access=await env.APP.prepare(`SELECT e.current_period_start,e.dev_mode FROM member m
      LEFT JOIN billing_entitlement e ON e.organization_id=m.organizationId
        AND (e.dev_mode=0 OR (e.dev_mode=1 AND (SELECT value FROM platform_setting WHERE id='billing_mode')='sandbox'))
        AND e.current_period_start<=? AND e.access_until>?
      WHERE m.organizationId=? AND m.userId=? ORDER BY e.dev_mode ASC,e.created_at DESC LIMIT 1`)
      .bind(stamp,stamp,organizationId,current.user.id).first();
    if (!access) return noStoreJson({error:"Organização inválida."},403);
    if (access.current_period_start) {
      tier="pro"; limit=policy[1]; devMode=access.dev_mode;
      periodStart=new Date(access.current_period_start);
    }
  }
  const now = new Date();
  if (organizationId) {
    try {
      const usageId = crypto.randomUUID();
      const insert = env.APP.prepare("INSERT INTO usage_ledger (id,organization_id,user_id,feature,units,idempotency_key,created_at,dev_mode) SELECT ?,?,?,?,1,?,?,? WHERE COALESCE((SELECT SUM(units) FROM usage_ledger WHERE organization_id=? AND feature=? AND dev_mode=? AND created_at>=?),0)<? RETURNING id")
        .bind(usageId, organizationId, current.user.id, `tool:${tool}`, crypto.randomUUID(), now.toISOString(), devMode, organizationId, `tool:${tool}`, devMode, periodStart.toISOString(), limit);
      const [write, totals] = await env.APP.batch([insert, env.APP.prepare("SELECT COALESCE(SUM(units),0) AS used FROM usage_ledger WHERE organization_id=? AND feature=? AND dev_mode=? AND created_at>=?").bind(organizationId, `tool:${tool}`, devMode, periodStart.toISOString())]);
      const count=totals.results[0];
      if (!write.results[0]?.id) {
        const used = Number(count?.used || limit);
        return noStoreJson({ code: "usage_limit_reached", error: tier === "free" ? "A cota gratuita desta ferramenta acabou. O plano Pro amplia seu limite." : "A cota Pro desta ferramenta foi atingida neste ciclo.", tier, used, limit, remaining: 0, upgradeRequired: tier === "free", planUrl: "/conta/" }, 429);
      }
      if (reservation) reservation.release = () => env.APP.prepare("DELETE FROM usage_ledger WHERE id=? AND organization_id=? AND feature=?").bind(usageId, organizationId, `tool:${tool}`).run();
      const used = Number(count?.used || 0);
      return noStoreJson({ tier, used, limit, remaining: Math.max(0, limit - used) });
    } catch { return noStoreJson({ code: "quota_unavailable", error: "Não foi possível reservar o uso agora." }, 503); }
  }
  const ip = request.headers.get("CF-Connecting-IP") || "unknown", digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(ip)));
  const ipHash = [...digest.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const key = `tool-quota:${tool}:${ipHash}`, windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).getTime();
  try {
    const row = await env.LINKS.prepare("INSERT INTO durable_rate_limits (key,window_start,hits) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN durable_rate_limits.window_start<? THEN 1 ELSE MIN(durable_rate_limits.hits+1,?) END, window_start=CASE WHEN durable_rate_limits.window_start<? THEN excluded.window_start ELSE durable_rate_limits.window_start END RETURNING hits")
      .bind(key, windowStart, windowStart, limit + 1, windowStart).first();
    const used = Number(row?.hits || 0);
    if (used > limit) return noStoreJson({ code: "usage_limit_reached", error: "A cota gratuita desta ferramenta neste mês foi atingida. Entre na conta e assine o Pro para ampliar o limite.", tier: "free", used: limit, limit, remaining: 0, upgradeRequired: true, planUrl: "/conta/" }, 429);
    if (reservation) reservation.release = () => env.LINKS.prepare("UPDATE durable_rate_limits SET hits=MAX(0,MIN(hits,?)-1) WHERE key=? AND window_start=?").bind(limit, key, windowStart).run();
    return noStoreJson({ tier: "free", used, limit, remaining: limit - used });
  } catch { return noStoreJson({ code: "quota_unavailable", error: "Não foi possível validar a cota agora." }, 503); }
}

// Server-owned operations reserve their own quota before contacting providers.
async function meteredServerAction(request, env, url, tool, action) {
  let organizationId='';
  if (env.APP && env.AUTH_SECRET) {
    const current=await currentSession(createAuth(env,request),request,env);
    organizationId=current?.session?.activeOrganizationId || '';
  }
  const headers=new Headers(request.headers);
  headers.set('Content-Type','application/json'); headers.delete('Content-Length');
  const quotaUrl=new URL('/api/tools/usage',url);
  const quotaRequest=new Request(quotaUrl,{method:'POST',headers,
    body:JSON.stringify({tool,...(organizationId?{organizationId}:{})})});
  const reservation={};
  const quota=await toolUsage(quotaRequest,env,quotaUrl,reservation);
  if (!quota.ok) return quota;
  try {
    const response=await action();
    if (!response.ok && reservation.release) await reservation.release().catch(()=>{});
    return response;
  } catch (error) {
    if (reservation.release) await reservation.release().catch(()=>{});
    throw error;
  }
}

async function staticAssetResponse(request, env) {
  if (!env.ASSETS) return new Response("Assets unavailable", { status: 503 });
  const url = new URL(request.url);
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length === 2 && parts[0] === "ferramentas" && parts[1] === "propostas-paradas") {
    url.pathname = "/ferramentas/follow-ups/";
    return Response.redirect(url.href, 301);
  }
  return env.ASSETS.fetch(request);
}

function publicPageUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  let target;
  try { target = new URL(value); } catch { return null; }
  if (!["https:", "http:"].includes(target.protocol) || target.username || target.password || target.port || target.hostname.includes(":")) return null;
  const hostname = target.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname.includes(".") || /^[\d.]+$/.test(hostname) || /\.(?:localhost|local|internal|test|invalid|example)$/i.test(hostname)) return null;
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(hostname)) return null;
  target.hash = "";
  return target;
}

async function pagespeedApi(request, env, url) {
  if (request.method !== "GET") return noStoreJson({ code: "method_not_allowed", error: "Método não permitido." }, 405);
  const target = publicPageUrl(url.searchParams.get("url"));
  const strategy = url.searchParams.get("strategy") || "mobile";
  if (!target || !["mobile", "desktop"].includes(strategy)) return noStoreJson({ code: "invalid_input", error: "Informe uma URL pública HTTP ou HTTPS e escolha mobile ou desktop." }, 400);
  const reply = (data, status = 200, headers = {}) => noStoreJson(data, status, headers);
  const cache = caches.default;
  const cacheDigest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(`v2\n${target.href}\n${strategy}`)));
  const cacheId = [...cacheDigest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const cacheKey = new Request(`${url.origin}/__internal/pagespeed-cache/${cacheId}`);
  let paid = false, seoOrganization = null, seoUser = null, seoDevMode = 0;
  try {
    if (env.APP && env.AUTH_SECRET) {
      const session = await currentSession(createAuth(env, request), request, env);
      const organizationId = session?.session?.activeOrganizationId;
      if (session?.user?.id && organizationId && await organizationMembership(env, organizationId, session.user.id)) {
        const billingMode = await getBillingMode(env);
        const subscription = await findEntitlement(env, organizationId, billingMode);
        paid = Boolean(subscription);
        seoOrganization = organizationId;
        seoUser = session.user.id;
        seoDevMode = subscription?.dev_mode ?? 0;
      }
    }
  } catch { /* Billing/session lookup failure must retain the free quota. */ }
  const ipDigest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(clientKey(request))));
  const ipKey = [...ipDigest.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const {hour:hourlyLimit, day:dailyLimit} = SEO_LIMITS[paid ? 'pro' : 'free'];
  let reservation;
  try {
    if (!await allowDurable(env, request, "pagespeed-ip-hour", 60, 3600000) || !await allowDurable(env, request, "pagespeed-ip-day", 300, 86400000)) {
      return reply({ code: "network_rate_limited", error: "Esta rede atingiu o limite temporário de análises. Aguarde antes de tentar novamente." }, 429, { "Retry-After": "3600" });
    }
    reservation = seoOrganization
      ? await reserveOrganizationSeo(env.APP, seoOrganization, seoUser, seoDevMode, {hour:hourlyLimit,day:dailyLimit})
      : await reserveSeoQuota(env.LINKS, `ip-v1:free:${ipKey}`, hourlyLimit, dailyLimit);
    if (!reservation) {
      return reply({ code: "rate_limited", error: paid ? "O limite Pro de análises foi atingido. Aguarde a renovação da cota." : "O limite gratuito de análises foi atingido. Aguarde a renovação da cota ou consulte o plano Pro.", upgradeRequired: !paid, planUrl: "/conta/", tier: paid ? "pro" : "free", hourlyLimit, dailyLimit }, 429);
    }
  } catch {
    return reply({ code: "rate_limit_unavailable", error: "Não foi possível validar o limite de análises agora." }, 503);
  }

  const failed = async (data, status, headers = {}) => {
    try { await reservation.release(); } catch { console.error("SEO quota release failed."); }
    return reply(data, status, headers);
  };

  try {
    const cached = await cache.match(cacheKey);
    if (cached) return reply(await cached.json());
  } catch { /* Cache failures must not prevent a fresh PageSpeed analysis. */ }

  try {
    const configured=Number(env.SEO_MONTHLY_REQUEST_BUDGET || 10000);
    const limit=Number.isSafeInteger(configured) && configured>0 ? configured : 10000;
    if (!await reserveServiceRequest(env,'pagespeed',limit)) {
      return await failed({code:'service_budget_reached',error:'O limite operacional de análises SEO foi atingido. Tente no próximo mês.'},503);
    }
  } catch {
    return await failed({code:'quota_unavailable',error:'Não foi possível reservar o uso do serviço SEO.'},503);
  }

  const endpoint = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
  endpoint.searchParams.set("url", target.href);
  endpoint.searchParams.set("strategy", strategy);
  endpoint.searchParams.set("locale", "pt_BR");
  for (const category of ["SEO", "PERFORMANCE", "ACCESSIBILITY", "BEST_PRACTICES"]) endpoint.searchParams.append("category", category);
  const apiKey = env.GOOGLE_PAGESPEED_API_KEY || env.PAGESPEED_API_KEY;
  if (apiKey) endpoint.searchParams.set("key", apiKey);

  try {
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(45000), redirect: "error", headers: { Accept: "application/json" } });
    let raw;
    try { raw = await readBoundedText(response, 8 * 1024 * 1024); }
    catch (error) {
      if (error?.code === "body_too_large") return await failed({ code: "response_too_large", error: "O relatório do Google excedeu o tamanho esperado." }, 502);
      throw error;
    }
    let data;
    try { data = JSON.parse(raw); } catch { return await failed({ code: "provider_unavailable", error: "O Google retornou uma resposta que não pôde ser lida." }, 502); }
    if (!response.ok || !data.lighthouseResult) {
      if (response.status === 429) {
        const retryAfter = response.headers.get("Retry-After");
        const headers = retryAfter && /^\d{1,5}$/.test(retryAfter) ? { "Retry-After": retryAfter } : {};
        return await failed({ code: "provider_rate_limited", error: "O Google PageSpeed limitou temporariamente as análises. Sua cota pessoal foi preservada. Tente novamente mais tarde." }, 503, headers);
      }
      if (response.status === 400) return await failed({ code: "page_unavailable", error: "O Google não conseguiu analisar esta página. Confira se a URL está pública e acessível." }, 422);
      return await failed({ code: "provider_unavailable", error: "A análise do Google está temporariamente indisponível." }, 502);
    }
    const lighthouse = data.lighthouseResult, audits = lighthouse.audits || {};
    const categories = Object.values(lighthouse.categories || {}).map((category) => ({
      id: category.id,
      title: String(category.title || ""),
      score: Number.isFinite(category.score) ? Math.round(category.score * 100) : null,
      reviewCount: (category.auditRefs || []).filter((ref) => needsLighthouseReview(audits[ref.id])).length,
      unavailableCount: (category.auditRefs || []).filter((ref) => audits[ref.id]?.scoreDisplayMode === "error" || !audits[ref.id]).length,
      issues: (category.auditRefs || []).map((ref) => ({ ref, audit: audits[ref.id] })).filter(({ audit }) => needsLighthouseReview(audit))
        .sort((a, b) => (b.ref.weight || 0) - (a.ref.weight || 0)).slice(0, 20)
        .map(({ ref, audit }) => ({ id: ref.id, title: String(audit.title || ref.id).slice(0, 180), score: Number.isFinite(audit.score) ? Math.round(audit.score * 100) : null, displayValue: String(audit.displayValue || "").slice(0, 120), mode: audit.scoreDisplayMode, helpUrl: typeof audit.helpUrl === "string" ? audit.helpUrl.slice(0, 500) : "", weight: Number(ref.weight) || 0, examples: (audit.details?.items || []).slice(0, 6).map((item) => ({ selector: String(item.node?.selector || "").slice(0, 240), snippet: String(item.node?.snippet || "").slice(0, 360) })).filter((item) => item.selector || item.snippet) }))
    }));
    const finalUrl = publicPageUrl(String(lighthouse.finalDisplayedUrl || target.href))?.href || target.href;
    const result = { requestedUrl: target.href, finalUrl: finalUrl.slice(0, 2048), strategy, fetchTime: lighthouse.fetchTime || data.analysisUTCTimestamp || null, categories, fieldData: data.loadingExperience?.metrics || null, originFieldData: data.originLoadingExperience?.metrics || null };
    try {
      await cache.put(cacheKey, new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=3600" } }));
    } catch { /* Cache is an optimization; return the successful report regardless. */ }
    return reply(result);
  } catch {
    return await failed({ code: "provider_unavailable", error: "Não foi possível obter a análise. Confira sua conexão e tente novamente." }, 502);
  }
}

function enc(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&#34;", "'": "&#39;" })[ch]);
}

async function cnpj(request, url, env) {
  if (!await allowDurable(env, request, "cnpj", 30, 3600000)) return error("Limite de consultas atingido. Tente novamente mais tarde.", 429);
  const value = url.pathname.slice("/api/cnpj/".length).trim().toUpperCase();
  if (!validCnpj(value)) return error("CNPJ inválido.", 400);
  try {
    const response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${value}`, { signal: AbortSignal.timeout(8000), redirect: "manual" }).catch(() => null);
    if (response?.ok) {
      const body = await response.text();
      if (body.length > 1048576) return error("Resposta inválida do serviço de consulta.", 502);
      JSON.parse(body);
      return new Response(body, { headers: headersFor(request, "application/json; charset=utf-8") });
    }

    // BrasilAPI can refuse requests originating from serverless egress IPs.
    // Keep the public CNPJ.ws quota below three requests per minute per egress IP.
    if (env.LINKS) {
      const bucket = Math.floor(Date.now() / 60000);
      await env.LINKS.prepare("DELETE FROM cnpj_fallback_limits WHERE minute_bucket < ?").bind(bucket - 1).run();
      const slot = await env.LINKS.prepare("INSERT INTO cnpj_fallback_limits (minute_bucket, hits) VALUES (?, 1) ON CONFLICT(minute_bucket) DO UPDATE SET hits = hits + 1 WHERE hits < 3 RETURNING hits").bind(bucket).first();
      if (!slot) return error("Consulta temporariamente limitada. Aguarde um minuto e tente novamente.", 429);
    }
    const fallback = await fetch(`https://publica.cnpj.ws/cnpj/${value}`, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    if (!fallback.ok) return error("CNPJ não encontrado ou serviço temporariamente indisponível.", fallback.status === 429 ? 429 : 502);
    const raw = await fallback.text();
    if (raw.length > 1048576) return error("Resposta inválida do serviço de consulta.", 502);
    const company = JSON.parse(raw), establishment = company.estabelecimento || {};
    const activity = establishment.atividade_principal || {};
    const data = {
      razao_social: company.razao_social || "",
      nome_fantasia: establishment.nome_fantasia || "",
      descricao_situacao_cadastral: establishment.situacao_cadastral || "",
      cnae_fiscal_descricao: activity.descricao || "",
      logradouro: establishment.logradouro || "",
      numero: establishment.numero || "",
      complemento: establishment.complemento || "",
      bairro: establishment.bairro || "",
      municipio: establishment.cidade?.nome || establishment.municipio?.nome || "",
      uf: establishment.estado?.sigla || "",
      cep: establishment.cep || "",
      email: establishment.email || "",
    };
    return new Response(JSON.stringify(data), { headers: headersFor(request, "application/json; charset=utf-8") });
  } catch (cause) {
    console.warn("CNPJ provider request failed:", cause?.name || "Error", cause?.message || "unknown error");
    return error("Não foi possível consultar os serviços de CNPJ agora.", 502);
  }
}

function validCnpj(value) {
  const digits = String(value || "").toUpperCase();
  if (!/^[A-Z0-9]{12}[0-9]{2}$/.test(digits) || /^([A-Z0-9])\1{13}$/.test(digits)) return false;
  const numeric = [...digits.slice(0, 12)].map(char => /^[0-9]$/.test(char) ? Number(char) : char.charCodeAt(0) - 48);
  const check = (sequence, weights) => {
    const remainder = sequence.reduce((sum, digit, index) => sum + digit * weights[index], 0) % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const first = check(numeric, [5,4,3,2,9,8,7,6,5,4,3,2]);
  const second = check([...numeric, first], [6,5,4,3,2,9,8,7,6,5,4,3,2]);
  return Number(digits[12]) === first && Number(digits[13]) === second;
}

async function createLink(request, env, url) {
  if (!safeSameOrigin(request, url)) return error("Origem da requisição inválida.", 403);
  if (!await allowDurable(env, request, "links", 20, 3600000)) return error("Limite de consultas atingido. Tente novamente mais tarde.", 429);
  if (request.headers.get("Content-Type") !== "application/json") return error("Envie JSON com Content-Type application/json.", 415);
  let payload;
  try {
    const body = await readBoundedText(request, 4096);
    payload = JSON.parse(body);
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || Object.keys(payload).some(k => k !== "url") || typeof payload.url !== "string") throw new Error();
  } catch (cause) {
    if (cause?.code === "body_too_large") return error("Corpo da requisição muito grande.", 413);
    return error("Envie uma URL válida.", 400);
  }
  let target;
  target=publicLinkTarget(payload.url.trim(),url.origin);
  if(!target)return error("Use uma URL HTTPS pública válida.",400);
  if (payload.url.length > 2048 || target.protocol !== "https:" || !target.hostname || target.username || target.password) return error("Use uma URL HTTPS válida, sem credenciais embutidas.", 400);
  const own = await linksOwner(request, env);
  const existing = await readLinks(env, own.value);
  if (existing.length >= 1000 || (!env.LINKS && memory.size >= 10000)) return error("Limite de links atingido.", 429);
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const code = [...bytes].map(x => x.toString(16).padStart(2, "0")).join("");
  const item = { code, url: target.href, clicks: 0, owner: own.value };
  await putLink(env, item);
  return json({ code, url: item.url, clicks: 0 }, 201, { ...cookieHeaders(own), "X-Link-Scope": own.shared ? "workspace" : "browser" });
}

function proposalData(form) {
  const get = key => String(form.get(key) || "").trim();
  const proposal = { number: `PROP-${new Date().getFullYear()}-${crypto.randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`, date: new Date().toISOString().slice(0, 10), validUntil: get("valid_until"), seller: get("seller"), sellerEmail: get("seller_email"), client: get("client"), clientEmail: get("client_email"), title: get("title"), summary: get("summary"), terms: get("terms"), currency: get("currency") || "BRL", items: [] };
  if (!proposal.client || !proposal.seller || !proposal.title) throw new Error("Preencha o nome da empresa, o nome do cliente e o título da proposta.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(proposal.validUntil) || Number.isNaN(Date.parse(proposal.validUntil))) throw new Error("Informe uma data de validade válida para a proposta.");
  if (!["BRL", "USD", "EUR"].includes(proposal.currency)) throw new Error("Selecione uma moeda válida.");
  for (const [value, limit] of [[proposal.seller,120],[proposal.client,120],[proposal.title,160],[proposal.sellerEmail,160],[proposal.clientEmail,160],[proposal.summary,2000],[proposal.terms,2000]]) if (encoder.encode(value).length > limit) throw new Error(`Um dos campos excede o limite de ${limit} caracteres.`);
  for (const email of [proposal.sellerEmail, proposal.clientEmail]) if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Informe um endereço de e-mail válido.");
  const descriptions = form.getAll("item_description"), quantities = form.getAll("item_quantity"), prices = form.getAll("item_price");
  if (!descriptions.length || descriptions.length > 100 || descriptions.length !== quantities.length || descriptions.length !== prices.length) throw new Error("Adicione pelo menos um item à proposta.");
  let subtotal = 0;
  descriptions.forEach((description, index) => {
    const clean = String(description).trim(), quantity = Number(quantities[index]), price = Number(String(prices[index]).trim().replace(",", "."));
    if (!clean || encoder.encode(clean).length > 180 || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000000 || !Number.isFinite(price) || price < 0 || price > 1e12 / quantity) throw new Error(`Confira a descrição, quantidade e preço do item ${index + 1}.`);
    const total = Math.round((quantity * price + Number.EPSILON) * 100) / 100;
    proposal.items.push({ description: clean, quantity, unitPrice: price, total }); subtotal += total;
  });
  proposal.subtotal = Math.round((subtotal + Number.EPSILON) * 100) / 100;
  const percent = (value, name) => { const parsed = Number(String(value || "0").replace(",", ".")); if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) throw new Error(`Informe um percentual de ${name} entre 0 e 100.`); return parsed; };
  proposal.discount = percent(get("discount"), "desconto"); proposal.tax = percent(get("tax"), "imposto");
  const cost=get('cost');
  proposal.cost=cost===''?null:Number(cost.replace(',','.'));
  if(proposal.cost!==null&&(!Number.isFinite(proposal.cost)||proposal.cost<0||proposal.cost>1e14))throw new Error('Informe um custo total válido.');
  if (Math.abs(proposal.discount * 100 - Math.round(proposal.discount * 100)) > 1e-8) throw new Error("Informe o desconto com até duas casas decimais.");
  proposal.grandTotal = Math.round((proposal.subtotal * (1 - proposal.discount / 100) * (1 + proposal.tax / 100) + Number.EPSILON) * 100) / 100;
  return proposal;
}

function proposalHtml(p) {
  const money = value => new Intl.NumberFormat("pt-BR", { style: "currency", currency: p.currency }).format(value);
  const rows = p.items.map(item => `<tr><td>${enc(item.description)}</td><td>${item.quantity}</td><td>${money(item.unitPrice)}</td><td>${money(item.total)}</td></tr>`).join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#f7f6f2"><title>Proposta ${enc(p.number)}</title><script src="/static/proposal-print.js" defer></script><link rel="stylesheet" href="/static/style.css?v=3"><link rel="stylesheet" href="/static/volup-brand.css?v=7"></head><body class="document-body"><nav class="document-actions no-print" aria-label="Ações da proposta"><a class="volup-brand" href="/ferramentas/" aria-label="Volup AI — ferramentas"><img src="/static/volup-logo-cropped.png" width="401" height="144" alt=""></a><button class="print-button" type="button" id="print-proposal">Imprimir ou salvar PDF</button></nav><main class="proposal-document"><header class="doc-header"><div><h1>${enc(p.title)}</h1></div><p class="doc-number">${enc(p.number)}<br><span>Emitida em ${enc(p.date)}<br>Válida até ${enc(p.validUntil)}</span></p></header><div class="accent-rule" aria-hidden="true"></div><section class="parties" aria-label="Partes da proposta"><div><p class="label-small">Cliente</p><h2>${enc(p.client)}</h2><p>${enc(p.clientEmail)}</p></div><div><p class="label-small">Proponente</p><h2>${enc(p.seller)}</h2><p>${enc(p.sellerEmail)}</p></div></section>${p.summary ? `<section class="doc-section"><h2>Resumo</h2><p class="doc-copy">${enc(p.summary).replace(/\n/g,"<br>")}</p></section>` : ""}<section class="doc-section"><h2>Itens da proposta</h2><div class="proposal-table-wrap"><table><thead><tr><th scope="col">Descrição</th><th scope="col">Qtd.</th><th scope="col">Valor unitário</th><th scope="col">Total</th></tr></thead><tbody>${rows}</tbody></table></div><div class="totals"><div><span>Subtotal</span><strong>${money(p.subtotal)}</strong></div><div><span>Desconto</span><strong>${p.discount}%</strong></div><div><span>Impostos</span><strong>${p.tax}%</strong></div><div class="grand-total"><span>Total</span><strong>${money(p.grandTotal)}</strong></div></div></section>${p.terms ? `<section class="doc-section"><h2>Condições comerciais</h2><p class="doc-copy">${enc(p.terms).replace(/\n/g,"<br>")}</p></section>` : ""}<footer class="doc-footer"><span>Volup AI · Kit Comercial</span><span>${enc(p.number)}</span></footer></main></body></html>`;
}

function restoreProposalForm(html, form) {
  if (!form?.getAll) return html;
  const first = key => String(form.get(key) ?? "");
  const attr = value => enc(value);
  const inputs = ["seller", "client", "seller_email", "client_email", "title", "discount", "tax", "valid_until", "pricing_organization_id", "pricing_approval_id"];
  for (const name of inputs) {
    const pattern = new RegExp(`(<input\\b(?=[^>]*\\bname="${name}")[^>]*)(>)`);
    html = html.replace(pattern, (_, start, end) => `${start.replace(/\svalue="[^"]*"/, "")} value="${attr(first(name))}"${end}`);
  }
  for (const name of ["summary", "terms"]) {
    const pattern = new RegExp(`(<textarea\\b(?=[^>]*\\bname="${name}")[^>]*>)[\\s\\S]*?(<\\/textarea>)`);
    html = html.replace(pattern, (_, start, end) => `${start}${enc(first(name))}${end}`);
  }
  const currency = first("currency");
  html = html.replace(/(<select\b(?=[^>]*\bname="currency")[^>]*>[\s\S]*?<option\b[^>]*\bvalue="BRL"[^>]*)(>)/, (_, start, end) => `${start}${currency === "BRL" ? " selected" : ""}${end}`);
  html = html.replace(/(<select\b(?=[^>]*\bname="currency")[^>]*>[\s\S]*?<option\b[^>]*\bvalue="USD"[^>]*)(>)/, (_, start, end) => `${start}${currency === "USD" ? " selected" : ""}${end}`);
  html = html.replace(/(<select\b(?=[^>]*\bname="currency")[^>]*>[\s\S]*?<option\b[^>]*\bvalue="EUR"[^>]*)(>)/, (_, start, end) => `${start}${currency === "EUR" ? " selected" : ""}${end}`);
  const descriptions = form.getAll("item_description").map(String);
  const quantities = form.getAll("item_quantity").map(String);
  const prices = form.getAll("item_price").map(String);
  if (descriptions.length || quantities.length || prices.length) {
    const count = Math.max(descriptions.length, quantities.length, prices.length, 1);
    const rows = Array.from({ length: count }, (_, index) => `<div class="item-row"><label>Descrição<input name="item_description" required maxlength="180" placeholder="Serviço ou produto" value="${attr(descriptions[index] ?? "")}"></label><label class="quantity">Qtd.<input name="item_quantity" required type="number" min="1" step="1" value="${attr(quantities[index] ?? "1")}"></label><label class="price">Preço unitário<input name="item_price" required type="number" min="0" step="0.01" placeholder="0,00" value="${attr(prices[index] ?? "")}"></label><button class="remove-item" type="button" aria-label="Remover item" title="Remover item">×</button></div>`).join("");
    html = html.replace(/<div\s+id="items"\s+class="items">[\s\S]*?<\/div>\s*<\/div>/, `<div id="items" class="items">${rows}</div>`);
  }
  return html;
}

const app = {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(notifySupport(env).catch(()=>console.error('Support notification outbox unavailable.')));
    ctx.waitUntil(notifyPartners(env).catch(()=>console.error('Partner notification outbox unavailable.')));
    ctx.waitUntil(notifyFinanceAlerts(env).catch(()=>console.error('Finance alert service unavailable.')));
    ctx.waitUntil(scheduleTransparentSubscriptions(env).catch(() => console.error('Transparent billing scheduler requires review.')));
    const scheduledTime = _event.scheduledTime || Date.now();
    if(new Date(scheduledTime).toISOString().slice(11,16)==='02:00')
      ctx.waitUntil(redactOldPartnerEmails(env,new Date(scheduledTime)).catch(()=>console.error('Partner email retention failed.')));
    if(new Date(scheduledTime).toISOString().slice(11,16)==='02:00' && env.APP)
      ctx.waitUntil(env.APP.prepare("DELETE FROM auth_latency WHERE day<date('now','-29 days')").run());
    const maintenance = new Date(scheduledTime).getUTCMinutes() % 15 === 0;
    if(maintenance) ctx.waitUntil(reconcilePartnerPayouts(env).catch(()=>console.error('Partner reconciliation unavailable.')));
    if(maintenance) ctx.waitUntil(runAutomaticPartnerPayout(env).catch(()=>console.error('Automatic partner payout requires review.')));
    ctx.waitUntil(reconcileScheduled(env, { includeRefunds: maintenance }).then(stats => recordBillingSchedulerHealth(env, scheduledTime, stats)));
    if (maintenance) ctx.waitUntil(refreshBillingHealth(env).catch(() => console.error('Billing provider health check failed.')));
    if (maintenance && env.APP) ctx.waitUntil(env.APP.prepare(
      "DELETE FROM funnel_event_dedupe WHERE event_id IN (SELECT event_id FROM funnel_event_dedupe WHERE created_at<? LIMIT 1000)"
    ).bind(new Date(Date.now()-2*86400000).toISOString()).run().catch(()=>{}));
    if (maintenance && env.APP) ctx.waitUntil(env.APP.prepare(
      "DELETE FROM guest_document_usage WHERE rowid IN (SELECT rowid FROM guest_document_usage WHERE month_utc<? LIMIT 1000)"
    ).bind(new Date(Date.UTC(new Date(scheduledTime).getUTCFullYear(),new Date(scheduledTime).getUTCMonth()-2,1)).toISOString().slice(0,7)).run().catch(()=>console.error('Guest quota cleanup failed.')));
    if (maintenance && env.APP) {
      ctx.waitUntil(checkBudgetAlerts(env,new Date(scheduledTime)).catch(()=>console.error('Budget monitoring failed.')));
      ctx.waitUntil(env.APP.prepare("DELETE FROM web_vital_histogram WHERE rowid IN (SELECT rowid FROM web_vital_histogram WHERE day<? LIMIT 1000)")
        .bind(new Date(scheduledTime-35*86400000).toISOString().slice(0,10)).run().catch(()=>console.error('Vitals cleanup failed.')));
    }
    if (env.REGISTER_KIT_PRODUCTION_WEBHOOK_ONCE === 'true') {
      ctx.waitUntil(registerMissingProductionWebhook(env).catch(() => console.error('Webhook registration requires review.')));
    }
    if (env.REGISTER_KIT_TRANSPARENT_WEBHOOK_ONCE) {
      for (const mode of ['sandbox','production']) ctx.waitUntil(
        registerTransparentWebhookSupplement(env, mode).catch(() => console.error('Transparent webhook registration requires review.')));
    }
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if(url.pathname==='/api/admin/stepup')return await adminStepup(request,env,url);
      if(url.pathname.startsWith('/api/admin/')&&!await hasAdminStepup(request,env))
        return noStoreJson({error:'Entre na conta administrativa e valide o segundo fator.'},request.headers.has('Cookie')?403:401);
      if(url.pathname==='/api/admin/links')return await moderateLinks(request,env,url);
      if(url.pathname==='/api/links/report')return await reportLink(request,env,url,()=>allowDurable(env,request,'link-report',10,3600000));
      if (url.pathname === '/api/ready' && request.method === 'GET') return await readiness(env);
      // No credentials means no session. Keep authenticated and cross-site
      // requests on the normal validation path.
      if (request.method==='GET' && env.APP && env.AUTH_SECRET &&
          !request.headers.has('Cookie') && !request.headers.has('Authorization') &&
          !url.search && request.headers.get('Sec-Fetch-Site')!=='cross-site' &&
          (!request.headers.has('Origin') || request.headers.get('Origin')===url.origin)) {
        if (url.pathname==='/api/auth/get-session') return noStoreJson(null);
        if (url.pathname==='/api/workspace') return noStoreJson({error:'Entre na sua conta para continuar.'},401);
        if (url.pathname==='/api/support') return noStoreJson({error:'Entre com uma conta verificada.'},401);
        if (url.pathname==='/api/admin/billing-mode' && env.PLATFORM_ADMIN_EMAIL)
          return noStoreJson({error:'Entre na conta administrativa com e-mail verificado.'},401);
      }
      if ((request.method === "GET" || request.method === "HEAD") && url.pathname === "/") {
        const destination = new URL("/ferramentas/", url);
        destination.search = url.search;
        return new Response(null, {
          status: 308,
          headers: { "Location": destination.toString(), "Cache-Control": "no-store" },
        });
      }
      if ((request.method === "GET" || request.method === "HEAD") && url.pathname === "/index.html") {
        const destination = new URL("/ferramentas/", url);
        destination.search = url.search;
        return new Response(null, {
          status: 308,
          headers: { "Location": destination.toString(), "Cache-Control": "no-store" },
        });
      }
      if (url.pathname === "/api/auth-config" && request.method === "GET") {
        return json({ signupEnabled: signupConfigured(env), siteKey: signupConfigured(env) ? env.TURNSTILE_SITE_KEY : null }, 200, { "Cache-Control": "no-store" });
      }
      if (url.pathname === '/api/web-vitals') return await webVitalsApi(request,env,url,async()=>{
        const subject=await crypto.subtle.digest('SHA-256',encoder.encode((env.AUTH_SECRET || 'vitals')+new Date().toISOString().slice(0,10)+clientKey(request)));
        return allowDurable(env,request,'web-vitals',60,60000,Array.from(new Uint8Array(subject),n=>n.toString(16).padStart(2,'0')).join(''));
      });
      if (url.pathname === '/api/funnel') return await funnelMetricsApi(request,env,url,async()=>{
        const subject=await crypto.subtle.digest('SHA-256',encoder.encode((env.AUTH_SECRET || 'funnel')+new Date().toISOString().slice(0,10)+clientKey(request)));
        return allowDurable(env,request,'funnel',120,60000,Array.from(new Uint8Array(subject),n=>n.toString(16).padStart(2,'0')).join(''));
      });
      if (/^\/api\/auth\/sign-up\/email\/?$/.test(url.pathname) && request.method === "POST") {
        if (!signupConfigured(env)) return error("Cadastro público temporariamente indisponível.", 503);
        if (!safeSameOrigin(request, url) || !await verifySignup(request, env, url.hostname)) return error("Confirme a verificação de segurança e tente novamente.", 403);
      }
      if (url.pathname.startsWith("/api/auth/")) {
        if (!env.APP || !env.AUTH_SECRET) return error("Autenticação ainda não configurada.", 503);
        if (/^\/api\/auth\/organization\//.test(url.pathname) || /^\/api\/auth\/passkey\/(generate-register-options|verify-registration|list-user-passkeys|delete-passkey|update-passkey|register)\/?$/.test(url.pathname)) {
          const session = await currentSession(createAuth(env, request), request, env);
          if (!session?.user?.id) return error("Confirme seu e-mail e entre na conta.", 401);
        }
        return createAuth(env, request).handler(request);
      }
      if (url.pathname === "/api/integrations" || url.pathname.startsWith("/api/integrations/")) return await integrationApi(request, env, url);
      if (url.pathname === "/api/proposals" || url.pathname.startsWith("/api/proposals/")) {
        return await savedProposalApi(request, env, url, async (req, org) => {
          const access = await proposalAccess(req, env, org);
          return access;
        }, proposalHtml, headersFor(request, "text/html; charset=utf-8"));
      }
      if (url.pathname === "/api/materials" || url.pathname.startsWith("/api/materials/")) return await materialsApi(request, env, url);
      if (url.pathname === "/api/legal/accept") return await acceptCurrentLegal(request, env, url);
      if (url.pathname === "/api/support" || url.pathname === "/api/admin/support") return await supportApi(request, env, url);
      if (url.pathname === "/api/admin/partner-finance") return await partnerFinance(request, env, url);
      if (url.pathname === "/api/admin/partner-applications") return await partnerApplications(request,env,url);
      if (url.pathname === "/api/partners") return await partnerPortal(request,env,url);
      if (url.pathname === "/api/partner-referral") return await partnerReferral(request,env,url);
      if (url.pathname.startsWith('/parceiros/indicar/')) return await referralLanding(request,env,url,url.pathname.split('/')[3]);
      if (url.pathname === "/api/admin/billing-mode") return await platformBillingMode(request, env, url);
      if (url.pathname === "/api/admin/refunds") return await refundPayment(request, env, url);
      if (["/api/webhooks/abacatepay", "/api/webhooks/abacatepay/transparent"].includes(url.pathname)) return await abacateWebhook(request, env, url);
      if (url.pathname === "/api/webhooks/stripe" || url.pathname.startsWith("/api/billing/stripe/")) return error("Provedor indisponível.", 404);
      if (url.pathname === "/api/billing/checkout" && request.method === "POST") return noStoreJson({error:"Checkout hospedado desativado. Use o checkout transparente."}, 410);
      if (url.pathname === '/api/billing/transparent/config' && request.method === 'POST') return await transparentBillingApi(request,env,url);
      if (url.pathname === '/api/billing/transparent/submit' && request.method === 'POST') return await transparentBillingApi(request,env,url,true);
      if (url.pathname === "/api/billing/cancel" && request.method === "POST") return await cancelSubscription(request, env, url);
      if (url.pathname === "/api/billing/reconcile" && request.method === "POST") return await reconcileBilling(request, env, url);
      if (url.pathname === "/api/ai/meeting-summary") return await aiFeature(request, env, url, "meeting-summary");
      if (url.pathname === "/api/ai/message-draft") return await aiFeature(request, env, url, "message-draft");
      if (url.pathname === "/api/documents/usage") return await documentUsage(request, env, url);
      if (url.pathname === "/api/tools/usage") return await toolUsage(request, env, url);
      if (url.pathname === '/api/pricing/catalog' && request.method === 'GET') return noStoreJson(publicPricing());
      if (url.pathname === '/api/pricing/usage' && request.method === 'GET') {
        if (!env.APP || !env.AUTH_SECRET) return noStoreJson({error:'Contas indisponíveis.'},503);
        const current=await currentSession(createAuth(env,request),request,env);
        if (!current?.user?.id) return noStoreJson({error:'Entre na sua conta.'},401);
        const org=url.searchParams.get('organizationId');
        if (!org || org.length>128 || !await organizationMembership(env,org,current.user.id)) return noStoreJson({error:'Organização inválida.'},403);
        return noStoreJson(await organizationPlanUsage(env,org));
      }
      if (url.pathname === "/api/play/audit") return await playAudit(request, env, url);
      if (url.pathname === "/api/seo/pagespeed") return await pagespeedApi(request, env, url);
      if (url.pathname === "/api/pricing/approvals" || /^\/api\/pricing\/approvals\/[0-9a-f-]+\/decision$/i.test(url.pathname)) {
        if (!env.APP || !env.AUTH_SECRET) return error("Contas indisponíveis.",503);
        if (request.method !== "GET" && !safeSameOrigin(request,url)) return error("Origem inválida.",403);
        const current=await currentSession(createAuth(env),request,env);
        if (!current?.user?.id) return noStoreJson({error:"Entre na sua conta."},401);
        const member=await organizationMembership(env,url.searchParams.get("organizationId"),current.user.id);
        if (!member) return noStoreJson({error:"Organização inválida."},403);
        return await pricingApprovals(request,env,url,member,current.user.id);
      }
      if (url.pathname === "/api/workspace" || url.pathname === "/api/workspace/data") {
        return await workspaceApi(request, env, url);
      }
      if (url.pathname.startsWith("/api/cnpj/") && request.method === "GET") {
        const response = await meteredServerAction(request,env,url,url.searchParams.get('purpose')==='duns'?'duns':'cnpj',()=>cnpj(request,url,env));
        const headers = new Headers(response.headers);
        for (const [key, value] of Object.entries(headersFor(request, headers.get("Content-Type") || "text/plain; charset=utf-8"))) headers.set(key, value);
        return new Response(response.body, { status: response.status, headers });
      }
      if (url.pathname === "/api/links" && request.method === "GET") {
        const own = await linksOwner(request, env), items = (await readLinks(env, own.value)).map(({ code, url, clicks }) => ({ code, url, clicks }));
        return json(items, 200, { ...cookieHeaders(own), "Cache-Control": "no-store", "Vary": "Cookie", "X-Link-Scope": own.shared ? "workspace" : "browser" });
      }
      if (url.pathname === "/api/links" && request.method === "POST") {
        const response = await meteredServerAction(request,env,url,'links',()=>createLink(request,env,url));
        const headers = new Headers(response.headers);
        for (const [key, value] of Object.entries(headersFor(request, headers.get("Content-Type") || "text/plain; charset=utf-8"))) headers.set(key, value);
        return new Response(response.body, { status: response.status, headers });
      }
      const short = url.pathname.match(/^\/r\/([a-f0-9]{20})(\/open)?$/);
      if (short) {
        const item = await getLink(env, short[1], Boolean(short[2]));
        if (!item) return new Response("Not Found", { status: 404 });
        if (short[2]) return Response.redirect(item.url, 302);
        return new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#f7f6f2"><title>Abrir link · Kit Comercial</title><link rel="stylesheet" href="/static/style.css?v=3"><link rel="stylesheet" href="/static/volup-brand.css?v=7"></head><body class="document-body"><main class="redirect-layout"><p class="doc-kicker">LINK EXTERNO</p><h1>Você está saindo do Kit Comercial</h1><p>O destino deste link é</p><p class="redirect-url"><strong>${enc(new URL(item.url).hostname)}</strong></p><p class="redirect-disclosure">O link foi criado por um usuário e o destino não é verificado pela Volup AI.</p><a class="redirect-confirm print-button" href="/r/${item.code}/open" rel="nofollow noopener noreferrer">Continuar para o destino</a><a class="redirect-back" href="/ferramentas/">Voltar às ferramentas</a><p><button type="button" data-report-code="${short[1]}">Denunciar link</button></p><script src="/static/link-report.js" defer></script></main></body></html>`, { headers: headersFor(request, "text/html; charset=utf-8") });
      }
      if (url.pathname === "/proposta" && request.method === "POST") {
        if (!safeSameOrigin(request, url)) return error("Origem da requisição inválida.", 403);
        const type = request.headers.get("Content-Type") || "";
        if (!type.startsWith("application/x-www-form-urlencoded") && !type.startsWith("multipart/form-data;")) return error("Formato de formulário inválido.", 415);
        let form;
        try {
          const bytes = await readBoundedBytes(request, 1048576);
          const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
          if (type.startsWith("multipart/form-data;")) {
            const headers = new Headers(request.headers);
            headers.delete("content-length");
            const formRequest = new Request(request.url, { method: "POST", headers, body: bytes });
            form = await formRequest.formData();
          }
          else form = new URLSearchParams(raw);
          const p = proposalData(form);
          const saving = form.get("save_proposal") === "yes";
          const savedOrg = saving ? String(form.get("save_organization_id") || "") : "";
          let pricingOrg = String(form.get("pricing_organization_id") || savedOrg);
          if(!pricingOrg && env.APP && env.AUTH_SECRET){
            const session=await currentSession(createAuth(env,request),request,env);
            if(session?.user?.id){
              const active=session.session?.activeOrganizationId;
              if(active&&await organizationMembership(env,active,session.user.id))pricingOrg=active;
              else{
                const first=await env.APP.prepare('SELECT o.id FROM organization o JOIN member m ON m.organizationId=o.id WHERE m.userId=? ORDER BY o.createdAt ASC LIMIT 1').bind(session.user.id).first();
                if(first)pricingOrg=first.id;
              }
            }
          }
          if (saving && (!savedOrg || savedOrg !== pricingOrg)) throw Object.assign(new Error("Selecione a mesma organização para preços e histórico."), {status: 422});
          if (pricingOrg) {
            const access = await proposalAccess(request, env, pricingOrg);
            if (access instanceof Response) throw Object.assign(new Error("Entre na conta e selecione uma organização válida para aplicar a política de preços."), {status: access.status});
            const key=String(form.get('request_key')||'');
            const reference=saving&&/^[0-9a-f-]{36}$/i.test(key)?'saved:'+key:null;
            await verifyProposalPricing(env, pricingOrg, access.userId, p, String(form.get("pricing_approval_id") || ""),reference);
          }
          if (form.get("save_proposal") === "yes") {
            const organizationId = String(form.get("save_organization_id") || "");
            const access = await proposalAccess(request, env, organizationId);
            if (access instanceof Response) throw Object.assign(new Error("Entre na conta e selecione uma organização válida para salvar."), { status: access.status });
            await consumePricingApproval(env,organizationId,access.userId,p,'saved:'+String(form.get('request_key')||''));
            const saved = await saveProposal(env, access.userId, organizationId, String(form.get("request_key") || ""), p);
            const document = proposalHtml(saved.proposal).replace("</main>", `<p class="no-print"><a class="print-button" href="/proposta/">Voltar às propostas</a> Proposta salva na organização.</p></main>`);
            return new Response(document, { headers: { ...headersFor(request, "text/html; charset=utf-8"), "Cache-Control": "no-store" } });
          }
          const quotaHeaders = new Headers(request.headers);
          quotaHeaders.set("Content-Type", "application/json");
          quotaHeaders.delete("Content-Length");
          const quotaRequest = new Request(new URL("/api/tools/usage", url), {
            method: "POST", headers: quotaHeaders,
            body: JSON.stringify({ tool: "proposal", ...(pricingOrg ? { organizationId: pricingOrg } : {}) }),
          });
          const quota = await toolUsage(quotaRequest, env, new URL(quotaRequest.url));
          if (!quota.ok) {
            const detail = await quota.json().catch(() => ({}));
            throw Object.assign(new Error(detail.error || "Não foi possível validar a cota."), { status: quota.status });
          }
          if(pricingOrg && p.pricingApprovalId){
            const access=await proposalAccess(request,env,pricingOrg);
            if(access instanceof Response)throw Object.assign(new Error('Sessão expirada.'),{status:401});
            await consumePricingApproval(env,pricingOrg,access.userId,p,p.number);
          }
          return new Response(proposalHtml(p), { headers: { ...headersFor(request, "text/html; charset=utf-8"), "Cache-Control": "no-store", "Content-Disposition": `inline; filename=proposta-${p.number}.html` } });
        } catch (e) {
          if (e?.code === "body_too_large") return error("Formulário muito grande.", 413);
          const escaped = enc(e.message || "Confira os dados da proposta.");
          const formUrl = new URL("/proposta/", url);
          const asset = await staticAssetResponse(new Request(formUrl), env);
          const html = await asset.text();
          const restored = restoreProposalForm(html, form);
          const alert = `<div class="form-error" role="alert" tabindex="-1">${escaped}</div>`;
          const formPage = restored.replace('<form action="/proposta"', `${alert}<form action="/proposta"`);
          return new Response(formPage, { status: e.status || 422, headers: headersFor(request, "text/html; charset=utf-8") });
        }
      }
      if (request.method !== "GET" && request.method !== "HEAD") return error("Método não permitido.", 405);
      const asset = await staticAssetResponse(request, env);
      const headers = new Headers(asset.headers);
      for (const [key, value] of Object.entries(headersFor(request, headers.get("Content-Type") || "application/octet-stream"))) headers.set(key, value);
      if ((headers.get("Content-Type") || "").toLowerCase().includes("text/html")) {
        headers.set("Cache-Control", "no-store");
        headers.set("CDN-Cache-Control", "no-store");
        headers.set("Cloudflare-CDN-Cache-Control", "no-store");
      }
      return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
    } catch (e) {
      if (String(e?.message || e).includes("MAX_ACTIVE_RECORDS_PER_COLLECTION")) return error("Cada ferramenta pode manter até 1.000 registros ativos por organização. Exclua ou arquive registros antes de adicionar outros.", 409);
      console.error("Worker request failed:", e);
      return error("Erro interno do serviço.", 500);
    }
  },
};

export default {...app,fetch(request,env,ctx){return timed(request,env,ctx,app.fetch);}};
