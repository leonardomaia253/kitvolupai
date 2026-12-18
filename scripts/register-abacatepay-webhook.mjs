const mode = process.env.ABACATEPAY_MODE === "sandbox" ? "sandbox" : "production";
const apiKey = mode === "sandbox" ? process.env.ABACATEPAY_API_KEY_SANDBOX : process.env.ABACATEPAY_API_KEY;
const webhookSecret = mode === "sandbox" ? process.env.ABACATEPAY_WEBHOOK_SECRET_SANDBOX : process.env.ABACATEPAY_WEBHOOK_SECRET;
const origin = new URL(process.env.APP_ORIGIN || "https://kit.volupai.com");
const endpoint = `${origin.origin}/api/webhooks/abacatepay`;

if (!apiKey || !webhookSecret) {
  console.error(`Defina as credenciais AbacatePay de ${mode} no ambiente.`);
  process.exit(1);
}
if (origin.protocol !== "https:" || !["kit.volupai.com", "kitvolupai.volup-gerencia.workers.dev"].includes(origin.hostname) || origin.port || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
  console.error("APP_ORIGIN deve ser a origem HTTPS autorizada do Kit.");
  process.exit(1);
}
if (webhookSecret.length < 32) {
  console.error("ABACATEPAY_WEBHOOK_SECRET deve ter pelo menos 32 caracteres.");
  process.exit(1);
}

const response = await fetch("https://api.abacatepay.com/v2/webhooks/create", {
  method: "POST",
  headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    name: "Kit Comercial Volup AI",
    endpoint,
    secret: webhookSecret,
    events: [
      "subscription.completed",
      "subscription.trial_started",
      "subscription.renewed",
      "subscription.payment_failed",
      "subscription.plan_changed",
      "subscription.cancelled",
      "transparent.completed",
      "transparent.refunded",
      "transparent.disputed",
      "transparent.lost",
    ],
  }),
  signal: AbortSignal.timeout(15000),
});
const raw = await response.text();
let result;
try { result = JSON.parse(raw); } catch { result = null; }
if (!response.ok || !result || result.success === false || result.error) {
  console.error(`Não foi possível registrar o webhook (HTTP ${response.status}). Confira a resposta e as configurações na AbacatePay.`);
  process.exit(1);
}
console.log(`Webhook AbacatePay registrado para ${endpoint}.`);
