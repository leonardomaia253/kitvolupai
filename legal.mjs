import { createAuth, verifiedSession } from "./auth.mjs";
import { readBoundedText } from "./request-body.mjs";

export const TERMS_VERSION = "2026-12-12.1";
export const PRIVACY_VERSION = "2026-12-17";

export async function hasCurrentLegalAcceptance(env, userId) {
  const row = await env.APP.prepare(
    "SELECT 1 AS accepted FROM legal_acceptance WHERE user_id=? AND terms_version=? AND privacy_version=? LIMIT 1",
  ).bind(userId, TERMS_VERSION, PRIVACY_VERSION).first();
  return Boolean(row?.accepted);
}

export async function recordCurrentLegalAcceptance(env, userId) {
  const acceptedAt = new Date().toISOString();
  await env.APP.prepare(
    "INSERT OR IGNORE INTO legal_acceptance (user_id,terms_version,privacy_version,accepted_at) VALUES (?,?,?,?)",
  ).bind(userId, TERMS_VERSION, PRIVACY_VERSION, acceptedAt).run();
  return acceptedAt;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Vary": "Cookie" } });
}

export async function acceptCurrentLegal(request, env, url) {
  if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
  if (!env.APP || !env.AUTH_SECRET) return json({ error: "Contas ainda não estão configuradas." }, 503);
  if (request.headers.get("Sec-Fetch-Site")?.toLowerCase() === "cross-site") return json({ error: "Origem da requisição inválida." }, 403);
  const origin = request.headers.get("Origin");
  if (origin) { try { if (new URL(origin).origin !== url.origin) return json({ error: "Origem da requisição inválida." }, 403); } catch { return json({ error: "Origem da requisição inválida." }, 403); } }
  if (request.headers.get("Content-Type") !== "application/json") return json({ error: "Envie JSON com Content-Type application/json." }, 415);
  let input;
  try {
    const raw = await readBoundedText(request, 1024);
    input = JSON.parse(raw);
    if (!input || Array.isArray(input) || typeof input !== "object" || Object.keys(input).length !== 1 || input.accept !== true) throw new Error();
  } catch (error) {
    if (error?.code === "body_too_large") return json({ error: "Requisição muito grande." }, 413);
    return json({ error: "Confirme os Termos e a Política antes de continuar." }, 400);
  }
  let current;
  try { current = await verifiedSession(createAuth(env, request), env, request.headers); } catch { /* missing session */ }
  if (!current?.user?.id) return json({ error: "Entre na sua conta para registrar o aceite." }, 401);
  try { await recordCurrentLegalAcceptance(env, current.user.id); }
  catch { return json({ error: "Não foi possível registrar o aceite. Tente novamente." }, 503); }
  return json({ accepted: true, termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION });
}
