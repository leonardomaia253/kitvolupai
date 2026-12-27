const form = document.querySelector('#support-form');
const list = document.querySelector('#support-list');
const status = document.querySelector('#support-status');
const admin = new URLSearchParams(location.search).get('modo') === 'admin';
const endpoint = admin ? '/api/admin/support' : '/api/support';
const labels = { open:'Aberto', in_progress:'Em atendimento', resolved:'Resolvido', account:'Conta', billing:'Cobrança', technical:'Problema técnico', other:'Outro' };
if (admin) {
  form.hidden = true;
  document.querySelector('#support-title').textContent = 'Atendimento';
  document.querySelector('#support-intro').textContent = 'Acompanhe os chamados e atualize o estado do atendimento.';
}
async function api(method = 'GET', body, cursor) {
  const query = cursor ? '?' + new URLSearchParams(cursor) : '';
  const response = await fetch(endpoint + query, { method, credentials:'same-origin', ...(body ? { headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) } : {}) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Falha na solicitação.');
  return data;
}
function element(tag, text) { const node = document.createElement(tag); node.textContent = text; return node; }
async function load(cursor) {
  try {
    const { tickets, next } = await api('GET', undefined, cursor);
    if (!admin) form.hidden=false;
    if (!cursor) list.replaceChildren();
    else list.querySelector('.support-more')?.remove();
    if (!tickets.length) list.append(element('p','Nenhum chamado registrado.'));
    for (const ticket of tickets) {
      const row = document.createElement('article'); row.className = 'support-ticket';
      row.append(element('strong',ticket.subject), element('small',labels[ticket.category]+' · '+labels[ticket.status]+' · '+new Date(ticket.created_at).toLocaleDateString('pt-BR')), element('p',ticket.message));
      if (admin) {
        row.append(element('p',ticket.requester_email || 'Conta indisponível'));
        const select = document.createElement('select'); select.setAttribute('aria-label','Estado de '+ticket.subject);
        for (const value of ['open','in_progress','resolved']) { const option = element('option',labels[value]); option.value=value; select.append(option); }
        select.value=ticket.status;
        select.addEventListener('change',async () => {
          select.disabled=true;
          try { await api('POST',{ id:ticket.id,status:select.value }); status.textContent='Estado atualizado.'; await load(); }
          catch(error) { status.textContent=error.message; select.value=ticket.status; }
          finally { select.disabled=false; }
        });
        row.append(select);
      }
      list.append(row);
    }
    if (next) {
      const more = element('button','Carregar mais'); more.type='button'; more.className='support-more';
      more.addEventListener('click', () => { more.disabled=true; load(next).finally(()=>{ more.disabled=false; }); });
      list.append(more);
    }
  } catch(error) {
    status.textContent=error.message;
    if (error.message.includes('conta verificada')) {
      const link=element('a','Entrar na conta'); link.href='/conta/'; list.replaceChildren(link);
      form.hidden=true;
    }
  }
}
let requestKey=crypto.randomUUID();
form.addEventListener('submit',async event => {
  event.preventDefault();
  const button=form.querySelector('button'); button.disabled=true;
  try {
    const values=Object.fromEntries(new FormData(form));
    await api('POST',{ ...values,requestKey });
    requestKey=crypto.randomUUID(); form.reset(); status.textContent='Chamado enviado.'; await load();
  } catch(error) { status.textContent=error.message; }
  finally { button.disabled=false; }
});
load();
