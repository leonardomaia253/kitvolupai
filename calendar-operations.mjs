const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const encode = new TextEncoder();
async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", encode.encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

// A stable provider identifier also covers a lost response after the provider
// accepted the request. Store only a hash of the event content.
export async function calendarOperation(env, input, send) {
  const { organizationId, provider, operationId, userId, connectionAt, payload } = input;
  if (!UUID.test(operationId || "")) return { error: "Identificador da operação inválido.", status: 400 };
  const hash = await digest(JSON.stringify(payload));
  const providerId = await digest(JSON.stringify([organizationId, provider, operationId]));
  const now = new Date().toISOString();
  await env.APP.prepare("INSERT OR IGNORE INTO calendar_operation (organization_id,provider,operation_id,user_id,payload_hash,connection_at,status,created_at,updated_at) VALUES (?,?,?,?,?,?,'unknown',?,?)")
    .bind(organizationId, provider, operationId, userId, hash, connectionAt, now, now).run();
  const read = () => env.APP.prepare("SELECT * FROM calendar_operation WHERE organization_id=? AND provider=? AND operation_id=?").bind(organizationId, provider, operationId).first();
  const row = await read();
  if (!row || row.user_id !== userId || row.payload_hash !== hash || row.connection_at !== connectionAt) {
    return { error: "Esta operação pertence a outro evento ou conexão. Confira o calendário antes de criar outra.", status: 409 };
  }
  if (row.status === "succeeded") return { id: row.event_id, url: row.event_url || "", created: true };
  const lease = crypto.randomUUID(), time = Date.now();
  const claim = await env.APP.prepare("UPDATE calendar_operation SET status='creating',lease_id=?,lease_until=?,updated_at=? WHERE organization_id=? AND provider=? AND operation_id=? AND status!='succeeded' AND (lease_until IS NULL OR lease_until<?)")
    .bind(lease, time + 90000, now, organizationId, provider, operationId, time).run();
  if (!claim.meta?.changes) return { error: "O evento ainda está sendo processado. Tente novamente com a mesma operação.", status: 409 };
  try {
    const quotaKey = `calendar-event:${provider}:${operationId}`;
    const { devMode, periodStart, limit } = input.quota;
    await env.APP.prepare("INSERT OR IGNORE INTO usage_ledger (id,organization_id,user_id,feature,units,idempotency_key,created_at,dev_mode) SELECT ?,?,?,'tool:calendar',1,?,?,? WHERE COALESCE((SELECT SUM(units) FROM usage_ledger WHERE organization_id=? AND feature='tool:calendar' AND dev_mode=? AND created_at>=?),0)<?")
      .bind(crypto.randomUUID(), organizationId, userId, quotaKey, now, devMode, organizationId, devMode, periodStart, limit).run();
    const reserved = await env.APP.prepare("SELECT id FROM usage_ledger WHERE organization_id=? AND idempotency_key=?").bind(organizationId, quotaKey).first();
    if (!reserved) {
      await env.APP.prepare("UPDATE calendar_operation SET status='unknown',lease_id=NULL,lease_until=NULL WHERE organization_id=? AND provider=? AND operation_id=? AND lease_id=?")
        .bind(organizationId, provider, operationId, lease).run();
      return { error: "A cota de calendário deste ciclo foi atingida.", status: 429 };
    }
    const result = await send(providerId, hash);
    if (!result?.id) throw new Error("calendar_result_unknown");
    const url = typeof result.url === "string" && result.url.startsWith("https://") ? result.url.slice(0, 2000) : "";
    const saved = await env.APP.prepare("UPDATE calendar_operation SET status='succeeded',event_id=?,event_url=?,lease_id=NULL,lease_until=NULL,updated_at=? WHERE organization_id=? AND provider=? AND operation_id=? AND lease_id=?")
      .bind(String(result.id).slice(0, 1024), url, new Date().toISOString(), organizationId, provider, operationId, lease).run();
    if (!saved.meta?.changes) return { error: "Confirme o resultado no calendário antes de continuar.", status: 409 };
    return { id: String(result.id).slice(0, 1024), url, created: true };
  } catch {
    await env.APP.prepare("UPDATE calendar_operation SET status='unknown',lease_id=NULL,lease_until=NULL,updated_at=? WHERE organization_id=? AND provider=? AND operation_id=? AND lease_id=?")
      .bind(new Date().toISOString(), organizationId, provider, operationId, lease).run();
    return { error: "Não foi possível confirmar o evento. Tente novamente para consultar a mesma operação.", status: 503 };
  }
}
