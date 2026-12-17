const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
export async function qualificationHash(provider, dealId, score, need, nextStep) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([provider, dealId, score, need, nextStep]))));
}

// An uncertain response is never retried automatically. The provider may have
// accepted the note before the connection failed.
export async function exportQualification({ db, organizationId, provider, connectionAt, userId, quota, input, send }) {
  const { dealId, score, need, nextStep } = input;
  if (!['hubspot','pipedrive'].includes(provider) || !/^\d{1,20}$/.test(String(dealId)) ||
      (provider === 'pipedrive' && !Number.isSafeInteger(Number(dealId))) ||
      !Number.isInteger(score) || score < 0 || score > 100 ||
      typeof need !== 'string' || need.length > 400 ||
      typeof nextStep !== 'string' || !nextStep.trim() || nextStep.length > 500) {
    return { status: 400, error: 'Dados de qualificação inválidos.' };
  }
  const hash = await qualificationHash(provider, String(dealId), score, need, nextStep);
  const key = [organizationId, provider, connectionAt, hash];
  const now = new Date().toISOString();
  const claim = await db.prepare("INSERT OR IGNORE INTO crm_qualification_export (organization_id,provider,connection_at,payload_hash,status,created_at,updated_at) VALUES (?,?,?,?,'sending',?,?)").bind(...key, now, now).run();
  if (!claim.meta?.changes) {
    const row = await db.prepare('SELECT status,note_id FROM crm_qualification_export WHERE organization_id=? AND provider=? AND connection_at=? AND payload_hash=?').bind(...key).first();
    if (row?.status === 'succeeded') return { status: 200, noteId: row.note_id, replay: true };
    const retry = row?.status === 'failed' && await db.prepare("UPDATE crm_qualification_export SET status='sending',updated_at=? WHERE organization_id=? AND provider=? AND connection_at=? AND payload_hash=? AND status='failed'").bind(now, ...key).run();
    if (!retry?.meta?.changes) return { status: 409, error: 'Envio anterior em andamento ou sem confirmação. Confira o CRM antes de criar outra nota.' };
  }
  const update = async (status, noteId = null) => db.prepare('UPDATE crm_qualification_export SET status=?,note_id=?,updated_at=? WHERE organization_id=? AND provider=? AND connection_at=? AND payload_hash=?').bind(status, noteId, new Date().toISOString(), ...key).run();
  // The server reserves the shared CRM quota before contacting the provider.
  // Replays and retries of this exact operation reuse the same ledger entry.
  const quotaKey = `crm-note:${provider}:${connectionAt}:${hash}`;
  try {
    if (!quota || !userId) throw new Error('quota_unavailable');
    await db.prepare("INSERT OR IGNORE INTO usage_ledger (id,organization_id,user_id,feature,units,idempotency_key,created_at,dev_mode) SELECT ?,?,?,'tool:crm',1,?,?,? WHERE COALESCE((SELECT SUM(units) FROM usage_ledger WHERE organization_id=? AND feature='tool:crm' AND dev_mode=? AND created_at>=?),0)<?")
      .bind(crypto.randomUUID(), organizationId, userId, quotaKey, now, quota.devMode, organizationId, quota.devMode, quota.periodStart, quota.limit).run();
    const reserved = await db.prepare('SELECT id FROM usage_ledger WHERE organization_id=? AND idempotency_key=?').bind(organizationId, quotaKey).first();
    if (!reserved) { await update('failed'); return { status: 429, error: 'A cota de CRM deste ciclo foi atingida.' }; }
  } catch {
    await update('failed');
    return { status: 503, error: 'Não foi possível reservar a cota de CRM.' };
  }
  const marker = 'Kit Volup AI · referência ' + hash.slice(0, 20);
  const body = ['Qualificação comercial: ' + score + '/100', need && 'Necessidade: ' + need, 'Próximo passo: ' + nextStep, marker].filter(Boolean).map(escapeHtml).join('<br>');
  const endpoint = provider === 'hubspot' ? 'https://api.hubapi.com/crm/v3/objects/notes' : 'https://api.pipedrive.com/api/v1/notes';
  const payload = provider === 'hubspot'
    ? { properties: { hs_timestamp: now, hs_note_body: body }, associations: [{ to: { id: String(dealId) }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 214 }] }] }
    : { deal_id: Number(dealId), content: body };
  try {
    const response = await send(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!response) { await update('failed'); return { status: 409, error: 'Conecte o CRM primeiro.' }; }
    if (!response.ok) {
      // Only a definite client rejection can be considered unsent.
      await update([400, 401, 403, 404, 422].includes(response.status) ? 'failed' : 'unknown');
      return { status: 502, error: 'O CRM recusou ou não confirmou o envio. Confira a conexão e o registro.' };
    }
    const result = await response.json();
    const id = String(provider === 'hubspot' ? result.id || '' : result.data?.id || '');
    if (!id || result.success === false) { await update('unknown'); return { status: 502, error: 'O CRM não confirmou a nota. Confira o negócio antes de reenviar.' }; }
    await update('succeeded', id);
    return { status: 200, noteId: id };
  } catch {
    await update('unknown');
    return { status: 502, error: 'O CRM não confirmou a nota. Confira o negócio antes de reenviar.' };
  }
}
