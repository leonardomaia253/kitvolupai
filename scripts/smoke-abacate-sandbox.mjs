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
try {
  execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "migrations", "apply", "kitvolupai-app", "--local", "--persist-to", root], { stdio: "pipe", env: { ...process.env, CI: "true" } });
  proxy = await getPlatformProxy({ configPath: resolve("wrangler.jsonc"), persist: { path: join(root, "v3") }, remoteBindings: false, envFiles: [] });
  const env = { ...proxy.env, AUTH_SECRET: "local-sandbox-smoke-secret-32-characters", ACCOUNT_EMAIL_ENABLED: "false",
    ABACATEPAY_API_KEY_SANDBOX: key, ABACATEPAY_WEBHOOK_SECRET_SANDBOX: "local-smoke-webhook-secret",
    ABACATEPAY_PRO_PRODUCT_ID_SANDBOX: "prod_cgxu2UE3424S3AzfkjHpRtCu" };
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
  console.log("Sandbox real: checkout criado pelo Worker; repetição reutilizou o mesmo checkout; D1 contém um registro.");
} finally {
  if (proxy) await proxy.dispose();
  if (dirname(resolve(root)) === resolve(tmpdir())) await rm(root, { recursive: true, force: true });
}
