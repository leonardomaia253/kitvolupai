import { findEntitlement } from './entitlements.mjs';
import { getBillingMode } from './billing.mjs';
import { TOOL_LIMITS } from './pricing-catalog.mjs';

const fail = (message, status) => Object.assign(new Error(message), { status });

export async function saveProposal(env, userId, organizationId, requestKey, proposal) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestKey)) throw fail('Identificador de salvamento inválido.', 400);
  const mode = await getBillingMode(env);
  const now = new Date(), timestamp = now.toISOString();
  const entitlement = await findEntitlement(env, organizationId, mode, timestamp);
  const devMode = entitlement?.dev_mode ?? 0;
  const start = entitlement?.current_period_start || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const limit = TOOL_LIMITS.proposal[entitlement ? 1 : 0];
  const { number, date, ...content } = proposal;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(content))));
  const hash = [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const usageId = crypto.randomUUID(), id = crypto.randomUUID(), ledgerKey = `saved-proposal:${requestKey}`;
  // D1 batches execute transactionally. Only this request's new ledger row can create a proposal.
  await env.APP.batch([
    env.APP.prepare(`INSERT OR IGNORE INTO usage_ledger (id,organization_id,user_id,feature,units,idempotency_key,created_at,dev_mode)
      SELECT ?,?,?,'tool:proposal',1,?,?,? WHERE
      (SELECT COUNT(*) FROM saved_proposal WHERE organization_id=?) < 1000 AND
      COALESCE((SELECT SUM(units) FROM usage_ledger WHERE organization_id=? AND feature='tool:proposal' AND dev_mode=? AND created_at>=?),0) < ?`)
      .bind(usageId, organizationId, userId, ledgerKey, timestamp, devMode, organizationId, organizationId, devMode, start, limit),
    env.APP.prepare(`INSERT INTO saved_proposal (id,organization_id,created_by,request_key,content_hash,content_json,created_at)
      SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM usage_ledger WHERE id=?)`)
      .bind(id, organizationId, userId, requestKey, hash, JSON.stringify(proposal), timestamp, usageId),
  ]);
  const saved = await env.APP.prepare('SELECT id,content_hash,content_json FROM saved_proposal WHERE organization_id=? AND request_key=?')
    .bind(organizationId, requestKey).first();
  if (!saved) throw fail('A cota de propostas ou o limite de 1.000 propostas salvas foi atingido.', 429);
  if (saved.content_hash !== hash) throw fail('Este identificador já foi usado para outra proposta.', 409);
  return { id: saved.id, proposal: JSON.parse(saved.content_json) };
}

export async function savedProposalApi(request, env, url, authorize, render, htmlHeaders) {
  const organizationId = url.searchParams.get('organizationId') || '';
  const access = await authorize(request, organizationId);
  if (access instanceof Response) return access;
  const match = url.pathname.match(/^\/api\/proposals(?:\/([0-9a-f-]{36}))?$/i);
  if (!match) return Response.json({ error: 'Proposta inválida.' }, { status: 404 });
  const id = match[1];
  const headers = { 'Cache-Control': 'no-store', 'Vary': 'Cookie' };
  if (request.method === 'GET' && !id) {
    const offset = Number(url.searchParams.get('offset') || 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000) return Response.json({ error: 'Página inválida.' }, { status: 400, headers });
    const exporting = url.searchParams.get('export') === '1';
    const { results } = await env.APP.prepare(`SELECT id,created_at AS createdAt,json_extract(content_json,'$.title') AS title,json_extract(content_json,'$.client') AS client${exporting ? ',content_json' : ''} FROM saved_proposal WHERE organization_id=? ORDER BY created_at DESC,id DESC LIMIT 101 OFFSET ?`)
      .bind(organizationId, offset).all();
    const proposals = results.slice(0, 100).map(row => {
      if (!exporting) return row;
      const { content_json, ...metadata } = row;
      return { ...metadata, content: JSON.parse(content_json) };
    });
    const canDelete=String(access?.role||'').split(',').some(r=>['owner','admin'].includes(r.trim()));
    return Response.json({ proposals,canDelete, nextOffset: results.length > 100 ? offset + 100 : null }, { headers });
  }
  if (id && request.method === 'GET') {
    const row = await env.APP.prepare('SELECT content_json FROM saved_proposal WHERE organization_id=? AND id=?').bind(organizationId, id).first();
    if (!row) return Response.json({ error: 'Proposta não encontrada.' }, { status: 404, headers });
    return new Response(render(JSON.parse(row.content_json)), { headers: { ...htmlHeaders, ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
  }
  if (id && request.method === 'DELETE') {
    if(!String(access?.role||'').split(',').some(r=>['owner','admin'].includes(r.trim())))
      return Response.json({error:'Somente administradores podem excluir propostas.'},{status:403,headers});
    const result = await env.APP.prepare('DELETE FROM saved_proposal WHERE organization_id=? AND id=?').bind(organizationId, id).run();
    return Response.json({ deleted: Boolean(result.meta?.changes) }, { headers });
  }
  return Response.json({ error: 'Método não permitido.' }, { status: 405, headers });
}
