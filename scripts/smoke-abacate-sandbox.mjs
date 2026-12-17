import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { getPlatformProxy } from "wrangler";
import { createAuth } from "../auth.mjs";
import worker from "../worker.mjs";

const key = process.env.ABACATEPAY_API_KEY_SANDBOX;
if (!key?.startsWith("abc_dev_")) throw new Error("Informe uma chave exclusivamente sandbox.");
const root = await mkdtemp(join(tmpdir(), "kit-abacate-smoke-"));
let proxy;
let database;
async function cleanupOwnCheckout() {
  if (!database) return;
  const row = await database.prepare("SELECT checkout_id,external_id FROM abacate_subscription WHERE organization_id='smoke-org' AND dev_mode=1").first();
  if (!row?.checkout_id) return;
  const base = "https://api.abacatepay.com/v2/subscriptions/checkouts";
  const headers = { Authorization: "Bearer " + key };
  const lookup = await fetch(base + "/get?" + new URLSearchParams({ id: row.checkout_id }), { headers, signal: AbortSignal.timeout(15000) });
  const body = await lookup.json();
  const checkout = body.data;
  if (!lookup.ok || !body.success || checkout?.id !== row.checkout_id || checkout?.externalId !== row.external_id || checkout?.devMode !== true) throw new Error("Sandbox checkout ownership could not be confirmed for cleanup.");
  if (checkout.status !== "PENDING") {
    console.log("Checkout is no longer pending; cleanup skipped.");
    return;
  }
  const removed = await fetch(base + "/delete?" + new URLSearchParams({ id: row.checkout_id }), { method: "POST", headers, signal: AbortSignal.timeout(15000) });
  const result = await removed.json();
  assert.ok(removed.ok && result.success, "Sandbox checkout cleanup failed.");
  console.log("Pending sandbox checkout created by this run removed.");
}
try {
  execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "migrations", "apply", "kitvolupai-app", "--local", "--persist-to", root], { stdio: "pipe", env: { ...process.env, CI: "true" } });
  proxy = await getPlatformProxy({ configPath: resolve("wrangler.jsonc"), persist: { path: join(root, "v3") }, remoteBindings: false, envFiles: [] });
  const env = { ...proxy.env, AUTH_SECRET: "local-sandbox-smoke-secret-32-characters", ACCOUNT_EMAIL_ENABLED: "false",
    ABACATEPAY_API_KEY_SANDBOX: key, ABACATEPAY_WEBHOOK_SECRET_SANDBOX: "local-smoke-webhook-secret",
    ABACATEPAY_PRO_PRODUCT_ID_SANDBOX: "prod_cgxu2UE3424S3AzfkjHpRtCu" };
  database = env.APP;
  const auth = createAuth(env);
  const signup = await auth.api.signUpEmail({ body: { name: "Sandbox smoke", email: "sandbox-smoke@example.test", password: "local-smoke-password-123" }, asResponse: true });
  assert.equal(signup.status, 200);
  const user = (await signup.json()).user;
  const cookie = signup.headers.getSetCookie().map(v => v.split(";")[0]).join("; ");
  const now = new Date().toISOString();
  await env.APP.batch([
    env.APP.prepare("INSERT INTO organization (id,name,slug,createdAt) VALUES ('smoke-org','Smoke','smoke-org',?)").bind(now),
    env.APP.prepare("INSERT INTO member (id,organizationId,userId,role,createdAt) VALUES ('smoke-member','smoke-org',?,'owner',?)").bind(user.id, now),
    env.APP.prepare("UPDATE platform_setting SET value='sandbox' WHERE id='billing_mode'"),
  ]);
  const origin = "https://kit.volupai.com";
  async function checkout() {
    return worker.fetch(new Request(origin + "/api/billing/checkout", { method: "POST", headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ organizationId: "smoke-org", acceptLegal: true }) }), env);
  }
  const first = await checkout(), a = await first.json();
  assert.equal(first.status, 200, a.error || "checkout failed");
  assert.ok(a.checkoutUrl?.startsWith("https://"));
  const second = await checkout(), b = await second.json();
  assert.equal(second.status, 200);
  assert.equal(a.checkoutUrl, b.checkoutUrl);
  const count = await env.APP.prepare("SELECT COUNT(*) AS n FROM abacate_subscription WHERE organization_id='smoke-org'").first();
  assert.equal(count.n, 1);
  if (process.argv.includes("--wait")) {
    console.log("SANDBOX_CHECKOUT=" + a.checkoutUrl);
    const deadline = Date.now() + 600000;
    let active = false;
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10000));
      const response = await worker.fetch(new Request(origin + "/api/billing/reconcile", { method: "POST", headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ organizationId: "smoke-org" }) }), env);
      const row = await env.APP.prepare("SELECT status,provider_subscription_id,period_end FROM abacate_subscription WHERE organization_id='smoke-org'").first();
      if (row?.status === "active" && row.provider_subscription_id && row.period_end) { active = true; break; }
      if (!response.ok) console.log("Reconciliation HTTP " + response.status);
    }
    assert.ok(active, "Sandbox payment not confirmed before timeout.");
    console.log("Sandbox payment reconciled in local D1.");
    const cancel = await worker.fetch(new Request(origin + "/api/billing/cancel", { method: "POST", headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ organizationId: "smoke-org" }) }), env);
    assert.equal(cancel.status, 200, "Sandbox cancellation not confirmed.");
    const final = await env.APP.prepare("SELECT status FROM abacate_subscription WHERE organization_id='smoke-org'").first();
    assert.equal(final.status, "cancelled");
    console.log("Sandbox subscription cancelled and local state confirmed.");
  }
  console.log("Sandbox real: checkout criado pelo Worker; repetição reutilizou o mesmo checkout; D1 contém um registro.");
} finally {
  if (process.argv.includes("--cleanup")) {
    try { await cleanupOwnCheckout(); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  }
  if (proxy) await proxy.dispose();
  if (dirname(resolve(root)) === resolve(tmpdir())) await rm(root, { recursive: true, force: true });
}
