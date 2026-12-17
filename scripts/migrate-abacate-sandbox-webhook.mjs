import { randomBytes, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const key = process.env.ABACATEPAY_API_KEY_SANDBOX;
if (!key?.startsWith("abc_dev_") || !process.argv.includes("--apply")) {
  console.error("Exige chave sandbox e a opção --apply.");
  process.exit(1);
}
const oldEndpoint = "https://kitvolupai.volup-gerencia.workers.dev/api/webhooks/abacatepay";
const endpoint = "https://kit.volupai.com/api/webhooks/abacatepay";
const events = ["subscription.completed", "subscription.trial_started", "subscription.renewed",
  "subscription.payment_failed", "subscription.plan_changed", "subscription.cancelled"];
async function api(path, body) {
  const response = await fetch("https://api.abacatepay.com/v2" + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + key, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || result.success === false || result.error) throw new Error("AbacatePay: HTTP " + response.status);
  return result.data;
}
function matches(hook, target) {
  try {
    const url = new URL(hook.endpoint);
    return hook.devMode === true && url.origin + url.pathname === target;
  } catch { return false; }
}
let created;
try {
  const hooks = await api("/webhooks/list");
  if (!Array.isArray(hooks)) throw new Error("Lista de webhooks inválida.");
  const old = hooks.filter(h => matches(h, oldEndpoint) && h.name === "Kit Comercial Volup AI");
  const orphanId = process.argv.find(arg => arg.startsWith("--replace-orphan="))?.split("=")[1];
  const orphan = orphanId && hooks.find(h => h.id === orphanId && matches(h, endpoint) && h.name === "Kit Comercial Volup AI");
  if (old.length !== 1 || (orphanId && !orphan) || hooks.some(h => matches(h, endpoint) && h.id !== orphan?.id)) {
    throw new Error("Origem ambígua ou destino já registrado. Revise os webhooks antes de continuar.");
  }
  const secret = randomBytes(32).toString("hex");
  const hook = await api("/webhooks/create", { name: "Kit Comercial Volup AI", endpoint, secret, events });
  if (!hook?.id || !matches(hook, endpoint)) throw new Error("Criação não confirmada.");
  created = hook.id;
  console.log("Novo webhook criado:", created);
  const command = spawnSync(process.execPath, [resolve("node_modules/wrangler/bin/wrangler.js"), "secret", "put", "ABACATEPAY_WEBHOOK_SECRET_SANDBOX"], {
    input: secret, encoding: "utf8", timeout: 120000, env: { ...process.env, WRANGLER_HIDE_BANNER: "true" },
  });
  if (command.status !== 0) throw new Error("Não foi possível confirmar a atualização do segredo no Worker.");
  // Use an unsupported event so this authentication probe cannot change billing.
  const source = readFileSync("billing.mjs", "utf8");
  const publicKey = source.match(/encoder\.encode\("([A-Za-z0-9]+)"\), \{ name: "HMAC"/)?.[1];
  if (!publicKey) throw new Error("Chave pública de verificação não encontrada.");
  const body = JSON.stringify({ apiVersion: 2, id: "audit_" + randomBytes(12).toString("hex"), event: "audit.healthcheck", devMode: true, data: {} });
  const signature = createHmac("sha256", publicKey).update(body).digest("base64");
  let probe;
  for (let attempt = 0; attempt < 12; attempt++) {
    probe = await fetch(endpoint, { method: "POST", headers: {
      "Content-Type": "application/json", "X-Webhook-Secret": secret, "X-Webhook-Signature": signature,
    }, body, signal: AbortSignal.timeout(20000) });
    if (probe.ok) break;
    if (probe.status !== 401 && probe.status !== 503) break;
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  if (!probe?.ok) throw new Error("Verificação do novo endpoint falhou: HTTP " + probe?.status + " " + (await probe?.text()).slice(0, 200));
  const updated = await api("/webhooks/list");
  if (!updated.some(h => h.id === created && matches(h, endpoint))) throw new Error("Novo webhook não localizado.");
  await api("/webhooks/delete?id=" + encodeURIComponent(old[0].id), {});
  if (orphan) await api("/webhooks/delete?id=" + encodeURIComponent(orphan.id), {});
  console.log("Webhook sandbox migrado e endpoint autenticado. Webhook anterior removido:", old[0].id);
} catch (error) {
  console.error(error.message);
  if (created) console.error("Webhook novo mantido para recuperação:", created, "Confira o segredo e o endpoint antes de remover qualquer webhook.");
  process.exitCode = 1;
}
