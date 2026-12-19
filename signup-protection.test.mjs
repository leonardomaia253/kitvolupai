import test from "node:test";
import assert from "node:assert/strict";
import { signupConfigured, verifySignup } from "./signup-protection.mjs";

const env = { TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret", EMAIL: {}, AUTH_EMAIL_FROM: "contato@volupai.com", ACCOUNT_EMAIL_ENABLED: "true" };
const request = token => new Request("https://kit.volupai.com/api/auth/sign-up/email", { headers: token ? { "X-Turnstile-Token": token } : {} });
test("signup requires email and both Turnstile keys", () => {
  assert.equal(signupConfigured(env), true);
  for (const key of Object.keys(env)) assert.equal(signupConfigured({ ...env, [key]: null }), false, key);
});
test("signup verifies action and hostname server-side and fails closed", async () => {
  let body;
  const verify = result => async (_, init) => { body = init.body; return Response.json(result); };
  assert.equal(await verifySignup(request("token"), env, "kit.volupai.com", verify({ success: true, action: "signup", hostname: "kit.volupai.com" })), true);
  assert.equal(body.get("secret"), "secret");
  assert.equal(body.get("response"), "token");
  for (const result of [{ success: false }, { success: true, action: "login", hostname: "kit.volupai.com" }, { success: true, action: "signup", hostname: "evil.test" }]) {
    assert.equal(await verifySignup(request("token"), env, "kit.volupai.com", verify(result)), false);
  }
  assert.equal(await verifySignup(request(), env, "kit.volupai.com", () => { throw Error(); }), false);
  assert.equal(await verifySignup(request("token"), env, "kit.volupai.com", () => { throw Error(); }), false);
});
