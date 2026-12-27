import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { getPlatformProxy } from "wrangler";
import { createAuth } from "../auth.mjs";
import { aiFeature } from "../ai.mjs";
import { evaluationCases, evaluateResult } from '../ai-evaluation.mjs';

if (!process.argv.includes("--live")) {
  console.error("Use --live para executar duas inferências reais no Workers AI.");
  process.exit(1);
}
// Only AI is remote. D1 is local, isolated, and removed after the test.
const root = await mkdtemp(join(tmpdir(), "kit-ai-smoke-"));
let proxy;
try {
  execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "migrations", "apply", "kitvolupai-app", "--local", "--persist-to", root], { stdio: "pipe", env: { ...process.env, CI: "true" } });
  execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "migrations", "apply", "kitvolupai-links", "--local", "--persist-to", root], { stdio: "pipe", env: { ...process.env, CI: "true" } });
  proxy = await getPlatformProxy({ configPath: resolve("wrangler.jsonc"), persist: { path: join(root, "v3") }, remoteBindings: true, envFiles: [] });
  const env = { ...proxy.env, AUTH_SECRET: "local-ai-smoke-secret-32-characters", ACCOUNT_EMAIL_ENABLED: "false", ABACATEPAY_API_KEY_SANDBOX: "abc_dev_local", ABACATEPAY_WEBHOOK_SECRET_SANDBOX: "local", ABACATEPAY_PRO_PRODUCT_ID_SANDBOX: "local" };
  const auth = createAuth(env), db = env.APP;
  const signup = await auth.api.signUpEmail({ body: { name: "Teste local", email: "ai-smoke@example.test", password: "local-test-password-123" }, asResponse: true });
  assert.equal(signup.status, 200);
  const { user } = await signup.json();
  const cookie = signup.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
  assert.ok(cookie);
  const now = new Date(), start = new Date(now.getTime() - 86400000).toISOString(), end = new Date(now.getTime() + 86400000).toISOString();
  await db.batch([
    db.prepare("UPDATE user SET emailVerified=1 WHERE id=?").bind(user.id),
    db.prepare("INSERT INTO organization (id,name,slug,createdAt) VALUES ('ai-org','Teste','ai-org',?)").bind(now.toISOString()),
    db.prepare("INSERT INTO member (id,organizationId,userId,role,createdAt) VALUES ('ai-member','ai-org',?,'owner',?)").bind(user.id, now.toISOString()),
    db.prepare("INSERT INTO abacate_subscription (id,organization_id,external_id,status,dev_mode,current_period_start,period_end,created_at,updated_at) VALUES ('ai-sub','ai-org','ai-ext','active',1,?,?,?,?)").bind(start, end, start, start),
    db.prepare("UPDATE platform_setting SET value='sandbox' WHERE id='billing_mode'"),
  ]);
  for (const fixture of evaluationCases) {
    const { feature, input } = fixture;
    const url = new URL("https://kit.volupai.com/api/ai/" + feature);
    const request = new Request(url, { method: "POST", headers: { Cookie: cookie, Origin: url.origin, "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.1" }, body: JSON.stringify({ organizationId: "ai-org", ...input }) });
    const started = Date.now();
    const response = await aiFeature(request, env, url, feature), data = await response.json();
    assert.equal(response.status, 200, `${feature}: ${data.code || response.status}`);
    assert.ok(data.result);
    const evaluation = evaluateResult(data.result, fixture);
    assert.equal(evaluation.passed, true, `${feature}: ${JSON.stringify(evaluation)}`);
    console.log(JSON.stringify({ feature, evaluation:'passed', latencyMs:Date.now()-started, remaining:data.remaining }));
  }
} finally {
  if (proxy) await proxy.dispose();
  if (dirname(resolve(root)) === resolve(tmpdir())) await rm(root, { recursive: true, force: true });
}
