import assert from "node:assert/strict";
import { BILLING_WEBHOOK_EVENTS } from '../billing-health.mjs';
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { getPlatformProxy } from "wrangler";
import { createAuth } from "../auth.mjs";
import worker from "../worker.mjs";
import { saveConnection } from "../integrations.mjs";

// Accounts and data use isolated local D1. --live-ai additionally invokes the
// remote Workers AI service with synthetic prompts and may incur charges.
const root = await mkdtemp(join(tmpdir(), "kit-tenant-audit-"));
let proxy, aiProxy;
try {
  execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "migrations", "apply", "kitvolupai-app", "--local", "--persist-to", root], { stdio: "pipe", env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS:"false" } });
  execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "migrations", "apply", "kitvolupai-links", "--local", "--persist-to", root], { stdio: "pipe", env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS:"false" } });
  // Keep the default audit entirely local. AI is bound separately only when
  // --live-ai is requested, and email uses the test outbox.
  const projectConfig = JSON.parse(await readFile('wrangler.jsonc','utf8'));
  const localConfigPath = join(root,'local-config.json');
  await writeFile(localConfigPath, JSON.stringify({
    name:'kitvolupai-tenant-audit', compatibility_date:projectConfig.compatibility_date,
    compatibility_flags:projectConfig.compatibility_flags, vars:projectConfig.vars,
    d1_databases:projectConfig.d1_databases.map(({binding,database_name,database_id})=>({binding,database_name,database_id})),
  }));
  proxy = await getPlatformProxy({ configPath: localConfigPath, persist: { path: join(root, "v3") }, remoteBindings: false, envFiles: [] });
  const env = { ...proxy.env, AUTH_SECRET: "local-audit-secret-32-characters-minimum", ACCOUNT_EMAIL_ENABLED: "false" };
  const db = env.APP;
  assert.ok(await db.prepare("SELECT name FROM sqlite_master WHERE name='billing_subscription'").first(), "isolated migration database missing");
  const auth = createAuth(env);
  const users = [];
  for (const letter of ["a", "b"]) {
    const response = await auth.api.signUpEmail({ body: { name: letter, email: `audit-${letter}@example.test`, password: "local-test-password-123" }, asResponse: true });
    assert.equal(response.status, 200);
    const user = (await response.json()).user;
    await db.prepare("UPDATE user SET emailVerified=1 WHERE id=?").bind(user.id).run();
    const cookie = response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
    assert.ok(cookie);
    const org = `audit-org-${letter}`, now = new Date().toISOString();
    await db.batch([
      db.prepare("INSERT INTO organization (id,name,slug,createdAt) VALUES (?,?,?,?)").bind(org, letter, org, now),
      db.prepare("INSERT INTO member (id,organizationId,userId,role,createdAt) VALUES (?,?,?,'owner',?)").bind(`member-${letter}`, org, user.id, now),
    ]);
    users.push({ cookie, org, id:user.id });
  }
  env.ACCOUNT_EMAIL_ENABLED = "true";
  const [a, b] = users, origin = "https://kit.volupai.com", now = new Date().toISOString();
  // Support tickets are private to the requester; administrative access is separately restricted.
  const supportRequest = (user, path, body, config = env) => worker.fetch(new Request(origin + path, {
    method: body ? 'POST' : 'GET',
    headers: { Cookie:user.cookie, Origin:origin, ...(body ? { 'Content-Type':'application/json' } : {}) },
    ...(body ? { body:JSON.stringify(body) } : {}),
  }), config);
  const ticketInput = { requestKey:crypto.randomUUID(), category:'technical', subject:'Falha no relatório', message:'O relatório não abriu após a seleção.' };
  const createdTicket = await supportRequest(a, '/api/support', ticketInput);
  assert.equal(createdTicket.status, 201);
  const ticketId = (await createdTicket.json()).ticket.id;
  assert.equal((await supportRequest(a, '/api/support', ticketInput)).status, 200);
  assert.equal((await (await supportRequest(b, '/api/support')).json()).tickets.length, 0);
  const supportAdmin = { ...env, PLATFORM_ADMIN_EMAIL:'audit-a@example.test' };
  assert.equal((await supportRequest(b, '/api/admin/support', undefined, supportAdmin)).status, 403);
  assert.equal((await supportRequest(a, '/api/admin/support', { id:ticketId, status:'in_progress' }, supportAdmin)).status, 200);
  assert.equal((await (await supportRequest(a, '/api/support')).json()).tickets[0].status, 'in_progress');
  const thread='/api/support?ticket='+ticketId;
  assert.equal((await supportRequest(b,thread)).status,404);
  const replyInput={action:'reply',id:ticketId,requestKey:crypto.randomUUID(),message:'Estamos verificando o relatório.'};
  assert.equal((await supportRequest(b,'/api/support',replyInput)).status,404);
  assert.equal((await supportRequest(a,'/api/admin/support',replyInput,supportAdmin)).status,201);
  assert.equal((await supportRequest(a,'/api/admin/support',replyInput,supportAdmin)).status,200);
  const conflict=await supportRequest(a,'/api/admin/support',{...replyInput,message:'Resposta diferente para o mesmo pedido.'},supportAdmin);
  assert.equal(conflict.status,409,await conflict.text());
  assert.equal((await (await supportRequest(a,thread)).json()).messages[0].author_role,'admin');
  assert.equal((await supportRequest(a,'/api/admin/support',{id:ticketId,status:'resolved'},supportAdmin)).status,200);
  assert.equal((await supportRequest(a,'/api/support',{action:'reply',id:ticketId,requestKey:crypto.randomUUID(),message:'Ainda preciso de ajuda com o relatório.'})).status,201);
  assert.equal((await (await supportRequest(a,'/api/support')).json()).tickets[0].status,'open');
  async function proposal(user, organizationId, valid = true) {
    const form = new URLSearchParams({ pricing_organization_id: organizationId, seller: "Equipe", client: "Cliente", title: valid ? "Projeto" : "", valid_until: "2028-01-01", item_description: "Serviço", item_quantity: "1", item_price: "100" });
    return worker.fetch(new Request(origin + "/proposta", { method: "POST", headers: { Cookie: user.cookie, Origin: origin, "Content-Type": "application/x-www-form-urlencoded" }, body: form }), env);
  }
  assert.equal((await proposal(a, a.org, false)).status, 422);
  assert.equal((await proposal(b, a.org)).status, 403);
  for (let i = 0; i < 10; i++) {
    const response=await proposal(a,a.org);
    assert.equal(response.status,200,`proposal ${i}: ${(await response.text()).match(/class="form-error"[^>]*>([^<]*)/)?.[1] || ''}`);
  }
  assert.equal((await proposal(a, a.org)).status, 429);
  assert.equal((await proposal(b, b.org)).status, 200);
  const key = crypto.randomUUID();
  async function save(user, org, title = 'Projeto salvo') {
    const form = new URLSearchParams({ save_proposal: 'yes', save_organization_id: org, request_key: key, seller: 'Equipe', client: 'Cliente', title, valid_until: '2028-01-01', item_description: 'Serviço', item_quantity: '1', item_price: '100' });
    return worker.fetch(new Request(origin + '/proposta', { method: 'POST', headers: { Cookie: user.cookie, Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form }), env);
  }
  assert.equal((await save(a, b.org)).status, 403);
  assert.equal((await save(b, b.org)).status, 200);
  assert.equal((await save(b, b.org)).status, 200);
  assert.equal((await save(b, b.org, 'Conteúdo diferente')).status, 409);
  const list = await call(b, `/api/proposals?organizationId=${b.org}&export=1`);
  assert.equal(list.status, 200);
  const saved = (await list.json()).proposals;
  assert.equal(saved.length, 1);
  assert.equal(saved[0].content.title, 'Projeto salvo');
  assert.equal((await call(a, `/api/proposals/${saved[0].id}?organizationId=${b.org}`)).status, 403);
  assert.equal((await call(b, `/api/proposals/${saved[0].id}?organizationId=${b.org}`)).status, 200);
  assert.equal((await call(b, `/api/proposals/${saved[0].id}?organizationId=${b.org}`, 'DELETE')).status, 200);
  assert.equal((await call(b, `/api/proposals/${saved[0].id}?organizationId=${b.org}`)).status, 404);
  const usage = await db.prepare("SELECT COUNT(*) AS count FROM usage_ledger WHERE organization_id=? AND idempotency_key=?").bind(b.org, `saved-proposal:${key}`).first();
  assert.equal(usage.count, 1);
  async function quota(ip) {
    return worker.fetch(new Request(origin + "/api/tools/usage", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json", "CF-Connecting-IP": ip }, body: JSON.stringify({ tool: "calendar" }) }), env);
  }
  for (let i = 0; i < 5; i++) assert.equal((await quota("192.0.2.10")).status, 200);
  assert.equal((await quota("192.0.2.10")).status, 429);
  assert.equal((await quota("192.0.2.11")).status, 200);
  async function call(user, path, method = "GET", body) {
    return worker.fetch(new Request(origin + path, { method, headers: { Cookie: user.cookie, Origin: origin, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }), env);
  }
  const adminEnv = { ...env, PLATFORM_ADMIN_EMAIL: "audit-a@example.test", BILLING_PRODUCTION_ENABLED: "false", GOOGLE_CLIENT_ID: "test-id", GOOGLE_CLIENT_SECRET: "test-secret", INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") };
  const adminStatus = user => worker.fetch(new Request(origin + "/api/admin/billing-mode", { headers: user ? { Cookie: user.cookie } : {} }), adminEnv);
  assert.equal((await adminStatus()).status, 401);
  assert.equal((await adminStatus(b)).status, 403);
  const readinessResponse = await adminStatus(a);
  assert.equal(readinessResponse.status, 200);
  const readiness = await readinessResponse.json();
  assert.equal(readiness.support.answered,1);
  assert.equal(readiness.support.notifications,2);
  assert.equal(readiness.productionCheckoutEnabled, false);
  assert.equal(readiness.integrations.find(p => p.id === "google").configured, true);
  assert.ok(!JSON.stringify(readiness).includes("test-secret"));
  {
  const billingAdmin = { ...adminEnv, PLATFORM_ADMIN_TOKEN: 'local-admin-test-token', ABACATEPAY_API_KEY: 'abc_prod_fixture', ABACATEPAY_WEBHOOK_SECRET: 'fixture-webhook-secret', ABACATEPAY_PRO_PRODUCT_ID: 'prod_fixture', ABACATEPAY_API_KEY_SANDBOX: 'abc_dev_fixture', ABACATEPAY_WEBHOOK_SECRET_SANDBOX: 'fixture-sandbox-secret', ABACATEPAY_PRO_PRODUCT_ID_SANDBOX: 'prod_sandbox' };
  const changeMode = (user, mode, token = 'local-admin-test-token') => worker.fetch(new Request(origin + '/api/admin/billing-mode', { method: 'POST', headers: { Cookie: user.cookie, Origin: origin, 'Content-Type': 'application/json', 'X-Platform-Admin-Token': token }, body: JSON.stringify({ mode }) }), billingAdmin);
  const originalFetch = globalThis.fetch;
  let healthy = false;
  try {
    globalThis.fetch = async target => {
      const path = new URL(target).pathname;
      if (path.endsWith('/products/get')) return Response.json({ success: true, data: { id: 'prod_fixture', devMode: false, status: 'ACTIVE', currency: 'BRL', price: 9990, cycle: 'MONTHLY' } });
      if (path.endsWith('/webhooks/list')) return Response.json({ success: true, data: healthy ? [{ endpoint: origin + '/api/webhooks/abacatepay', devMode: false, v2: true, events: [...BILLING_WEBHOOK_EVENTS] }] : [] });
      throw new Error('Unexpected external request');
    };
    assert.equal((await changeMode(b, 'production')).status, 403);
    assert.equal((await changeMode(a, 'production', 'wrong')).status, 401);
    assert.equal((await changeMode(a, 'production')).status, 409);
    healthy = true;
    assert.equal((await changeMode(a, 'production')).status, 200);
    const enabled = await worker.fetch(new Request(origin + '/api/admin/billing-mode', { headers: { Cookie: a.cookie } }), billingAdmin);
    assert.equal((await enabled.json()).productionCheckoutEnabled, true);
    assert.equal((await changeMode(a, 'sandbox')).status, 200);
    const disabled = await worker.fetch(new Request(origin + '/api/admin/billing-mode', { headers: { Cookie: a.cookie } }), billingAdmin);
    assert.equal((await disabled.json()).productionCheckoutEnabled, false);
  } finally { globalThis.fetch = originalFetch; }
  }
  const materialText = "Proposta comercial de teste\n".repeat(12000);
  const materialForm = new FormData();
  materialForm.set("file", new File([materialText], "proposta.txt", { type: "text/plain" }));
  const upload = await worker.fetch(new Request(origin + `/api/materials?organizationId=${a.org}`, {
    method: "POST", headers: { Cookie: a.cookie, Origin: origin }, body: materialForm,
  }), env);
  assert.equal(upload.status, 201);
  const materialId = (await upload.json()).id;
  const materialPath = `/api/materials/${materialId}?organizationId=${a.org}`;
  assert.equal((await call(b, materialPath)).status, 403);
  const download = await call(a, materialPath);
  assert.equal(download.status, 200);
  assert.equal(await download.text(), materialText);
  const search = await call(a, `/api/materials?organizationId=${a.org}&q=comercial`);
  assert.equal((await search.json()).files[0].id, materialId);
  assert.equal((await call(b, materialPath, "DELETE")).status, 403);
  assert.equal((await call(a, materialPath, "DELETE")).status, 200);
  assert.equal((await call(a, materialPath)).status, 404);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM shared_material_chunk WHERE material_id=?").bind(materialId).first()).n, 0);
  const pdfForm = new FormData();
  pdfForm.set("file", new File(["%PDF-1.4\noriginal"], "contrato.pdf", { type: "application/pdf" }));
  pdfForm.set("searchText", "Contrato comercial Boreal");
  const pdfUpload = await worker.fetch(new Request(origin + `/api/materials?organizationId=${a.org}`, {
    method: "POST", headers: { Cookie: a.cookie, Origin: origin }, body: pdfForm,
  }), env);
  assert.equal(pdfUpload.status, 201);
  const pdfId = (await pdfUpload.json()).id;
  const pdfSearch = await call(a, `/api/materials?organizationId=${a.org}&q=Boreal`);
  assert.equal((await pdfSearch.json()).files[0].id, pdfId);
  assert.equal((await call(b, `/api/materials/${pdfId}?organizationId=${a.org}`)).status, 403);
  assert.equal(await (await call(a, `/api/materials/${pdfId}?organizationId=${a.org}`)).text(), "%PDF-1.4\noriginal");
  assert.equal((await call(a, `/api/materials/${pdfId}?organizationId=${a.org}`, "DELETE")).status, 200);
  const documentUse = { organizationId: b.org, idempotencyKey: crypto.randomUUID(), workload: { bytes: 1, pages: 0, files: 1 } };
  const reservations = await Promise.all([
    call(b, "/api/documents/usage", "POST", documentUse),
    call(b, "/api/documents/usage", "POST", documentUse),
  ]);
  assert.deepEqual(reservations.map(response => response.status), [200, 200]);
  assert.equal((await call(b, "/api/documents/usage", "POST", { ...documentUse, workload: { bytes: 1, pages: 1, files: 1 } })).status, 409);
  assert.equal((await call(a, "/api/documents/usage", "POST", documentUse)).status, 403);
  for (let i=0;i<2;i++) {
    const fill = await call(b, "/api/documents/usage", "POST", { ...documentUse, idempotencyKey:crypto.randomUUID(), workload:{ bytes:52428800, pages:200, files:1 } });
    assert.equal(fill.status, 200);
  }
  assert.equal((await call(b, "/api/documents/usage", "POST", { ...documentUse, idempotencyKey: crypto.randomUUID(), workload: { bytes: 52428800, pages: 200, files: 1 } })).status, 402);
  const documentCount = await db.prepare("SELECT COUNT(*) AS n FROM usage_ledger WHERE organization_id=? AND feature='documents'").bind(b.org).first();
  assert.equal(documentCount.n, 3);
  const oauthEnv = { ...env, GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret", INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") };
  const connect = await worker.fetch(new Request(origin + "/api/integrations/google/connect", {
    method: "POST", headers: { Cookie: a.cookie, Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ organizationId: a.org }),
  }), oauthEnv);
  assert.equal(connect.status, 200);
  const state = new URL((await connect.json()).url).searchParams.get("state");
  const callbackUrl = origin + "/api/integrations/google/callback?" + new URLSearchParams({ state, code: "test-code" });
  const originalFetch = globalThis.fetch;
  let exchanges = 0;
  globalThis.fetch = async input => {
    if (String(input).includes("oauth2.googleapis.com/token")) { exchanges++; return Response.json({ access_token: "test-access", refresh_token: "test-refresh" }); }
    if (String(input).includes("openidconnect.googleapis.com")) return Response.json({ email: "audit-a@example.test" });
    throw new Error("Unexpected external request");
  };
  try {
    for (const cookie of [undefined, b.cookie]) {
      const denied = await worker.fetch(new Request(callbackUrl, { headers: cookie ? { Cookie: cookie } : {} }), oauthEnv);
      assert.match(denied.headers.get("Location"), /integration=error/);
    }
    assert.equal(exchanges, 0);
    const accepted = await worker.fetch(new Request(callbackUrl, { headers: { Cookie: a.cookie } }), oauthEnv);
    assert.match(accepted.headers.get("Location"), /integration=connected/);
    assert.equal(exchanges, 1);
    assert.ok(await db.prepare("SELECT provider FROM external_integration WHERE organization_id=? AND provider='google'").bind(a.org).first());
    assert.equal(await db.prepare("SELECT provider FROM external_integration WHERE organization_id=?").bind(b.org).first(), null);
  } finally { globalThis.fetch = originalFetch; }
  await saveConnection(oauthEnv, a.org, "microsoft", { access_token: "test-access", refresh_token: "test-refresh" }, { account: "audit-a@example.test" }, "audit-owner");
  for (const provider of ["google", "microsoft"]) {
    const operationId = crypto.randomUUID();
    const body = { organizationId: a.org, operationId, start: "2027-01-15T10:00:00Z", end: "2027-01-15T10:30:00Z", timeZone: "UTC", subject: "Demo", description: "Pauta" };
    let event, posts = 0;
    globalThis.fetch = async (input, init = {}) => {
      const path = String(input);
      if (init.method === "POST") {
        posts++;
        const sent = JSON.parse(init.body);
        const id = provider === "google" ? sent.id : sent.transactionId;
        assert.match(id, /^[a-f0-9]{64}$/);
        if (!event) {
          event = { id, extendedProperties: sent.extendedProperties, htmlLink: "https://calendar.example/event", webLink: "https://calendar.example/event" };
          throw new Error("response lost after provider accepted");
        }
        assert.equal(id, event.id);
        return provider === "google" ? new Response("", { status: 409 }) : Response.json(event, { status: 201 });
      }
      if (provider === "google" && path.endsWith("/" + event?.id)) return Response.json(event);
      throw new Error("Unexpected external request");
    };
    const create = (user, payload) => worker.fetch(new Request(origin + `/api/integrations/${provider}/calendar/events`, {
      method: "POST", headers: { Cookie: user.cookie, Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(payload),
    }), oauthEnv);
    try {
      assert.equal((await create(b, body)).status, 403);
      assert.equal((await create(a, body)).status, 503);
      const recovered = await create(a, body);
      assert.equal(recovered.status, 200);
      assert.equal((await recovered.json()).id, event.id);
      assert.equal((await create(a, body)).status, 200);
      assert.equal(posts, 2);
      assert.equal((await create(a, { ...body, subject: "Alterada" })).status, 409);
    } finally { globalThis.fetch = originalFetch; }
  }
  const payload = organizationId => ({ organizationId, stores: { leads: { changes: [{ id: "lead1", record: { name: "Private" }, updatedAt: now }], deletedIds: [] } } });
  assert.equal((await call(a, "/api/workspace/data", "PUT", payload(a.org))).status, 200);
  assert.equal((await call(b, "/api/workspace/data", "PUT", payload(a.org))).status, 403);
  assert.equal((await call(b, `/api/workspace/data?organizationId=${a.org}`)).status, 403);
  for (const path of ["/api/integrations", "/api/materials", "/api/documents/usage"]) {
    assert.equal((await call(b, `${path}?organizationId=${a.org}`)).status, 403, path);
  }
  assert.equal((await call(b, "/api/billing/checkout", "POST", { organizationId: a.org })).status, 410);
  for (const path of ["/api/billing/transparent/config", "/api/billing/transparent/submit", "/api/billing/cancel", "/api/billing/reconcile"]) {
    assert.equal((await call(b, path, "POST", { organizationId: a.org })).status, 403, path);
  }
  for (const path of ["/api/billing/stripe/checkout", "/api/billing/stripe/cancel"]) {
    assert.equal((await call(b, path, "POST", { organizationId: a.org })).status, 404, path);
  }
  const own = await call(a, `/api/workspace/data?organizationId=${a.org}`);
  assert.equal(own.status, 200);
  const other = await call(b, `/api/workspace/data?organizationId=${b.org}`);
  assert.equal(other.status, 200);
  assert.ok(!(await other.text()).includes("Private"));
  assert.ok((await own.text()).includes("Private"));
  const account = await call(b, "/api/workspace");
  const data = await account.json();
  assert.deepEqual(data.organizations.map(org => org.id), [b.org]);
  const outbox = [];
  const emailEnv = { ...env, EMAIL: { async send(message) { outbox.push(message); } }, AUTH_EMAIL_FROM: "contato@volupai.com" };
  const emailAuth = createAuth(emailEnv);
  const signup = await emailAuth.api.signUpEmail({ body: { name: "c", email: "audit-c@example.test", password: "local-test-password-123", callbackURL: origin + "/conta/" }, asResponse: true });
  assert.equal(signup.status, 200);
  assert.equal(signup.headers.getSetCookie().length, 0);
  const verifyLink = outbox.at(-1)?.text.match(/https:\/\/\S+/)?.[0];
  assert.ok(verifyLink, "verification email missing");
  const verified = await worker.fetch(new Request(verifyLink), emailEnv);
  assert.equal(verified.status, 302);
  assert.equal((await db.prepare("SELECT emailVerified FROM user WHERE email=?").bind("audit-c@example.test").first()).emailVerified, 1);
  const reset = await worker.fetch(new Request(origin + "/api/auth/request-password-reset", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ email: "audit-c@example.test", redirectTo: origin + "/conta/" }) }), emailEnv);
  assert.equal(reset.status, 200);
  const resetLink = outbox.at(-1)?.text.match(/https:\/\/\S+/)?.[0];
  assert.ok(resetLink, "reset email missing");
  const redirect = await worker.fetch(new Request(resetLink), emailEnv);
  assert.equal(redirect.status, 302);
  const token = new URL(redirect.headers.get("Location")).searchParams.get("token");
  assert.ok(token);
  const changed = await worker.fetch(new Request(origin + "/api/auth/reset-password", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ token, newPassword: "new-local-test-password-456" }) }), emailEnv);
  assert.equal(changed.status, 200);
  assert.equal((await worker.fetch(new Request(origin + "/api/auth/reset-password", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ token, newPassword: "another-local-password-789" }) }), emailEnv)).status, 400);
  if (process.argv.includes('--live-ai')) {
    // Only the AI binding is remote. Accounts, entitlements and usage stay in local D1.
    const configPath = join(root, 'ai-smoke.json');
    await writeFile(configPath, JSON.stringify({ name: 'kitvolupai-ai-smoke', compatibility_date: '2026-12-12', ai: { binding: 'AI', remote: true } }));
    aiProxy = await getPlatformProxy({ configPath, remoteBindings: true, envFiles: [] });
    const aiEnv = { ...env, AI: aiProxy.env.AI, ABACATEPAY_API_KEY_SANDBOX: 'abc_dev_local_fixture', ABACATEPAY_WEBHOOK_SECRET_SANDBOX: 'local-fixture', ABACATEPAY_PRO_PRODUCT_ID_SANDBOX: 'prod_local_fixture' };
    const start = new Date(Date.now() - 86400000).toISOString(), end = new Date(Date.now() + 86400000 * 30).toISOString();
    await db.batch([
      db.prepare("UPDATE platform_setting SET value='sandbox' WHERE id='billing_mode'"),
      db.prepare("INSERT INTO abacate_subscription (id,organization_id,external_id,status,dev_mode,current_period_start,period_end,created_at,updated_at) VALUES (?,?,?,'active',1,?,?,?,?)").bind('ai-smoke-sub', a.org, 'ai-smoke-external', start, end, now, now),
    ]);
    for (const [feature, body] of [
      ['meeting-summary', { organizationId: a.org, client: 'Empresa fictícia', notes: 'Foi combinado enviar a proposta amanhã. Ana ficará responsável.' }],
      ['message-draft', { organizationId: a.org, channel: 'E-mail', purpose: 'followup', recipient: 'Cliente fictício', signature: 'Equipe comercial', context: 'A proposta foi enviada ontem.', nextStep: 'Confirmar recebimento' }],
    ]) {
      const request = user => new Request(origin + '/api/ai/' + feature, { method: 'POST', headers: { Cookie: user.cookie, Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      assert.equal((await worker.fetch(request(b), aiEnv)).status, 403);
      const response = await worker.fetch(request(a), aiEnv);
      assert.equal(response.status, 200, `Workers AI ${feature}: ${await response.clone().text()}`);
      const output = await response.json(); assert.ok(output.result); assert.ok(output.remaining >= 0);
      console.log(`Workers AI ${feature} verified with synthetic data.`);
    }
  }
  console.log("Tenant isolation verified through Worker routes with local D1 and real authenticated sessions.");
  const consumeCsv = user => call(user,'/api/tools/usage','POST',{tool:'csv',organizationId:b.org});
  assert.equal((await consumeCsv(a)).status,403);
  await db.prepare("INSERT INTO member(id,organizationId,userId,role,createdAt) VALUES('shared-test',?,?,'member',?)").bind(b.org,a.id,now).run();
  const durations=[];
  const attempts=await Promise.all(Array.from({length:24},async(_,i)=>{
    const start=performance.now();
    const response=await consumeCsv(i%2?a:b);
    durations.push(Math.round(performance.now()-start));
    return response.status;
  }));
  assert.equal(attempts.filter(s=>s===200).length,10);
  assert.equal(attempts.filter(s=>s===429).length,14);
  assert.equal((await db.prepare("SELECT SUM(units) AS n FROM usage_ledger WHERE organization_id=? AND feature='tool:csv'").bind(b.org).first()).n,10);
  durations.sort((x,y)=>x-y);
  console.log(JSON.stringify({scope:'local D1 shared quota',requests:24,p50:durations[11],p95:durations[22],p99:durations[23],unit:'ms'}));
  console.log("Email verification and password reset verified with a local email outbox.");
} finally {
  if (aiProxy) await aiProxy.dispose();
  if (proxy) await proxy.dispose();
  if (dirname(resolve(root)) === resolve(tmpdir())) await rm(root, { recursive: true, force: true });
}
