const form = document.querySelector('#support-form');
const list = document.querySelector('#support-list');
const status = document.querySelector('#support-status');
const admin = new URLSearchParams(location.search).get('modo') === 'admin';
if(!admin&&new URLSearchParams(location.search).get('origem')==='parceiros'){
 const form=document.getElementById('support-form');
 if(form){form.elements.category.value='billing';form.elements.subject.value='Programa de parceiros · ';}
 const intro=document.getElementById('support-intro');
 if(intro)intro.textContent='Solicite ajuda com sua candidatura, comissão ou repasse. Inclua a referência da operação.';
}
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
function conversation(ticket) {
  const details=document.createElement('details');
  details.append(element('summary','Ver conversa e responder'));
  const messages=document.createElement('div'); messages.setAttribute('aria-live','polite');
  const replyForm=document.createElement('form');
  const label=element('label','Sua resposta'); const input=document.createElement('textarea');
  input.required=true; input.minLength=10; input.maxLength=4000; input.rows=4; label.append(input);
  const send=element('button','Enviar resposta'); send.type='submit';
  const feedback=element('p',''); feedback.setAttribute('role','status');
  replyForm.append(label,send,feedback); details.append(messages,replyForm);
  let loaded=false, key=crypto.randomUUID();
  async function read(cursor) {
    const data=await api('GET',undefined,cursor || {ticket:ticket.id});
    if (!cursor) messages.replaceChildren();
    else messages.querySelector('button')?.remove();
    if (!data.messages.length && !cursor) messages.append(element('p','Nenhuma resposta ainda.'));
    for (const item of data.messages) messages.append(element('p',
      (item.author_role==='admin'?'Suporte':'Cliente')+' · '+new Date(item.created_at).toLocaleString('pt-BR')+' — '+item.message));
    if (data.next) {
      const more=element('button','Carregar respostas anteriores'); more.type='button';
      more.addEventListener('click',async()=>{more.disabled=true;try {await read(data.next);} catch(error){feedback.textContent=error.message;more.disabled=false;}});
      messages.append(more);
    }
    loaded=true;
  }
  details.addEventListener('toggle',async()=>{if(details.open&&!loaded){try {await read();} catch(error){feedback.textContent=error.message;}}});
  replyForm.addEventListener('submit',async event=>{
    event.preventDefault(); send.disabled=true;
    try {
      await api('POST',{action:'reply',id:ticket.id,message:input.value,requestKey:key});
      key=crypto.randomUUID(); input.value=''; feedback.textContent='Resposta enviada.';
      await read();
    } catch(error){feedback.textContent=error.message;}
    finally {send.disabled=false;}
  });
  return details;
}
async function load(cursor) {
  try {
    const { tickets, next } = await api('GET', undefined, cursor);
    if (!admin) form.hidden=false;
    if (!cursor) list.replaceChildren();
    else list.querySelector('.support-more')?.remove();
    if (!tickets.length) list.append(element('p','Nenhum chamado registrado.'));
    for (const ticket of tickets) {
      const row = document.createElement('article'); row.className = 'support-ticket';
      row.append(element('strong',ticket.subject), element('small',labels[ticket.category]+' · '+labels[ticket.status]+' · Atualizado em '+new Date(ticket.updated_at || ticket.created_at).toLocaleDateString('pt-BR')), element('p',ticket.message));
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
      row.append(conversation(ticket)); list.append(row);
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
