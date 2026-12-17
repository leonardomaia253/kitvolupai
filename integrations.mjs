import { createAuth, verifiedSession } from "./auth.mjs";
import { readBoundedBytes, readBoundedText } from "./request-body.mjs";
import { calendarOperation } from "./calendar-operations.mjs";
import { getBillingMode } from "./billing.mjs";
import { exportQualification } from "./crm-qualification.mjs";

const PROVIDERS = {
  hubspot: { label: "HubSpot", id: "HUBSPOT_CLIENT_ID", secret: "HUBSPOT_CLIENT_SECRET", authorize: "https://app.hubspot.com/oauth/authorize", token: "https://api.hubapi.com/oauth/v1/token", scopes: ["crm.objects.deals.read", "crm.objects.deals.write", "crm.objects.contacts.read", "crm.objects.contacts.write", "crm.objects.companies.read"] },
  pipedrive: { label: "Pipedrive", id: "PIPEDRIVE_CLIENT_ID", secret: "PIPEDRIVE_CLIENT_SECRET", authorize: "https://oauth.pipedrive.com/oauth/authorize", token: "https://oauth.pipedrive.com/oauth/token", scopes: ["deals:full", "contacts:read"] },
  google: { label: "Google Calendar", id: "GOOGLE_CLIENT_ID", secret: "GOOGLE_CLIENT_SECRET", authorize: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token", scopes: ["openid", "email", "https://www.googleapis.com/auth/calendar.events.owned", "https://www.googleapis.com/auth/calendar.events.freebusy"] },
  microsoft: { label: "Outlook Calendar", id: "MICROSOFT_CLIENT_ID", secret: "MICROSOFT_CLIENT_SECRET", authorize: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize", token: "https://login.microsoftonline.com/common/oauth2/v2.0/token", scopes: ["openid", "profile", "email", "offline_access", "User.Read", "Calendars.ReadWrite"] },
};
const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const fromB64url = (value) => Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - value.length % 4) % 4)), (c) => c.charCodeAt(0));
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const fail = (message, status = 400) => json({ error: message }, status);
const originOK = (request, url) => {
  if (request.headers.get("Sec-Fetch-Site")?.toLowerCase() === "cross-site") return false;
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try { const parsed = new URL(origin); return parsed.host === url.host && ["http:", "https:"].includes(parsed.protocol); } catch { return false; }
};

async function session(request, env) {
  if (!env.APP || !env.AUTH_SECRET) return null;
  try { return await verifiedSession(createAuth(env, request), env, request.headers); } catch { return null; }
}
async function membership(env, organizationId, userId, admin = false) {
  const row = await env.APP.prepare("SELECT role FROM member WHERE organizationId = ? AND userId = ? LIMIT 1").bind(organizationId, userId).first();
  return row && (!admin || ["owner", "admin"].includes(row.role)) ? row : null;
}
function callbackUrl(url, provider) { return `${url.origin}/api/integrations/${provider}/callback`; }
function hasConfig(env, provider) {
  const p = PROVIDERS[provider];
  if (!p || !String(env[p.id] || "").trim() || !String(env[p.secret] || "").trim()) return false;
  try { return atob(env.INTEGRATION_ENCRYPTION_KEY || "").length === 32; } catch { return false; }
}
export function integrationReadiness(env) {
  return Object.entries(PROVIDERS).map(([id, provider]) => ({
    id,
    name: provider.label,
    configured: hasConfig(env, id),
  }));
}
async function signState(payload, secret) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const body = b64url(enc.encode(JSON.stringify(payload)));
  return `${body}.${b64url(await crypto.subtle.sign("HMAC", key, enc.encode(body)))}`;
}
async function verifyState(value, secret) {
  const [body, signature, extra] = String(value || "").split(".");
  if (!body || !signature || extra) return null;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  if (!await crypto.subtle.verify("HMAC", key, fromB64url(signature), enc.encode(body))) return null;
  try { const data = JSON.parse(new TextDecoder().decode(fromB64url(body))); return Date.now() - data.at < 600000 ? data : null; } catch { return null; }
}
async function cryptoKey(env) {
  let raw;
  try { raw = Uint8Array.from(atob(env.INTEGRATION_ENCRYPTION_KEY), (c) => c.charCodeAt(0)); } catch { throw new Error("integration_encryption_not_configured"); }
  if (raw.length !== 32) throw new Error("integration_encryption_not_configured");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function encrypt(env, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), key = await cryptoKey(env);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(value)));
  return `${b64url(iv)}.${b64url(cipher)}`;
}
async function decrypt(env, value) {
  const [iv, cipher] = String(value || "").split(".");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(iv), tagLength: 128 }, await cryptoKey(env), fromB64url(cipher));
  return JSON.parse(new TextDecoder().decode(plain));
}
async function tokenRequest(provider, env, body) {
  const config = PROVIDERS[provider], form = new URLSearchParams(body);
  const headers = { "Content-Type": "application/x-www-form-urlencoded" };
  if (provider === "pipedrive") headers.Authorization = `Basic ${btoa(`${env[config.id]}:${env[config.secret]}`)}`;
  else { form.set("client_id", env[config.id]); form.set("client_secret", env[config.secret]); }
  const response = await fetch(config.token, { method: "POST", headers, body: form, signal: AbortSignal.timeout(12000), redirect: "error" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error("oauth_token_exchange_failed");
  return data;
}
async function saveConnection(env, organizationId, provider, token, metadata, userId) {
  const value = { accessToken: token.access_token, refreshToken: token.refresh_token || "", expiresAt: Date.now() + Math.max(60, Number(token.expires_in || 3600) - 60) * 1000, apiDomain: token.api_domain || "" };
  await env.APP.prepare("INSERT INTO external_integration (organization_id, provider, credentials, metadata, connected_by, connected_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(organization_id, provider) DO UPDATE SET credentials=excluded.credentials, metadata=excluded.metadata, connected_by=excluded.connected_by, connected_at=excluded.connected_at, updated_at=excluded.updated_at, refresh_lease_id=NULL, refresh_lease_until=NULL")
    .bind(organizationId, provider, await encrypt(env, value), JSON.stringify(metadata || {}), userId, new Date().toISOString(), new Date().toISOString()).run();
}
async function currentConnection(env, organizationId, provider) {
  const row = await env.APP.prepare("SELECT credentials, metadata, connected_by, connected_at AS connectedAt FROM external_integration WHERE organization_id=? AND provider=?").bind(organizationId, provider).first();
  if (!row) return null;
  return { row, tokens: await decrypt(env, row.credentials), metadata: JSON.parse(row.metadata || "{}") };
}
async function refreshConnection(env, organizationId, provider, connection) {
  const { tokens, row, metadata } = connection;
  if (tokens.expiresAt > Date.now() || !tokens.refreshToken) return connection;
  const lease = crypto.randomUUID();
  const now = Date.now();
  const claim = await env.APP.prepare("UPDATE external_integration SET refresh_lease_id=?,refresh_lease_until=? WHERE organization_id=? AND provider=? AND credentials=? AND (refresh_lease_until IS NULL OR refresh_lease_until<?)")
    .bind(lease, now + 20000, organizationId, provider, row.credentials, now).run();
  if (!claim.meta?.changes) {
    // Another request may be rotating a single-use refresh token.
    for (let attempt = 0; attempt < 24; attempt++) {
      const latest = await currentConnection(env, organizationId, provider);
      if (!latest) throw new Error("integration_disconnected");
      if (latest.row.credentials !== row.credentials) return latest;
      await new Promise(resolve => setTimeout(resolve, Math.min(1000, 250 + attempt * 100)));
    }
    throw new Error("integration_refresh_busy");
  }
  try {
    const updated = await tokenRequest(provider, env, { grant_type: "refresh_token", refresh_token: tokens.refreshToken });
    const next = {
      accessToken: updated.access_token,
      refreshToken: updated.refresh_token || tokens.refreshToken,
      expiresAt: Date.now() + Math.max(60, Number(updated.expires_in || 3600) - 60) * 1000,
      apiDomain: updated.api_domain || tokens.apiDomain || "",
    };
    await env.APP.prepare("UPDATE external_integration SET credentials=?,updated_at=?,refresh_lease_id=NULL,refresh_lease_until=NULL WHERE organization_id=? AND provider=? AND refresh_lease_id=? AND credentials=?")
      .bind(await encrypt(env, next), new Date().toISOString(), organizationId, provider, lease, row.credentials).run();
    const latest = await currentConnection(env, organizationId, provider);
    if (!latest) throw new Error("integration_disconnected");
    return latest;
  } finally {
    await env.APP.prepare("UPDATE external_integration SET refresh_lease_id=NULL,refresh_lease_until=NULL WHERE organization_id=? AND provider=? AND refresh_lease_id=?")
      .bind(organizationId, provider, lease).run();
  }
}
export { saveConnection, currentConnection, refreshConnection, providerTarget };
async function apiFetch(env, organizationId, provider, url, init = {}) {
  let connection = await currentConnection(env, organizationId, provider);
  if (!connection) return null;
  connection = await refreshConnection(env, organizationId, provider, connection);
  const target = providerTarget(provider, url, connection.tokens.apiDomain);
  const response = await fetch(target, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${connection.tokens.accessToken}` }, signal: AbortSignal.timeout(15000), redirect: "error" });
  if (response.status === 401 && connection.tokens.refreshToken) {
    const expired = { ...connection, tokens: { ...connection.tokens, expiresAt: 0 } };
    connection = await refreshConnection(env, organizationId, provider, expired);
    const retryTarget = providerTarget(provider, url, connection.tokens.apiDomain);
    return fetch(retryTarget, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${connection.tokens.accessToken}` }, signal: AbortSignal.timeout(15000), redirect: "error" });
  }
  return response;
}
function providerTarget(provider, url, apiDomain) {
  if (provider !== "pipedrive" || !apiDomain) return url;
  const domain = new URL(apiDomain);
  if (domain.protocol !== "https:" || domain.username || domain.password || domain.port ||
      !(domain.hostname === "pipedrive.com" || domain.hostname.endsWith(".pipedrive.com"))) {
    throw new Error("invalid_pipedrive_domain");
  }
  const source = new URL(url);
  return new URL(source.pathname + source.search, domain.origin).toString();
}
async function listConnections(request, env, url) {
  const current = await session(request, env);
  if (!current?.user?.id) return fail("Entre na sua conta para gerenciar integrações.", 401);
  const orgId = url.searchParams.get("organizationId") || current.session?.activeOrganizationId;
  if (!orgId || !await membership(env, orgId, current.user.id)) return fail("Selecione uma organização à qual você tenha acesso.", 403);
  const { results = [] } = await env.APP.prepare("SELECT provider, metadata, connected_at AS connectedAt FROM external_integration WHERE organization_id=?").bind(orgId).all();
  const connected = new Map(results.map((row) => [row.provider, row]));
  return json({ providers: Object.entries(PROVIDERS).map(([id, p]) => { const row = connected.get(id); let metadata = {}; try { metadata = JSON.parse(row?.metadata || "{}"); } catch {} return { id, name: p.label, configured: hasConfig(env, id), connected: Boolean(row), qualificationWrite: Boolean(metadata.qualificationWrite), connectedAt: row?.connectedAt || null, account: metadata.account || "" }; }) });
}

async function connect(request, env, url, provider) {
  const current = await session(request, env);
  if (!current?.user?.id) return fail("Entre na sua conta para conectar um serviço.", 401);
  if (!originOK(request, url) || request.headers.get("Content-Type") !== "application/json") return fail("Origem ou formato inválido.", 403);
  let body; try { body = JSON.parse(await readBoundedText(request, 4096)); } catch { return fail("Solicitação inválida."); }
  const orgId = String(body.organizationId || current.session?.activeOrganizationId || "");
  if (!await membership(env, orgId, current.user.id, true)) return fail("Somente administradores da organização podem conectar serviços.", 403);
  if (!hasConfig(env, provider)) return fail(`Configure as credenciais OAuth e INTEGRATION_ENCRYPTION_KEY para ${PROVIDERS[provider].label}.`, 503);
  const config = PROVIDERS[provider], state = await signState({ provider, orgId, userId: current.user.id, at: Date.now(), nonce: crypto.randomUUID() }, env.AUTH_SECRET);
  const authUrl = new URL(config.authorize);
  authUrl.searchParams.set("client_id", env[config.id]); authUrl.searchParams.set("redirect_uri", callbackUrl(url, provider)); authUrl.searchParams.set("response_type", "code"); authUrl.searchParams.set("scope", config.scopes.join(" ")); authUrl.searchParams.set("state", state);
  if (provider === "google") { authUrl.searchParams.set("access_type", "offline"); authUrl.searchParams.set("prompt", "consent"); }
  if (provider === "microsoft") authUrl.searchParams.set("prompt", "select_account");
  return json({ url: authUrl.toString() });
}

async function callback(request, env, url, provider) {
  const params = url.searchParams, state = await verifyState(params.get("state"), env.AUTH_SECRET || "");
  if (params.has("error") || !state || state.provider !== provider || !params.get("code")) return Response.redirect(`${url.origin}/conta/?integration=error`, 303);
  // Bind the callback to the browser session that initiated authorization.
  const current = await session(request, env);
  if (!current?.user?.id || current.user.id !== state.userId) return Response.redirect(`${url.origin}/conta/?integration=error`, 303);
  if (!await membership(env, state.orgId, state.userId, true)) return Response.redirect(`${url.origin}/conta/?integration=error`, 303);
  try {
    const token = await tokenRequest(provider, env, { grant_type: "authorization_code", code: params.get("code"), redirect_uri: callbackUrl(url, provider) });
    let account = "";
    if (provider === "google") { const info = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(8000) }); if (info.ok) account = (await info.json()).email || ""; }
    if (provider === "microsoft") { const info = await fetch("https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName", { headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(8000) }); if (info.ok) { const data = await info.json(); account = data.mail || data.userPrincipalName || ""; } }
    if (provider === "pipedrive") account = token.api_domain || "";
    if (provider === "hubspot") account = token.hub_domain || (token.hub_id ? `Hub ID ${token.hub_id}` : "");
    const scopes = Array.isArray(token.scopes) ? token.scopes : typeof token.scope === "string" ? token.scope.split(" ") : null;
    const qualificationWrite = provider === "hubspot" ? Boolean(scopes?.includes("crm.objects.contacts.write") && scopes.includes("crm.objects.deals.write"))
      : provider === "pipedrive" ? !scopes || scopes.includes("deals:full") : false;
    await saveConnection(env, state.orgId, provider, token, { account, qualificationWrite }, state.userId);
    return Response.redirect(`${url.origin}/conta/?integration=connected`, 303);
  } catch { return Response.redirect(`${url.origin}/conta/?integration=error`, 303); }
}

async function disconnect(request, env, url, provider) {
  const current = await session(request, env);
  if (!current?.user?.id) return fail("Entre na sua conta.", 401);
  if (!originOK(request, url)) return fail("Origem inválida.", 403);
  const orgId = url.searchParams.get("organizationId") || current.session?.activeOrganizationId;
  if (!await membership(env, orgId, current.user.id, true)) return fail("Somente administradores podem remover integrações.", 403);
  await env.APP.prepare("DELETE FROM external_integration WHERE organization_id=? AND provider=?").bind(orgId, provider).run();
  return json({ ok: true });
}

export async function dealList(env, orgId, provider, cursor = '') {
  let response, results, nextCursor;
  if (provider === "hubspot") {
    const target = new URL("https://api.hubapi.com/crm/v3/objects/deals?limit=100&properties=dealname,amount,dealstage,hubspot_owner_id,hs_lastmodifieddate,hs_next_activity_date,closedate");
    if (cursor) target.searchParams.set('after', cursor);
    response = await apiFetch(env, orgId, provider, target.href);
    if (!response) return null;
    if (!response.ok) throw new Error("crm_provider_request_failed");
    const data = await response.json(); nextCursor = data.paging?.next?.after; results = (data.results || []).map((x) => ({ id: x.id, company: "", name: x.properties?.dealname || "Negócio", status: x.properties?.dealstage || "", owner: x.properties?.hubspot_owner_id || "", value: x.properties?.amount || "", next: x.properties?.hs_next_activity_date || "", url: "" }));
  } else {
    const target = new URL("https://api.pipedrive.com/api/v2/deals?limit=100&sort_by=update_time&sort_direction=desc");
    if (cursor) target.searchParams.set('cursor', cursor);
    response = await apiFetch(env, orgId, provider, target.href);
    if (!response) return null;
    if (!response.ok) throw new Error("crm_provider_request_failed");
    const data = await response.json(); nextCursor = data.additional_data?.pagination?.next_cursor || data.additional_data?.next_cursor; results = (data.data || []).map((x) => ({ id: String(x.id), company: x.org_name || "", name: x.title || x.person_name || "Negócio", status: x.status || x.stage_id || "", owner: x.owner_name || "", value: String(x.value ?? ""), next: x.next_activity_date || "", url: "" }));
  }
  return { deals: results, nextCursor: typeof nextCursor === 'string' || typeof nextCursor === 'number' ? String(nextCursor).slice(0, 512) : null };
}

async function calendarAction(request, env, url, provider, action) {
  const current = await session(request, env);
  if (!current?.user?.id) return fail("Entre na sua conta para usar o calendário.", 401);
  if (!originOK(request, url) || request.headers.get("Content-Type") !== "application/json") return fail("Origem ou formato inválido.", 403);
  let body; try { body = JSON.parse(await readBoundedText(request, 12000)); } catch { return fail("Solicitação inválida."); }
  const orgId = String(body.organizationId || current.session?.activeOrganizationId || "");
  if (!await membership(env, orgId, current.user.id)) return fail("Você não tem acesso a esta organização.", 403);
  const start = Date.parse(body.start || ""), end = Date.parse(body.end || ""), zone = String(body.timeZone || "UTC");
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 86400000) return fail("Informe um período válido, de até 24 horas.");
  try { new Intl.DateTimeFormat("pt-BR", { timeZone: zone }); } catch { return fail("Informe um fuso horário válido."); }
  if (action === "events") {
    const connection = await currentConnection(env, orgId, provider);
    if (!connection) return fail("Conecte este calendário antes de continuar.", 409);
    const email = body.sendInvite ? String(body.email || "").trim() : "";
    if (body.sendInvite && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return fail("Informe um e-mail válido para o convite.");
    const payload = {
      start: new Date(start).toISOString(), end: new Date(end).toISOString(), zone,
      subject: String(body.subject || "Demonstração comercial").slice(0, 200),
      description: String(body.description || "").slice(0, 4000), email,
    };
    const mode = await getBillingMode(env), devMode = mode === "sandbox" ? 1 : 0;
    const now = new Date();
    const entitlement = await env.APP.prepare("SELECT current_period_start AS periodStart FROM billing_entitlement WHERE organization_id=? AND dev_mode=? AND current_period_start<=? AND access_until>? ORDER BY created_at DESC LIMIT 1")
      .bind(orgId, devMode, now.toISOString(), now.toISOString()).first();
    const periodStart = entitlement?.periodStart || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const result = await calendarOperation(env, {
      organizationId: orgId, provider, operationId: body.operationId,
      userId: current.user.id, connectionAt: connection.row.connectedAt, payload,
      quota: { devMode, periodStart, limit: entitlement ? 100 : 5 },
    }, async (providerId, hash) => {
      let response;
      if (provider === "google") {
        const base = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
        response = await apiFetch(env, orgId, provider, base + "?sendUpdates=all", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: providerId, extendedProperties: { private: { kitPayloadHash: hash } },
            summary: payload.subject, description: payload.description,
            start: { dateTime: payload.start, timeZone: payload.zone }, end: { dateTime: payload.end, timeZone: payload.zone },
            attendees: email ? [{ email }] : [],
          }),
        });
        if (response?.status === 409) {
          response = await apiFetch(env, orgId, provider, base + "/" + providerId);
          const existing = await response?.json();
          if (!response?.ok || existing?.id !== providerId || existing?.extendedProperties?.private?.kitPayloadHash !== hash) throw new Error("calendar_conflict");
          return { id: existing.id, url: existing.htmlLink };
        }
      } else {
        response = await apiFetch(env, orgId, provider, "https://graph.microsoft.com/v1.0/me/events", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            transactionId: providerId, subject: payload.subject, body: { contentType: "text", content: payload.description },
            start: { dateTime: payload.start, timeZone: "UTC" }, end: { dateTime: payload.end, timeZone: "UTC" },
            attendees: email ? [{ emailAddress: { address: email }, type: "required" }] : [],
          }),
        });
      }
      if (!response?.ok) throw new Error("calendar_provider_failed");
      const data = await response.json();
      return { id: data.id, url: data.htmlLink || data.webLink };
    });
    return result.error ? fail(result.error, result.status) : json(result);
  }
  let response;
  if (action === "availability" && provider === "google") {
    response = await apiFetch(env, orgId, provider, "https://www.googleapis.com/calendar/v3/freeBusy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ timeMin: new Date(start).toISOString(), timeMax: new Date(end).toISOString(), timeZone: zone, items: [{ id: "primary" }] }) });
  } else if (action === "availability") {
    const connection = await currentConnection(env, orgId, provider); if (!connection) return fail("Conecte este calendário antes de continuar.", 409);
    response = await apiFetch(env, orgId, provider, "https://graph.microsoft.com/v1.0/me/calendar/getSchedule", { method: "POST", headers: { "Content-Type": "application/json", Prefer: `outlook.timezone=\"${zone.replaceAll('"','')}\"` }, body: JSON.stringify({ schedules: [connection.metadata.account].filter(Boolean), startTime: { dateTime: new Date(start).toISOString(), timeZone: "UTC" }, endTime: { dateTime: new Date(end).toISOString(), timeZone: "UTC" }, availabilityViewInterval: 30 }) });
  }
  if (!response) return fail("Conecte este calendário antes de continuar.", 409);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return fail("O provedor de calendário recusou a solicitação. Confira conexão e permissões.", response.status === 401 ? 401 : 502);
  if (action === "availability") return json({ result: data });
  return json({ id: data.id, url: data.htmlLink || data.webLink || "", created: true });
}

const normalizeIndex = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
function safeFileName(value) { return String(value || "material.txt").replace(/[\\/\r\n\0";]/g, "_").slice(0, 180) || "material.txt"; }
async function materialAccess(request, env, url) {
  const current = await session(request, env);
  if (!current?.user?.id) return { response: fail("Entre na sua conta para acessar a biblioteca compartilhada.", 401) };
  const organizationId = url.searchParams.get("organizationId") || current.session?.activeOrganizationId || "";
  const role = await membership(env, organizationId, current.user.id);
  if (!role) return { response: fail("Você não tem acesso a esta organização.", 403) };
  return { user: current.user, organizationId, role };
}
export async function materialsApi(request, env, url) {
  const path = url.pathname.replace(/^\/api\/materials\/?/, "").split("/").filter(Boolean);
  const access = await materialAccess(request, env, url); if (access.response) return access.response;
  const { organizationId, user, role } = access;
  if (!path.length && request.method === "GET") {
    const query = normalizeIndex(url.searchParams.get("q") || "").slice(0, 160), terms = [...new Set(query.split(/[^\p{L}\p{N}_-]+/u).filter((term) => term.length > 1 && /[\p{L}\p{N}]/u.test(term)))].slice(0, 8);
    if (query && !terms.length) return fail("A busca precisa ter ao menos dois caracteres.");
    const columns = "m.id, m.filename, m.content_type AS contentType, m.uploaded_at AS uploadedAt, m.uploaded_by AS uploadedBy";
    let results;
    if (terms.length) {
      const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
      const ftsQuery = `organization_id : ${quote(organizationId)} AND (${terms.map(quote).join(" AND ")})`;
      ({ results = [] } = await env.APP.prepare(`SELECT ${columns}, snippet(shared_material_fts, 2, '', '', '…', 24) AS excerpt FROM shared_material_fts JOIN shared_material m ON m.rowid = shared_material_fts.rowid WHERE shared_material_fts MATCH ? AND m.organization_id = ? ORDER BY m.uploaded_at DESC LIMIT 50`).bind(ftsQuery, organizationId).all());
    } else {
      ({ results = [] } = await env.APP.prepare(`SELECT ${columns}, '' AS excerpt FROM shared_material m WHERE m.organization_id = ? ORDER BY m.uploaded_at DESC LIMIT 50`).bind(organizationId).all());
    }
    const files = results.map((row) => {
      return { id: row.id, filename: row.filename, contentType: row.contentType, uploadedAt: row.uploadedAt, canDelete: row.uploadedBy === user.id || ["owner","admin"].includes(role.role), excerpt: row.excerpt || "" };
    });
    return json({ files });
  }
  if (!path.length && request.method === "POST") {
    if (!originOK(request, url)) return fail("Origem inválida.", 403);
    const length = Number(request.headers.get("Content-Length") || 0);
    if (length > 6_500_000) return fail("O envio excede o limite permitido.", 413);
    let bytes; try { bytes = await readBoundedBytes(request, 6_500_000); } catch { return fail("O envio excede o limite permitido.", 413); }
    let form; try { form = await new Response(bytes, { headers: { "Content-Type": request.headers.get("Content-Type") || "" } }).formData(); } catch { return fail("Envie um arquivo de texto válido."); }
    const file = form.get("file");
    if (!(file instanceof File) || file.size < 1 || file.size > 5 * 1024 * 1024) return fail("Selecione um arquivo de até 5 MB.", 413);
    const filename = safeFileName(file.name), extension = filename.toLowerCase().split(".").pop();
    if (!["txt","md","csv","pdf","docx"].includes(extension)) return fail("Formato não suportado.");
    let text;
    if (["pdf", "docx"].includes(extension)) {
      const signature = new Uint8Array(await file.slice(0, 5).arrayBuffer());
      const valid = extension === "pdf" ? new TextDecoder().decode(signature) === "%PDF-" : signature[0] === 0x50 && signature[1] === 0x4b && signature[2] === 0x03 && signature[3] === 0x04;
      if (!valid) return fail("O conteúdo do arquivo não corresponde ao formato informado.");
      const extracted = form.get("searchText");
      if (typeof extracted !== "string" || !extracted.trim() || extracted.length > 200000) return fail("Envie o texto extraído do documento para indexação.");
      text = extracted;
    } else {
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); } catch { return fail("O arquivo precisa estar codificado em UTF-8."); }
      if (text.includes("\u0000")) return fail("O arquivo não parece ser texto UTF-8.");
    }
    const contentType = ({ txt: "text/plain", md: "text/markdown", csv: "text/csv", pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })[extension];
    const id = crypto.randomUUID(), objectKey = env.MATERIALS ? `${organizationId}/${id}/${filename}` : `d1:${id}`, now = new Date().toISOString();
    try {
      const insert = env.APP.prepare("INSERT INTO shared_material (id, organization_id, filename, normalized_name, object_key, content_type, search_text, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(id, organizationId, filename, normalizeIndex(filename), objectKey, contentType, normalizeIndex(text).slice(0, 200000), user.id, now);
      if (env.MATERIALS) {
        await env.MATERIALS.put(objectKey, file.stream(), { httpMetadata: { contentType: "application/octet-stream" }, customMetadata: { organizationId, uploadedBy: user.id } });
        await insert.run();
      } else {
        const content = new Uint8Array(await file.arrayBuffer()), statements = [insert];
        for (let offset = 0; offset < content.length; offset += 262144) {
          statements.push(env.APP.prepare("INSERT INTO shared_material_chunk (material_id, position, content) VALUES (?, ?, ?)").bind(id, offset / 262144, content.slice(offset, offset + 262144).buffer));
        }
        await env.APP.batch(statements);
      }
    } catch (error) {
      if (env.MATERIALS) await env.MATERIALS.delete(objectKey).catch(() => {});
      if (String(error?.message || "").includes("MAX_SHARED_MATERIALS_PER_ORGANIZATION")) return fail("A biblioteca desta organização atingiu o limite de 100 arquivos. Remova arquivos antigos antes de enviar mais.", 409);
      return fail("Não foi possível guardar o arquivo compartilhado.", 503);
    }
    return json({ id, filename, uploadedAt: now }, 201);
  }
  if (path.length === 1 && request.method === "GET") {
    const row = await env.APP.prepare("SELECT filename, object_key AS objectKey, content_type AS contentType FROM shared_material WHERE organization_id=? AND id=?").bind(organizationId, path[0]).first();
    if (!row) return fail("Arquivo não encontrado.", 404);
    let body;
    if (row.objectKey.startsWith("d1:")) {
      const { results = [] } = await env.APP.prepare("SELECT content FROM shared_material_chunk WHERE material_id=? ORDER BY position").bind(path[0]).all();
      if (!results.length) return fail("O arquivo não está mais disponível no armazenamento.", 404);
      body = new Blob(results.map(({ content }) => content instanceof ArrayBuffer ? content : Uint8Array.from(content)));
    } else {
      if (!env.MATERIALS) return fail("O armazenamento deste arquivo está indisponível.", 503);
      const object = await env.MATERIALS.get(row.objectKey); if (!object) return fail("O arquivo não está mais disponível no armazenamento.", 404);
      body = object.body;
    }
    return new Response(body, { headers: { "Content-Type": row.contentType || "application/octet-stream", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.filename)}`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  }
  if (path.length === 1 && request.method === "DELETE") {
    if (!originOK(request, url)) return fail("Origem inválida.", 403);
    const row = await env.APP.prepare("SELECT uploaded_by AS uploadedBy, object_key AS objectKey FROM shared_material WHERE organization_id=? AND id=?").bind(organizationId, path[0]).first();
    if (!row) return fail("Arquivo não encontrado.", 404);
    if (row.uploadedBy !== user.id && !["owner","admin"].includes(role.role)) return fail("Somente quem enviou o arquivo ou um administrador pode removê-lo.", 403);
    if (!row.objectKey.startsWith("d1:")) {
      if (!env.MATERIALS) return fail("O armazenamento deste arquivo está indisponível.", 503);
      await env.MATERIALS.delete(row.objectKey);
    }
    await env.APP.prepare("DELETE FROM shared_material WHERE organization_id=? AND id=?").bind(organizationId, path[0]).run();
    return json({ ok: true });
  }
  return fail("Método ou recurso não permitido.", 405);
}

export async function integrationApi(request, env, url) {
  const path = url.pathname.replace(/^\/api\/integrations\/?/, "").split("/").filter(Boolean);
  if (!path.length && request.method === "GET") return listConnections(request, env, url);
  const [provider, resource, action] = path;
  if (!PROVIDERS[provider]) return fail("Provedor não reconhecido.", 404);
  if (resource === "callback" && request.method === "GET") return callback(request, env, url, provider);
  if (resource === "connect" && request.method === "POST") return connect(request, env, url, provider);
  if (!resource && request.method === "DELETE") return disconnect(request, env, url, provider);
  if (resource === "qualification" && !action && request.method === "POST" && ["hubspot", "pipedrive"].includes(provider)) {
    if (!originOK(request, url) || request.headers.get("Content-Type") !== "application/json") return fail("Origem ou formato inválido.", 403);
    const current = await session(request, env);
    if (!current?.user?.id) return fail("Entre na sua conta.", 401);
    let body; try { body = JSON.parse(await readBoundedText(request, 4096)); } catch { return fail("Solicitação inválida."); }
    const orgId = String(body?.organizationId || "");
    if (!orgId || !await membership(env, orgId, current.user.id)) return fail("Você não tem acesso a esta organização.", 403);
    try {
      const connection = await currentConnection(env, orgId, provider);
      if (!connection?.metadata?.qualificationWrite) return fail("Reconecte o CRM com permissão para registrar notas.", 409);
      const mode = await getBillingMode(env), devMode = mode === "sandbox" ? 1 : 0;
      const now = new Date();
      const entitlement = await env.APP.prepare("SELECT current_period_start AS periodStart FROM billing_entitlement WHERE organization_id=? AND dev_mode=? AND current_period_start<=? AND access_until>? ORDER BY created_at DESC LIMIT 1")
        .bind(orgId, devMode, now.toISOString(), now.toISOString()).first();
      const quota = { devMode, periodStart: entitlement?.periodStart || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(), limit: entitlement ? 200 : 20 };
      const result = await exportQualification({ db: env.APP, organizationId: orgId, provider, connectionAt: connection.row.connectedAt, userId: current.user.id, quota, input: body,
        send: async (target, init) => {
          const latest = await currentConnection(env, orgId, provider);
          if (latest?.row.connectedAt !== connection.row.connectedAt) return null;
          return apiFetch(env, orgId, provider, target, init);
        }
      });
      return result.error ? fail(result.error, result.status) : json({ noteId: result.noteId, replay: Boolean(result.replay) });
    } catch { return fail("Não foi possível confirmar o envio. Confira o CRM antes de tentar novamente.", 502); }
  }
  if (resource === "deals" && request.method === "GET" && ["hubspot", "pipedrive"].includes(provider)) {
    const current = await session(request, env); if (!current?.user?.id) return fail("Entre na sua conta.", 401);
    const orgId = url.searchParams.get("organizationId") || current.session?.activeOrganizationId;
    if (!await membership(env, orgId, current.user.id)) return fail("Você não tem acesso a esta organização.", 403);
    const cursor = url.searchParams.get('cursor') || '';
    if (cursor.length > 512) return fail('Cursor inválido.', 400);
    try { const page = await dealList(env, orgId, provider, cursor); return page ? json(page) : fail("Conecte o CRM antes de consultar os negócios.", 409); } catch { return fail("Não foi possível consultar o CRM. Verifique a conexão e as permissões concedidas.", 502); }
  }
  if (resource === "calendar" && ["google", "microsoft"].includes(provider) && request.method === "POST" && ["availability", "events"].includes(action)) {
    try { return await calendarAction(request, env, url, provider, action); } catch { return fail("O calendário não concluiu a solicitação. Confira a conexão e tente novamente.", 502); }
  }
  return fail("Método ou recurso não permitido.", 405);
}
