import { createAuth, verifiedSession } from './auth.mjs';
import { readBoundedText } from './request-body.mjs';

const reply = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', Vary: 'Cookie' } });
const categories = new Set(['account','billing','technical','other']);
const statuses = new Set(['open','in_progress','resolved']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function supportApi(request, env, url) {
  if (!env.APP || !env.AUTH_SECRET) return reply({ error:'Suporte indisponível.' }, 503);
  if (!['GET','POST'].includes(request.method)) return reply({ error:'Método inválido.' }, 405);
  if (request.method === 'POST') {
    let origin;
    try { origin = new URL(request.headers.get('Origin')).origin; } catch {}
    if (origin !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site' ||
        request.headers.get('Content-Type') !== 'application/json') return reply({ error:'Origem inválida.' }, 403);
  }
  let session;
  try { session = await verifiedSession(createAuth(env, request), env, request.headers); } catch {}
  if (!session?.user?.id || !session.user.emailVerified) return reply({ error:'Entre com uma conta verificada.' }, 401);
  const admin = url.pathname === '/api/admin/support';
  if (admin && (!env.PLATFORM_ADMIN_EMAIL || String(session.user.email || "").toLowerCase() !== env.PLATFORM_ADMIN_EMAIL.toLowerCase()))
    return reply({ error:'Acesso restrito.' }, 403);
  const db = env.APP, userId = session.user.id;
  const ticketId = request.method === 'GET' ? url.searchParams.get('ticket') : null;
  async function allowedTicket(id) {
    if (!uuid.test(id || '')) return null;
    return admin ? db.prepare('SELECT id FROM support_ticket WHERE id=?').bind(id).first()
      : db.prepare('SELECT id FROM support_ticket WHERE id=? AND user_id=?').bind(id,userId).first();
  }
  if (ticketId !== null) {
    if (!await allowedTicket(ticketId)) return reply({ error:'Chamado não encontrado.' }, 404);
    const before=url.searchParams.get('before'), id=url.searchParams.get('id');
    if ((before || id) && (!uuid.test(id || '') || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(before || '')))
      return reply({ error:'Cursor inválido.' }, 400);
    const rows=(await db.prepare(`SELECT id,author_role,message,created_at FROM support_message
      WHERE ticket_id=? AND (created_at<? OR (created_at=? AND id<?))
      ORDER BY created_at DESC,id DESC LIMIT 51`)
      .bind(ticketId,before || '9999-12-31T23:59:59.999Z',before || '9999-12-31T23:59:59.999Z',id || 'ffffffff-ffff-ffff-ffff-ffffffffffff').all()).results || [];
    const messages=rows.slice(0,50), last=messages.at(-1);
    return reply({ messages, next:rows.length>50 ? { ticket:ticketId,before:last.created_at,id:last.id } : null });
  }
  if (request.method === 'GET') {
    const cursorDate = url.searchParams.get('before') || '';
    const cursorId = url.searchParams.get('id') || '';
    if ((cursorDate || cursorId) && (!uuid.test(cursorId) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(cursorDate)))
      return reply({ error:'Cursor inválido.' }, 400);
    const before = cursorDate || '9999-12-31T23:59:59.999Z';
    const id = cursorId || 'ffffffff-ffff-ffff-ffff-ffffffffffff';
    const condition = '(t.updated_at<? OR (t.updated_at=? AND t.id<?))';
    const query = admin
      ? db.prepare(`SELECT t.*, u.email AS requester_email FROM support_ticket t LEFT JOIN user u ON u.id=t.user_id WHERE ${condition} ORDER BY t.updated_at DESC,t.id DESC LIMIT 51`).bind(before,before,id)
      : db.prepare(`SELECT t.id,t.category,t.subject,t.message,t.status,t.created_at,t.updated_at FROM support_ticket t WHERE t.user_id=? AND ${condition} ORDER BY t.updated_at DESC,t.id DESC LIMIT 51`).bind(userId,before,before,id);
    const rows = (await query.all()).results || [];
    const tickets = rows.slice(0,50), last = tickets.at(-1);
    return reply({ tickets, next:rows.length>50 ? { before:last.updated_at, id:last.id } : null });
  }
  let body;
  try { body = JSON.parse(await readBoundedText(request, 12000)); } catch { return reply({ error:'Dados inválidos.' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({ error:'Dados inválidos.' }, 400);
  if (body.action === 'reply') {
    if (!await allowedTicket(body.id)) return reply({ error:'Chamado não encontrado.' }, 404);
    const message=typeof body.message === 'string' ? body.message.trim() : '';
    if (!uuid.test(body.requestKey || '') || message.length<10 || message.length>4000)
      return reply({ error:'Informe uma resposta de 10 a 4.000 caracteres.' }, 400);
    const find=()=>db.prepare('SELECT id,message FROM support_message WHERE ticket_id=? AND author_id=? AND request_key=?')
      .bind(body.id,userId,body.requestKey).first();
    const same=row=>row.message===message ? reply({ id:row.id,replayed:true }) : reply({ error:'Chave já utilizada.' },409);
    const existing=await find(); if (existing) return same(existing);
    const id=crypto.randomUUID(), now=new Date().toISOString(), since=new Date(Date.now()-86400000).toISOString();
    const inserted=await db.prepare(`INSERT INTO support_message(id,ticket_id,author_id,author_role,request_key,message,created_at)
      SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM support_message WHERE ticket_id=? AND author_id=? AND created_at>=?)<30
      ON CONFLICT(ticket_id,author_id,request_key) DO NOTHING RETURNING id`)
      .bind(id,body.id,userId,admin?'admin':'customer',body.requestKey,message,now,body.id,userId,since).first();
    if (inserted) return reply({ id:inserted.id },201);
    const raced=await find(); if (raced) return same(raced);
    return reply({ error:'Limite diário de respostas atingido.' },429);
  }
  if (admin) {
    if (!uuid.test(body.id || '') || !statuses.has(body.status)) return reply({ error:'Dados inválidos.' }, 400);
    const result = await db.prepare('UPDATE support_ticket SET status=?,updated_at=? WHERE id=? RETURNING id').bind(body.status,new Date().toISOString(),body.id).first();
    return result ? reply({ id:result.id, status:body.status }) : reply({ error:'Chamado não encontrado.' }, 404);
  }
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!uuid.test(body.requestKey || '') || !categories.has(body.category) || subject.length < 5 || subject.length > 160 || message.length < 10 || message.length > 4000)
    return reply({ error:'Confira a categoria, o assunto e a descrição.' }, 400);
  const find = () => db.prepare('SELECT id,category,subject,message,status FROM support_ticket WHERE user_id=? AND request_key=?').bind(userId,body.requestKey).first();
  const match = row => row.category===body.category && row.subject===subject && row.message===message;
  const existing = await find();
  if (existing) return match(existing) ? reply({ ticket:existing, replayed:true }) : reply({ error:'Chave já utilizada para outro chamado.' }, 409);
  const id = crypto.randomUUID(), now = new Date().toISOString(), since = new Date(Date.now()-86400000).toISOString();
  const inserted = await db.prepare(`INSERT INTO support_ticket(id,user_id,request_key,category,subject,message,status,created_at,updated_at)
    SELECT ?,?,?,?,?,?,'open',?,? WHERE (SELECT COUNT(*) FROM support_ticket WHERE user_id=? AND created_at>=?)<5
    ON CONFLICT(user_id,request_key) DO NOTHING RETURNING id`)
    .bind(id,userId,body.requestKey,body.category,subject,message,now,now,userId,since).first();
  if (!inserted) {
    const raced = await find();
    if (raced) return match(raced) ? reply({ ticket:raced, replayed:true }) : reply({ error:'Chave já utilizada.' }, 409);
    return reply({ error:'Limite de cinco chamados em 24 horas atingido.' }, 429);
  }
  return reply({ ticket:{ id,category:body.category,subject,message,status:'open',created_at:now,updated_at:now } }, 201);
}
