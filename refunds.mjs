import { createAuth, verifiedSession } from "./auth.mjs";
import { abacateRefundCheckout } from "./billing.mjs";
import { readBoundedText } from "./request-body.mjs";
import { reconcileTransparentRefund } from './transparent-refunds.mjs';

const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Cookie" } });
function equal(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}
export async function refundPayment(request, env, url) {
  if (request.method !== "POST") return reply({ error: "Método inválido." }, 405);
  if (!env.APP || !env.AUTH_SECRET || !env.PLATFORM_ADMIN_EMAIL || !env.PLATFORM_ADMIN_TOKEN) return reply({ error: "Operação indisponível." }, 503);
  if (request.headers.get("Origin") !== url.origin || request.headers.get("Sec-Fetch-Site") === "cross-site") return reply({ error: "Origem inválida." }, 403);
  let session;
  try { session = await verifiedSession(createAuth(env, request), env, request.headers); } catch { /* unsigned */ }
  if (!session?.user?.emailVerified || session.user.email?.toLowerCase() !== env.PLATFORM_ADMIN_EMAIL.toLowerCase() ||
      !equal(request.headers.get("X-Platform-Admin-Token") || "", env.PLATFORM_ADMIN_TOKEN)) return reply({ error: "Acesso negado." }, 403);
  let input;
  try { input = JSON.parse(await readBoundedText(request, 2048)); } catch { return reply({ error: "Solicitação inválida." }, 400); }
  const { provider, mode, organizationId, paymentId, reason, confirmation } = input || {};
  if (provider !== "abacatepay" || !["sandbox", "production"].includes(mode) ||
      typeof organizationId !== "string" || organizationId.length > 128 || typeof paymentId !== "string" ||
      !/^(ch_|bill_|char_|pix_char_|card_)[A-Za-z0-9]+$/.test(paymentId) ||
      typeof reason !== "string" || reason.trim().length < 5 || reason.length > 500 || confirmation !== `ESTORNAR ${paymentId}`) {
    return reply({ error: "Dados ou confirmação inválidos." }, 400);
  }
  const dev = mode === "sandbox" ? 1 : 0;
  if (/^card_/.test(paymentId)) {
    const owned=await env.APP.prepare(`SELECT id FROM transparent_billing_operation WHERE organization_id=? AND dev_mode=?
      AND provider_charge_id=? AND status='approved'`).bind(organizationId,dev,paymentId).first();
    if(!owned) return reply({error:'Pagamento não localizado nesta organização.'},404);
    const now=new Date().toISOString();
    const inserted=await env.APP.prepare(`INSERT OR IGNORE INTO financial_refund
      (provider,dev_mode,payment_id,organization_id,operation_id,status,reason,updated_at)
      VALUES ('abacatepay',?,?,?,?,'requested',?,?)`)
      .bind(dev,paymentId,organizationId,crypto.randomUUID(),reason.trim(),now).run();
    const operation=await env.APP.prepare("SELECT * FROM financial_refund WHERE provider='abacatepay' AND dev_mode=? AND payment_id=?")
      .bind(dev,paymentId).first();
    if(!operation || operation.organization_id!==organizationId) return reply({error:'Pagamento associado a outra organização.'},409);
    if(operation.status==='succeeded') return reply({status:'succeeded'});
    try {
      const status=await reconcileTransparentRefund(env,operation,Boolean(inserted.meta?.changes) || operation.status==='requested');
      if(status==='succeeded') await env.APP.prepare("UPDATE financial_refund SET status='succeeded',updated_at=? WHERE operation_id=? AND status!='succeeded'")
        .bind(new Date().toISOString(),operation.operation_id).run();
      return reply({status},status==='succeeded'?200:202);
    } catch { return reply({error:'Estorno em conciliação. Confira o provedor antes de tentar novamente.'},503); }
  }
  const row = provider === "abacatepay"
    ? await env.APP.prepare("SELECT external_id AS reference FROM abacate_subscription WHERE organization_id=? AND dev_mode=? AND checkout_id=? LIMIT 1").bind(organizationId, dev, paymentId).first()
    : null;
  if (provider === "abacatepay" && !row?.reference) return reply({ error: "Pagamento não localizado nesta organização." }, 404);
  let operation = await env.APP.prepare("SELECT * FROM financial_refund WHERE provider=? AND dev_mode=? AND payment_id=?").bind(provider, dev, paymentId).first();
  if (operation && operation.organization_id !== organizationId) return reply({ error: "Pagamento associado a outra organização." }, 409);
  if (operation?.status === "succeeded") return reply({ status: "succeeded" });
  const operationId = operation?.operation_id || crypto.randomUUID();
  const inspect = async execute => ({ status: await abacateRefundCheckout(env, mode, paymentId, row.reference, reason.trim(), execute) });
  try {
    // Verify ownership with the provider before reserving or issuing a refund.
    const observed = await inspect(false);
    let owner = false;
    if (!operation) {
      const inserted = await env.APP.prepare("INSERT OR IGNORE INTO financial_refund (provider,dev_mode,payment_id,organization_id,operation_id,status,reason,updated_at) VALUES (?,?,?,?,?,'requested',?,?)")
        .bind(provider, dev, paymentId, organizationId, operationId, reason.trim(), new Date().toISOString()).run();
      owner = Boolean(inserted.meta?.changes);
      if (!owner) return reply({ status: "pending", message: "Operação já registrada. Consulte novamente." }, 202);
    }
    if (observed.status === "manual_required") {
      await env.APP.prepare("UPDATE financial_refund SET status='pending',updated_at=? WHERE provider=? AND dev_mode=? AND payment_id=?")
        .bind(new Date().toISOString(), provider, dev, paymentId).run();
      return reply({ status: "manual_required", message: "Faça o estorno da assinatura no painel da AbacatePay e consulte novamente para conciliar." }, 202);
    }
    const result = observed.status === "succeeded" || observed.status === "failed" || observed.status === "pending" ? observed : owner ? await inspect(true) : observed;
    await env.APP.prepare("UPDATE financial_refund SET status=?,provider_refund_id=COALESCE(?,provider_refund_id),updated_at=? WHERE provider=? AND dev_mode=? AND payment_id=?")
      .bind(result.status, result.id || null, new Date().toISOString(), provider, dev, paymentId).run();
    return reply({ status: result.status }, result.status === "succeeded" ? 200 : 202);
  } catch {
    if (!operation) await env.APP.prepare("UPDATE financial_refund SET status='unknown',updated_at=? WHERE provider=? AND dev_mode=? AND payment_id=? AND operation_id=?")
      .bind(new Date().toISOString(), provider, dev, paymentId, operationId).run().catch(() => {});
    return reply({ error: "Não foi possível confirmar o estorno. Verifique no provedor antes de qualquer nova operação." }, 503);
  }
}
