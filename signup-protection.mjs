export function signupConfigured(env) {
  return Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY && env.EMAIL && env.AUTH_EMAIL_FROM && env.ACCOUNT_EMAIL_ENABLED === "true");
}

export async function verifySignup(request, env, expectedHostname, fetcher = fetch) {
  if (!signupConfigured(env)) return false;
  const token = request.headers.get("X-Turnstile-Token");
  if (!token || token.length > 2048) return false;
  try {
    const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token });
    const ip = request.headers.get("CF-Connecting-IP");
    if (ip) body.set("remoteip", ip);
    const response = await fetcher("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", body, signal: AbortSignal.timeout(8000), redirect: "error",
    });
    if (!response.ok) return false;
    const result = await response.json();
    return result.success === true && result.action === "signup" && result.hostname === expectedHostname;
  } catch { return false; }
}
