import { readBoundedText } from './request-body.mjs';
import { validPricingPolicy } from './workspace-records.mjs';

const reply = (body,status=200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reviewer = role => String(role || '').split(',').some(r=>['owner','admin'].includes(r.trim()));

// Verify the current policy at issuance time, using server-calculated totals.
export async function verifyProposalPricing(env, org, userId, proposal, approvalId,reference=null) {
  const row=await env.APP.prepare("SELECT payload FROM commercial_record WHERE organization_id=? AND collection='pricing-policy' AND record_id='default' AND deleted=0").bind(org).first();
  let policy; try { policy=JSON.parse(row?.payload || 'null'); } catch {}
  if (!row) return;
  if (!validPricingPolicy('default',policy)) throw Object.assign(new Error('A política de preços da equipe precisa ser revisada.'),{status:409});
  if(policy.floor!==null){
    const net=proposal.subtotal*(1-proposal.discount/100);
    if(!Number.isFinite(proposal.cost)||proposal.cost<0||net<=0||((net-proposal.cost)/net)*100+1e-9<policy.floor)
      throw Object.assign(new Error('Informe o custo total e respeite a margem mínima da equipe.'),{status:409});
  }
  if (Math.round(proposal.discount*100)<=Math.round(policy.limit*100)) return;
  if (proposal.currency!=='BRL' || !uuid.test(approvalId || '')) throw Object.assign(new Error('Selecione uma aprovação de desconto válida para esta proposta em reais.'),{status:409});
  const approval=await env.APP.prepare("SELECT id FROM pricing_approval WHERE organization_id=? AND id=? AND requester_id=? AND status='approved' AND reference_cents=? AND discount_bps=? AND context=? AND (consumed_at IS NULL OR consumed_reference=?)")
    .bind(org,approvalId,userId,Math.round(proposal.subtotal*100),Math.round(proposal.discount*100),proposal.client,reference).first();
  if (!approval) throw Object.assign(new Error('A aprovação deve corresponder ao cliente, subtotal e desconto desta proposta.'),{status:409});
  proposal.pricingApprovalId=approval.id;
}
export async function consumePricingApproval(env,org,userId,proposal,reference){
 if(!proposal.pricingApprovalId)return;
 const r=await env.APP.prepare(`UPDATE pricing_approval SET consumed_at=?,consumed_reference=?
  WHERE organization_id=? AND id=? AND requester_id=? AND status='approved' AND
  (consumed_at IS NULL OR consumed_reference=?)`).bind(new Date().toISOString(),reference,org,proposal.pricingApprovalId,userId,reference).run();
 if(r.meta?.changes!==1)throw Object.assign(new Error('Esta aprovação já foi utilizada. Solicite uma nova.'),{status:409});
}

// Caller supplies a verified organization membership and user identity.
export async function pricingApprovals(request, env, url, member, userId) {
  const db=env.APP, org=member.id, canReview=reviewer(member.role);
  if (request.method==='GET' && url.pathname==='/api/pricing/approvals') {
    const rows=await db.prepare(`SELECT id,requester_id AS requesterId,
      COALESCE((SELECT name FROM user WHERE id=requester_id),requester_id) AS requesterName,
      COALESCE((SELECT name FROM user WHERE id=reviewer_id),reviewer_id) AS reviewerName,context,reference_cents AS referenceCents,
      discount_bps AS discountBps,limit_bps AS limitBps,reason,CASE WHEN consumed_at IS NOT NULL THEN 'consumed' ELSE status END AS status,created_at AS createdAt,
      reviewer_id AS reviewerId,decision_reason AS decisionReason,decided_at AS decidedAt
      FROM pricing_approval WHERE organization_id=? AND (?=1 OR requester_id=?)
      ORDER BY created_at DESC LIMIT 100`).bind(org,canReview?1:0,userId).all();
    return reply({canReview,userId,requests:rows.results || []});
  }
  if (request.method!=='POST') return reply({error:'Método não permitido.'},405);
  let body;
  try { body=JSON.parse(await readBoundedText(request,4096)); } catch { return reply({error:'Dados inválidos.'},400); }
  if (!body || typeof body!=='object' || Array.isArray(body)) return reply({error:'Dados inválidos.'},400);
  if (url.pathname==='/api/pricing/approvals') {
    const {requestKey,context,referenceCents,discountBps,reason}=body;
    if (!uuid.test(requestKey || '') || typeof context!=='string' || !context.trim() || context.length>160 ||
        !Number.isSafeInteger(referenceCents) || referenceCents<1 || referenceCents>100000000000000 ||
        !Number.isInteger(discountBps) || discountBps<1 || discountBps>10000 ||
        typeof reason!=='string' || !reason.trim() || reason.length>500) return reply({error:'Confira os valores e o motivo do pedido.'},400);
    const find=()=>db.prepare('SELECT * FROM pricing_approval WHERE organization_id=? AND request_key=?').bind(org,requestKey).first();
    const existing=await find();
    const matches=row=>row && row.requester_id===userId && row.context===context.trim() && row.reference_cents===referenceCents && row.discount_bps===discountBps && row.reason===reason.trim();
    if (existing) return matches(existing)?reply({id:existing.id,status:existing.status,replayed:true}):reply({error:'A chave já pertence a outro pedido.'},409);
    const policyRow=await db.prepare("SELECT payload FROM commercial_record WHERE organization_id=? AND collection='pricing-policy' AND record_id='default' AND deleted=0").bind(org).first();
    let policy; try { policy=JSON.parse(policyRow?.payload || 'null'); } catch {}
    if (!validPricingPolicy('default',policy)) return reply({error:'Salve a política de preços da equipe antes de solicitar aprovação.'},409);
    const limitBps=Math.round(policy.limit*100);
    if (discountBps<=limitBps) return reply({error:'O desconto está dentro do limite salvo pela equipe.'},409);
    const id=crypto.randomUUID(), now=new Date().toISOString();
    await db.prepare(`INSERT INTO pricing_approval(id,organization_id,request_key,requester_id,context,reference_cents,discount_bps,limit_bps,reason,status,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,'pending',?) ON CONFLICT(organization_id,request_key) DO NOTHING`)
      .bind(id,org,requestKey,userId,context.trim(),referenceCents,discountBps,limitBps,reason.trim(),now).run();
    const row=await find();
    return matches(row)?reply({id:row.id,status:row.status,replayed:row.id!==id},row.id===id?201:200):reply({error:'A chave já pertence a outro pedido.'},409);
  }
  const match=url.pathname.match(/^\/api\/pricing\/approvals\/([0-9a-f-]{36})\/decision$/i);
  if (!match || !uuid.test(match[1])) return reply({error:'Pedido inválido.'},404);
  if (!canReview) return reply({error:'Somente administradores ou responsáveis pelo espaço podem decidir.'},403);
  const {decision,reason}=body;
  if (!['approved','rejected'].includes(decision) || typeof reason!=='string' || !reason.trim() || reason.length>500)
    return reply({error:'Informe a decisão e o motivo.'},400);
  const row=await db.prepare('SELECT * FROM pricing_approval WHERE organization_id=? AND id=?').bind(org,match[1]).first();
  if (!row) return reply({error:'Pedido não encontrado.'},404);
  if (row.requester_id===userId) return reply({error:'Outra pessoa da equipe deve decidir este pedido.'},403);
  const now=new Date().toISOString();
  await db.prepare("UPDATE pricing_approval SET status=?,reviewer_id=?,decision_reason=?,decided_at=? WHERE organization_id=? AND id=? AND status='pending'")
    .bind(decision,userId,reason.trim(),now,org,match[1]).run();
  const result=await db.prepare('SELECT status,reviewer_id,decision_reason FROM pricing_approval WHERE organization_id=? AND id=?').bind(org,match[1]).first();
  return result?.status===decision && result.reviewer_id===userId && result.decision_reason===reason.trim()
    ? reply({status:decision}) : reply({error:'Este pedido já foi decidido.'},409);
}
