const $ = (id) => document.getElementById(id);
const say = (id, value) => { const target = $(id); if (target) target.textContent = value; };
const showProAccess = (id, message) => {
  const target=$(id); if(!target) return;
  target.textContent=message+' ';
  const link=document.createElement('a');link.href='/conta/';link.textContent='Acessar minha conta';
  target.append(link);
};
const brl = (value) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value) || 0);
const activeOrganizationForStorage = () => { try { return sessionStorage.getItem('kit:active-organization') || ''; } catch { return ''; } };
const localStoreKey = (key, organizationId = activeOrganizationForStorage()) => organizationId ? `kit:org:${organizationId}:${key}` : `kit:${key}`;
const localTombstoneKey = (key, organizationId = activeOrganizationForStorage()) => organizationId ? `kit:org:${organizationId}:tombstones:${key}` : `kit:tombstones:${key}`;
const storageDescription = () => activeOrganizationForStorage() ? 'no espaço desta organização' : 'neste navegador';
const readStore = (key) => { try { const value = JSON.parse(localStorage.getItem(localStoreKey(key)) || '[]'); return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object' && !Array.isArray(item)).slice(0, 1000) : []; } catch { return []; } };
const storeRecordId = (item) => String(item?.id || item?.cnpj || item?.code || '');
const writeStore = (key, value, pending = null) => {
  try {
    const now = new Date().toISOString(), before = readStore(key), beforeById = new Map(before.map((item) => [storeRecordId(item), item]));
    const stored = Array.isArray(value) ? value.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const previous = beforeById.get(storeRecordId(item));
      const original = Object.fromEntries(Object.entries(item).filter(([name]) => name !== 'updatedAt'));
      const previousOriginal = previous && Object.fromEntries(Object.entries(previous).filter(([name]) => name !== 'updatedAt'));
      return { ...item, updatedAt: previous && JSON.stringify(original) === JSON.stringify(previousOriginal) ? (previous.updatedAt || now) : now };
    }) : value;
    const afterIds = new Set(Array.isArray(stored) ? stored.map(storeRecordId) : []);
    const changes = Array.isArray(stored) ? stored.filter((item) => {
      const previous = beforeById.get(storeRecordId(item));
      return !previous || previous.updatedAt !== item.updatedAt;
    }).map((record) => ({ id: storeRecordId(record), record, updatedAt: record.updatedAt })) : [];
    const tombstoneKey = localTombstoneKey(key), storeKey = localStoreKey(key);
    const tombstones = (() => { try { return JSON.parse(localStorage.getItem(tombstoneKey) || '{}'); } catch { return {}; } })();
    const deletedIds = before.filter((item) => !afterIds.has(storeRecordId(item))).map((item) => ({ id: storeRecordId(item), updatedAt: now }));
    for (const deleted of deletedIds) tombstones[deleted.id] = deleted.updatedAt;
    for (const record of stored || []) delete tombstones[storeRecordId(record)];
    localStorage.setItem(tombstoneKey, JSON.stringify(tombstones));
    localStorage.setItem(storeKey, JSON.stringify(stored));
    if (pending) pending.push([key,{changes,deletedIds}]);
    else if (!window.kitSyncSuspended) window.kitSyncStore?.(key, { changes, deletedIds });
    return true;
  }
  catch { const status = $('backup-status'); if (status) status.textContent = 'Não foi possível salvar. Exporte os dados e libere espaço neste navegador.'; return false; }
};
const todayISO = () => new Date().toISOString().slice(0, 10);
const addDaysISO = (iso, days) => { const date = new Date(`${iso}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); };
const readNumbers = (ids) => {
  const values = ids.map((id) => $(id).value.trim());
  if (values.some((value) => value === '')) return null;
  const numbers = values.map(Number);
  return numbers.every(Number.isFinite) ? numbers : null;
};
const validISODate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

// Turn the tool directory into a focused workspace instead of a grid of accordions.
function initToolWorkspace() {
  const grid = document.querySelector('.tool-grid');
  if (!grid) return;

  const cards = [...grid.querySelectorAll('.tool-card')];
  if (!cards.length) return;

  const groups = {
    'tool-discount': 'Receita', 'tool-commission': 'Receita', 'tool-goals': 'Receita',
    'tool-cnpj': 'Prospecção', 'tool-lead': 'Prospecção', 'tool-crm': 'Prospecção',
    'tool-followup': 'Relacionamento', 'tool-meeting': 'Relacionamento', 'tool-messages': 'Relacionamento', 'tool-calendar': 'Relacionamento',
    'tool-csv': 'Operação', 'tool-search': 'Operação', 'tool-short': 'Operação', 'tool-documents': 'Operação',
    'tool-seo': 'Marketing', 'tool-duns': 'Prospecção', 'tool-play': 'Operação',
  };
  const slugs = {
    'tool-discount':'precos-e-descontos','tool-cnpj':'consulta-cnpj','tool-lead':'qualificar-leads',
    'tool-csv':'limpar-planilha','tool-followup':'follow-ups','tool-meeting':'notas-de-reuniao',
    'tool-messages':'mensagens','tool-goals':'metas',
    'tool-search':'materiais','tool-short':'links-rastreaveis','tool-commission':'comissoes',
    'tool-calendar':'demonstracoes','tool-crm':'pipeline-crm',
    'tool-documents':'documentos',
    'tool-seo':'auditoria-seo', 'tool-duns':'duns', 'tool-play':'google-play',
  };

  const shell = document.createElement('section');
  shell.className = 'tool-workspace';
  const sidebar = document.createElement('aside');
  sidebar.className = 'tool-sidebar';
  sidebar.setAttribute('aria-label', 'Navegação das ferramentas');
  const search = document.createElement('input');
  search.className = 'tool-filter';
  search.type = 'search';
  search.placeholder = 'Filtrar ferramentas';
  search.setAttribute('aria-label', 'Filtrar ferramentas');
  sidebar.append(search);
  const nav = document.createElement('nav');
  nav.className = 'tool-nav';
  nav.setAttribute('aria-label', 'Ferramentas comerciais');
  sidebar.append(nav);

  const stage = document.createElement('div');
  stage.className = 'tool-stage';
  const stageHeader = document.createElement('header');
  stageHeader.className = 'tool-stage-header';
  const stageLabel = document.createElement('p');
  stageLabel.className = 'tool-stage-group';
  const stageTitle = document.createElement('h2');
  const stageDescription = document.createElement('p');
  stageHeader.append(stageLabel, stageTitle, stageDescription);
  const panels = document.createElement('div');
  panels.className = 'tool-panels';
  const emptyState = document.createElement('p');
  emptyState.className = 'tool-empty-state';
  emptyState.textContent = 'Nenhuma ferramenta corresponde à busca.';
  emptyState.hidden = true;
  stage.append(stageHeader, panels, emptyState);
  shell.append(sidebar, stage);

  const entries = cards.map((card, index) => {
    const summary = card.querySelector('summary');
    const title = summary.querySelector('b')?.textContent.trim() || `Ferramenta ${index + 1}`;
    const description = summary.querySelector('small')?.textContent.trim() || '';
    const group = groups[card.id] || 'Ferramentas';
    const content = card.querySelector('.tool-content');
    let groupSection = nav.querySelector(`[data-tool-group="${CSS.escape(group)}"]`);
    if (!groupSection) {
      groupSection = document.createElement('div');
      groupSection.className = 'tool-nav-group';
      groupSection.dataset.toolGroup = group;
      const heading = document.createElement('p');
      heading.textContent = group;
      groupSection.append(heading);
      nav.append(groupSection);
    }
    const button = document.createElement('button');
    button.className = 'tool-nav-item';
    button.type = 'button';
    button.dataset.toolId = card.id;
    button.dataset.toolSlug = slugs[card.id] || '';
    button.innerHTML = `<span class="tool-nav-index">${String(index + 1).padStart(2, '0')}</span><span class="tool-nav-copy"><b>${esc(title)}</b><small>${esc(description)}</small></span>`;
    button.setAttribute('aria-pressed', 'false');
    const panel = document.createElement('section');
    panel.className = 'tool-panel';
    panel.dataset.toolId = card.id;
    panel.hidden = true;
    panel.setAttribute('aria-label', title);
    if (content) panel.append(content);
    button.addEventListener('click', () => activate(entry));
    groupSection.append(button);
    panels.append(panel);
    card.remove();
    const entry = { id: card.id, slug: slugs[card.id], title, description, group, button, panel };
    return entry;
  });
  grid.replaceWith(shell);

  function activate(entry) {
    emptyState.hidden = true;
    panels.hidden = false;
    for (const item of entries) {
      const active = item === entry;
      item.button.classList.toggle('is-active', active);
      item.button.setAttribute('aria-pressed', String(active));
      item.panel.hidden = !active;
    }
    stageLabel.textContent = entry.group;
    stageTitle.textContent = entry.title;
    stageDescription.textContent = entry.description;
    if (history.replaceState && location.pathname.replace(/\/$/, '') === '/ferramentas') history.replaceState(null, '', `#${entry.id}`);
  }

  search.addEventListener('input', () => {
    const query = search.value.trim().toLocaleLowerCase('pt-BR');
    for (const item of entries) {
      item.button.hidden = query && !`${item.title} ${item.description} ${item.group}`.toLocaleLowerCase('pt-BR').includes(query);
    }
    const visible = entries.find((item) => !item.button.hidden);
    if (!visible) {
      panels.hidden = true;
      emptyState.hidden = false;
    } else {
      panels.hidden = false;
      if (visible.panel.hidden) activate(visible);
    }
  });

  const route = decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1) || '');
  const routeEntry = entries.find((entry) => entry.slug === route);
  const hashEntry = entries.find((entry) => `#${entry.id}` === location.hash);
  if (routeEntry) activate(routeEntry);
  else if (hashEntry) activate(hashEntry);
  else { panels.hidden = true; stage.hidden = true; }
  window.kitNavigateToTool = (id) => {
    search.value = '';
    for (const item of entries) item.button.hidden = false;
    const target = entries.find((item) => item.id === id);
    if (target) activate(target);
    else if (slugs[id]) location.assign('/ferramentas/' + slugs[id] + '/');
  };
}
initToolWorkspace();

// Save selected results locally or in the active organization through the sync queue.
function renderToolHistory() {
  const entries = readStore('tool-history').filter((item) => typeof item.id === 'string' && typeof item.title === 'string' && item.data && typeof item.data === 'object');
  $('history-count').textContent = String(entries.length);
  $('tool-history-list').replaceChildren();
  if (!entries.length) { $('tool-history-list').textContent = 'Nenhum resultado salvo.'; return; }
  for (const item of entries.slice().reverse()) {
    const row = document.createElement('article'); row.className = 'saved-row';
    const body = document.createElement('div');
    const title = document.createElement('strong'); title.textContent = item.title;
    const time = document.createElement('small'); time.textContent = `${new Date(item.createdAt).toLocaleString('pt-BR')} · ${storageDescription()}`;
    const details = document.createElement('pre'); details.textContent = Object.entries(item.data).map(([key, value]) => `${key}: ${String(value)}`).join('\n');
    body.append(title, time, details);
    const remove = document.createElement('button'); remove.className = 'text-button'; remove.type = 'button'; remove.dataset.deleteHistory = item.id; remove.textContent = 'Excluir';
    row.append(body, remove); $('tool-history-list').append(row);
  }
}
function addToolHistory(type, title, data) {
  if (!data || typeof data !== 'object') return {ok:false,message:'Gere um resultado antes de salvar.'};
  const serialized = JSON.stringify(data);
  if (serialized.length > 16000) return {ok:false,message:'Resultado grande demais para o histórico. Copie ou exporte o conteúdo.'};
  const entries = readStore('tool-history');
  if (entries.some(item=>item.type===type && JSON.stringify(item.data)===serialized)) return {ok:true,message:'Este resultado já está no histórico.'};
  if (entries.length >= 1000) return {ok:false,message:'O histórico atingiu mil resultados. Exclua registros antigos antes de continuar.'};
  entries.unshift({ id: crypto.randomUUID(), type, title, data, createdAt: new Date().toISOString() });
  if (!writeStore('tool-history', entries)) return {ok:false,message:'Não foi possível salvar. Confira o espaço disponível no navegador.'};
  const slug=location.pathname.match(/^\/ferramentas\/([a-z0-9-]+)\/?$/)?.[1];
  if(slug) window.kitMeasure?.('tool_saved',slug);
  renderToolHistory();
  return {ok:true,message:`Resultado salvo ${storageDescription()}.`};
}
function addHistoryAction(afterId, type, title, getData) {
  const anchor = $(afterId), button = document.createElement('button');
  if (!anchor) { button.markReady = () => {}; return button; }
  button.type = 'button'; button.className = 'tool-button secondary history-save-action'; button.textContent = 'Salvar resultado'; button.hidden = true;
  const status=document.createElement('span'); status.className='history-save-status'; status.setAttribute('role','status');
  const view=document.createElement('button'); view.type='button'; view.className='text-button'; view.textContent='Ver histórico'; view.hidden=true;
  anchor.after(button,status,view);
  button.addEventListener('click',()=>{
    const result=addToolHistory(type,title,getData());
    status.textContent=result.message; view.hidden=!result.ok;
  });
  view.addEventListener('click',()=>{
    const panel=$('tool-history-list').closest('details'); if(!panel)return;
    panel.open=true; panel.querySelector('summary')?.focus();
  });
  button.markReady=()=>{button.hidden=false;status.textContent='';view.hidden=true;window.kitOfferNext?.(view);};
  return button;
}
if (document.getElementById("tool-history-list")) { $('tool-history-list').addEventListener('click', (event) => {
  const button = event.target.closest('[data-delete-history]'); if (!button) return;
  writeStore('tool-history', readStore('tool-history').filter((item) => item.id !== button.dataset.deleteHistory)); renderToolHistory();
}); }
renderToolHistory();

// Calculadora de preço, aprovação e margem.
let discountApproval = '';
let lastDiscountRecord = null;
// A single shared policy per workspace. Explicit saving avoids turning a simulation into an approval.
const pricingPolicyPanel = document.createElement('details');
pricingPolicyPanel.className = 'pricing-policy-panel';
pricingPolicyPanel.innerHTML = '<summary>Política de preços</summary><p>Salve o limite e a margem mínima informados para reutilizá-los neste espaço. Com sincronização ativa, a equipe pode usar e editar a política.</p><button type="button" class="tool-button secondary">Salvar limites como política</button><p role="status" aria-live="polite"></p>';
if (document.getElementById("d-result")) { $('d-result').after(pricingPolicyPanel); }
const policyStatus = pricingPolicyPanel.querySelector('[role="status"]');
let loadedPolicy = null;
function loadPricingPolicy() {
  if (!$('d-limit')) return;
  const policy = readStore('pricing-policy').find(row => row.id === 'default');
  if (!policy || !Number.isFinite(policy.limit) || policy.limit < 0 || policy.limit > 100 ||
      (policy.floor !== null && (!Number.isFinite(policy.floor) || policy.floor < 0 || policy.floor > 99.9))) {
    if (loadedPolicy) {
      if ($('d-limit').value === String(loadedPolicy.limit)) $('d-limit').value = '';
      if ($('d-margin-floor').value === String(loadedPolicy.floor)) $('d-margin-floor').value = '';
      loadedPolicy = null; policyStatus.textContent = 'Nenhuma política salva neste espaço.';
    }
    return;
  }
  if (!$('d-limit').value || $('d-limit').value === String(loadedPolicy?.limit)) $('d-limit').value = String(policy.limit);
  if (!$('d-margin-floor').value || $('d-margin-floor').value === String(loadedPolicy?.floor)) $('d-margin-floor').value = policy.floor === null ? '' : String(policy.floor);
  loadedPolicy = policy;
  policyStatus.textContent = 'Política salva carregada. Você pode ajustar os limites para esta simulação.';
}
pricingPolicyPanel.querySelector('button').addEventListener('click', () => {
  const limitText = $('d-limit').value.trim(), floorText = $('d-margin-floor').value.trim();
  const limit = Number(limitText), floor = floorText === '' ? null : Number(floorText);
  if (!limitText || !Number.isFinite(limit) || limit < 0 || limit > 100 || (floor !== null && (!Number.isFinite(floor) || floor < 0 || floor > 99.9))) {
    policyStatus.textContent = 'Informe um limite entre 0 e 100% e, se houver, uma margem entre 0 e 99,9%.'; return;
  }
  if (window.kitSyncSuspended || (activeOrganizationForStorage() && !window.kitWorkspaceVerified)) {
    policyStatus.textContent = 'Aguarde a confirmação da equipe antes de salvar.'; return;
  }
  if (activeOrganizationForStorage() && !String(window.kitWorkspaceRole || '').split(',').some(role=>['owner','admin'].includes(role.trim()))) {
    policyStatus.textContent = 'Somente administradores podem alterar a política da equipe.'; return;
  }
  const policy = { id:'default', limit, floor };
  if (!writeStore('pricing-policy', [policy])) { policyStatus.textContent = 'Não foi possível salvar a política.'; return; }
  loadedPolicy = policy;
  policyStatus.textContent = activeOrganizationForStorage() ? 'Política salva neste espaço. Consulte o estado da sincronização da equipe.' : 'Política salva neste navegador.';
});
if (document.getElementById("d-result")) { loadPricingPolicy(); }
if (document.getElementById("d-result")) { window.addEventListener('kit:workspace-synced', loadPricingPolicy); }
const approvalPanel = document.createElement('details');
approvalPanel.className='pricing-policy-panel';
approvalPanel.innerHTML='<summary>Aprovações da equipe</summary><p>Solicite uma decisão para descontos acima da política salva. Outra pessoa com acesso de administrador deve revisar o pedido.</p><button type="button" class="tool-button secondary" id="pricing-request" hidden>Solicitar aprovação</button><p role="status" aria-live="polite"></p><button type="button" class="tool-button secondary" id="pricing-refresh">Atualizar pedidos</button><div id="pricing-requests"></div>';
pricingPolicyPanel.after(approvalPanel);
const approvalStatus=approvalPanel.querySelector('[role=status]');
const approvalList=approvalPanel.querySelector('#pricing-requests');
const approvalRequest=approvalPanel.querySelector('#pricing-request');
const requestStatus=document.createElement('p'); requestStatus.setAttribute('role','status'); requestStatus.setAttribute('aria-live','polite');
if (document.getElementById("d-result")) { $('d-result').after(approvalRequest,requestStatus); }
async function approvalFetch(path,body) {
  const org=activeOrganizationForStorage();
  if (!org || !window.kitWorkspaceVerified || window.kitSyncSuspended) throw Error('Conecte e confirme um espaço em Minha conta.');
  const response=await fetch('/api/pricing/approvals'+path+'?'+new URLSearchParams({organizationId:org}),{
    method:body?'POST':'GET', credentials:'same-origin', cache:'no-store',
    ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
  });
  const data=await response.json();
  if(!response.ok) throw Error(data.error || 'Não foi possível consultar as aprovações.');
  return data;
}
async function renderApprovals() {
  approvalStatus.textContent='Consultando pedidos…';
  try {
    const data=await approvalFetch('');
    approvalList.replaceChildren();
    for(const row of data.requests) {
      const item=document.createElement('section'); item.className='pricing-approval-row';
      const title=document.createElement('strong'); title.textContent=row.context+' · '+(row.status==='pending'?'Aguardando decisão':row.status==='approved'?'Aprovado':'Recusado');
      const detail=document.createElement('p'); detail.textContent=brl(row.referenceCents/100)+' · desconto '+(row.discountBps/100).toFixed(2)+'% · limite '+(row.limitBps/100).toFixed(2)+'% · '+new Date(row.createdAt).toLocaleString('pt-BR')+' · Solicitado por '+row.requesterName;
      const reason=document.createElement('p'); reason.textContent='Motivo do pedido: '+row.reason;
      item.append(title,detail,reason);
      if(row.decisionReason) { const decision=document.createElement('p'); decision.textContent='Decisão: '+row.decisionReason+' · '+row.reviewerName+' · '+new Date(row.decidedAt).toLocaleString('pt-BR'); item.append(decision); }
      if(data.canReview && row.status==='pending' && row.requesterId!==data.userId) {
        const label=document.createElement('label'), note=document.createElement('textarea'), actions=document.createElement('div');
        label.textContent='Motivo da decisão'; note.maxLength=500; label.append(note); actions.className='row-actions';
        for(const [decision,text] of [['approved','Aprovar'],['rejected','Recusar']]) {
          const button=document.createElement('button'); button.type='button'; button.className='tool-button secondary'; button.textContent=text;
          button.addEventListener('click',async()=>{
            if(!note.value.trim()) { approvalStatus.textContent='Informe o motivo da decisão.'; note.focus(); return; }
            button.disabled=true;
            try { await approvalFetch('/'+row.id+'/decision',{decision,reason:note.value.trim()}); await renderApprovals(); }
            catch(error) { approvalStatus.textContent=error.message; button.disabled=false; }
          }); actions.append(button);
        }
        item.append(label,actions);
      }
      approvalList.append(item);
    }
    approvalStatus.textContent=data.requests.length?'Pedidos atualizados.':'Nenhum pedido disponível neste espaço.';
  } catch(error) { approvalStatus.textContent=error.message; }
}
approvalPanel.addEventListener('toggle',()=>{if(approvalPanel.open) void renderApprovals();});
approvalPanel.querySelector('#pricing-refresh').addEventListener('click',()=>void renderApprovals());
const approvalKeys=new Map();
approvalRequest.addEventListener('click',async()=>{
  if(!lastDiscountRecord?.approvalRequired) return;
  const {context,referencePrice,discountPercent,reason}=lastDiscountRecord;
  if(context==='Oportunidade não identificada' || !reason) { requestStatus.textContent='Informe a oportunidade e o motivo comercial no cálculo.'; return; }
  const payload={context,referenceCents:Math.round(referencePrice*100),discountBps:Math.round(discountPercent*100),reason};
  const fingerprint=JSON.stringify([activeOrganizationForStorage(),payload]);
  approvalRequest.disabled=true; requestStatus.textContent='Enviando pedido…';
  try {
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(fingerprint));
    const storageKey='kit:approval:'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    let key=approvalKeys.get(storageKey);
    try { key ||= sessionStorage.getItem(storageKey); } catch {}
    if(!key) key=crypto.randomUUID();
    approvalKeys.set(storageKey,key);
    try { sessionStorage.setItem(storageKey,key); } catch {}
    const result=await approvalFetch('',{...payload,requestKey:key});
    requestStatus.textContent='Pedido registrado. Estado: '+(result.status==='pending'?'aguardando decisão':result.status==='approved'?'aprovado':'recusado')+'.';
  } catch(error) { requestStatus.textContent=error.message; }
  finally { approvalRequest.disabled=false; }
});
function discountMetric(label, value, detail, state = '') {
  const card = document.createElement('section'); card.className = `discount-metric${state ? ` ${state}` : ''}`;
  const title = document.createElement('span'); title.className = 'discount-metric-label'; title.textContent = label;
  const result = document.createElement('strong'); result.className = 'discount-metric-value'; result.textContent = value;
  const note = document.createElement('p'); note.className = 'discount-metric-detail'; note.textContent = detail;
  card.append(title, result, note); return card;
}
if (document.getElementById("d-calc")) { $('d-calc').addEventListener('click', () => {
  const priceText = $('d-price').value.trim(), rateText = $('d-rate').value.trim(), limitText = $('d-limit').value.trim();
  if (!priceText) return say('d-result', 'Informe o preço de referência antes de calcular.');
  if (!rateText) return say('d-result', 'Informe o percentual de desconto que pretende oferecer.');
  if (!limitText) return say('d-result', 'Informe o limite sem aprovação da política comercial da sua empresa.');
  const price = Number(priceText), rate = Number(rateText), limit = Number(limitText);
  const costText = $('d-cost').value.trim(), floorText = $('d-margin-floor').value.trim();
  const cost = costText === '' ? null : Number(costText), floor = floorText === '' ? null : Number(floorText);
  const context = $('d-context').value.trim() || 'Oportunidade não identificada';
  if (!Number.isFinite(price) || price <= 0 || price > 1e12) return say('d-result', 'Informe um preço de referência maior que zero.');
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) return say('d-result', 'O desconto deve ficar entre 0% e 100%.');
  if (!Number.isFinite(limit) || limit < 0 || limit > 100) return say('d-result', 'Informe o limite sem aprovação definido pela sua política comercial.');
  if (cost !== null && (!Number.isFinite(cost) || cost < 0 || cost > 1e12)) return say('d-result', 'O custo deve ser zero ou maior, na mesma base de quantidade e período do preço.');
  if (floor !== null && (!Number.isFinite(floor) || floor < 0 || floor > 99.9)) return say('d-result', 'A margem mínima deve ficar entre 0% e 99,9%.');
  const reason = $('d-reason').value.trim();
  const finalPrice = price * (1 - rate / 100), savings = price - finalPrice;
  const needsApproval = rate > limit;
  const margin = cost !== null && finalPrice > 0 ? (finalPrice - cost) / finalPrice * 100 : null;
  const minimumPrice = cost !== null && floor !== null ? cost / (1 - floor / 100) : null;
  const belowMargin = minimumPrice !== null && finalPrice < minimumPrice;
  const overLimitDetail = needsApproval
    ? `O desconto de ${rate.toFixed(1)}% excede o limite informado de ${limit.toFixed(1)}%. Peça aprovação antes de oferecer esta condição.`
    : `O desconto de ${rate.toFixed(1)}% está dentro do limite informado de ${limit.toFixed(1)}%.`;
  const marginTitle = margin === null ? 'Margem não calculada' : `${margin.toFixed(1)}%`;
  let marginDetail = cost === null
    ? 'Preencha o custo total para calcular a margem bruta sobre o preço final.'
    : finalPrice === 0
      ? 'Com 100% de desconto, o preço final é zero e a margem não pode ser calculada.'
      : 'Cálculo: (preço final − custo total) ÷ preço final. Não inclui impostos, comissão ou despesas financeiras.';
  if (margin !== null && floor !== null) marginDetail += belowMargin
    ? ` Está ${Math.abs(margin - floor).toFixed(1)} p.p. abaixo do piso de ${floor.toFixed(1)}%; preço para atingir o piso: ${brl(minimumPrice)}.`
    : ` Está no piso de ${floor.toFixed(1)}% ou acima; preço mínimo para esse piso: ${brl(minimumPrice)}.`;
  else if (margin !== null) marginDetail += ' Informe uma margem mínima se quiser comparar com um piso.';
  const approvalMetric = discountMetric('Regra de aprovação', needsApproval ? 'Aprovação necessária' : 'Dentro do limite informado', overLimitDetail, needsApproval ? 'needs-attention' : 'is-clear');
  const marginMetric = discountMetric('Margem bruta estimada', marginTitle, marginDetail, belowMargin ? 'needs-attention' : (margin !== null ? 'is-clear' : 'is-neutral'));
  const root = $('d-result'); root.replaceChildren(); root.className = `tool-result discount-result${needsApproval || belowMargin ? ' has-attention' : ''}`;
  const summary = document.createElement('div'); summary.className = 'discount-summary';
  summary.append(discountMetric('Preço final para o cliente', brl(finalPrice), `Preço de referência ${brl(price)} menos ${rate.toFixed(1)}% de desconto.`));
  summary.append(discountMetric('Desconto em valor', brl(savings), 'Valor abatido do preço de referência.'));
  root.append(summary);
  const decisions = document.createElement('div'); decisions.className = 'discount-decisions'; decisions.append(approvalMetric, marginMetric); root.append(decisions);
  const note = document.createElement('p'); note.className = 'discount-policy-note'; note.textContent = 'A regra de aprovação e a meta de margem são verificações separadas. Confirme seus limites com a política comercial da empresa.'; root.append(note);
  discountApproval = [
    'Resumo da condição comercial', `Oportunidade: ${context}`, `Preço de referência: ${brl(price)}`,
    `Desconto: ${rate.toFixed(1)}% (${brl(savings)})`, `Preço final: ${brl(finalPrice)}`,
    `Aprovação: ${needsApproval ? 'necessária' : 'dentro do limite informado'}`,
    `Margem bruta estimada: ${margin === null ? 'não calculada (custo não informado)' : `${margin.toFixed(1)}%`}`,
    ...(floor !== null && minimumPrice !== null ? [`Margem mínima: ${floor.toFixed(1)}%`, `Preço para alcançar a margem mínima: ${brl(minimumPrice)}`] : []),
    `Motivo comercial: ${reason || 'não informado'}`,
  ].join('\n');
  lastDiscountRecord = { context, referencePrice: price, discountPercent: rate, finalPrice, savings, approvalRequired: needsApproval, grossMarginPercent: margin, minimumMarginPercent: floor, reason };
  approvalRequest.hidden = !needsApproval;
  approvalStatus.textContent = needsApproval ? 'Salve a política da equipe e informe oportunidade e motivo para solicitar uma decisão.' : '';
  $('d-copy-approval').hidden = false;
  $('d-copy-approval').textContent = 'Copiar resumo da condição';
  discountHistoryAction.markReady();
}); }
const discountHistoryAction = addHistoryAction('d-result', 'pricing', 'Condição comercial', () => lastDiscountRecord);
if (document.getElementById('d-price')) for(const id of ['d-price','d-rate','d-limit','d-cost','d-margin-floor','d-context','d-reason']) {
  $(id).addEventListener('input',()=>{ lastDiscountRecord=null; discountApproval=''; approvalRequest.hidden=true; requestStatus.textContent=''; });
}
if (document.getElementById("d-copy-approval")) { $('d-copy-approval').addEventListener('click', async () => {
  if (!discountApproval) return;
  try { await navigator.clipboard.writeText(discountApproval); $('d-copy-approval').textContent = 'Resumo copiado'; }
  catch { say('d-result', `${$('d-result').textContent}\n\nNão foi possível copiar neste navegador.`); }
}); }

// Consulta CNPJ via proxy local para a BrasilAPI.
let queriedCompany = null;
const cnpjValue = (value) => String(value || '').trim() || 'Não informado no cadastro consultado';
function formatCnpj(value) {
  const clean = String(value || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 14);
  if (clean.length <= 2) return clean;
  if (clean.length <= 5) return `${clean.slice(0, 2)}.${clean.slice(2)}`;
  if (clean.length <= 8) return `${clean.slice(0, 2)}.${clean.slice(2, 5)}.${clean.slice(5)}`;
  if (clean.length <= 12) return `${clean.slice(0, 2)}.${clean.slice(2, 5)}.${clean.slice(5, 8)}/${clean.slice(8)}`;
  return `${clean.slice(0, 2)}.${clean.slice(2, 5)}.${clean.slice(5, 8)}/${clean.slice(8, 12)}-${clean.slice(12)}`;
}
function renderCompanyResult(company) {
  const root = $('cnpj-result'); root.replaceChildren();
  const heading = document.createElement('div'); heading.className = 'cnpj-company-heading';
  const name = document.createElement('div');
  const title = document.createElement('h2'); title.textContent = company.tradeName || company.legalName || 'Empresa consultada';
  const legal = document.createElement('p'); legal.textContent = company.tradeName && company.legalName ? company.legalName : `CNPJ ${formatCnpj(company.cnpj)}`;
  name.append(title, legal);
  const status = document.createElement('span'); status.className = 'cnpj-status'; status.textContent = company.status || 'Situação não informada';
  heading.append(name, status); root.append(heading);
  const sections = [
    ['Identificação', [['Razão social', company.legalName], ['Nome fantasia', company.tradeName], ['CNPJ', formatCnpj(company.cnpj)], ['Início das atividades', company.openingDate]]],
    ['Atividade econômica', [['Atividade principal', company.cnae]]],
    ['Endereço cadastral', [['Logradouro', company.street], ['Número e complemento', company.number], ['Bairro', company.neighborhood], ['Cidade / UF', [company.city, company.state].filter(Boolean).join(' / ')], ['CEP', company.postalCode]]],
    ['Contato publicado', [['E-mail', company.email], ['Telefone', company.phone]]],
  ];
  for (const [label, rows] of sections) {
    const section = document.createElement('section'); section.className = 'cnpj-data-section';
    const h = document.createElement('h3'); h.textContent = label; section.append(h);
    const list = document.createElement('dl');
    for (const [key, value] of rows) {
      const item = document.createElement('div'); item.className = 'cnpj-data-item';
      const dt = document.createElement('dt'); dt.textContent = key;
      const dd = document.createElement('dd'); dd.textContent = cnpjValue(value);
      item.append(dt, dd); list.append(item);
    }
    section.append(list); root.append(section);
  }
  const note = document.createElement('p'); note.className = 'cnpj-source-note'; note.textContent = 'Dados públicos do cadastro consultado. Confirme a situação e os contatos com a empresa antes de avançar.'; root.append(note);
}
function renderCompanies() {
  if (!$('cnpj-saved')) return;
  const companies = readStore('companies').filter((item) => typeof item.cnpj === 'string' && typeof item.legalName === 'string').slice(0, 1000);
  $('cnpj-count').textContent = String(companies.length);
  $('cnpj-saved').innerHTML = companies.length ? companies.map((item) => `<div class="saved-row"><span><b>${esc(item.tradeName || item.legalName)}</b><small>${esc(item.legalName)} · ${esc(formatCnpj(item.cnpj))} · ${esc(item.status || 'situação não informada')}</small></span><span class="row-actions"><button class="text-button" data-company-use="${esc(item.cnpj)}">Avaliar como lead</button><button class="text-button" data-company-delete="${esc(item.cnpj)}">Remover</button></span></div>`).join('') : `<p class="tool-empty-state">Nenhuma empresa salva. Ao enviar um cadastro para o qualificador, ela ficará disponível ${storageDescription()}.</p>`;
}
if (document.getElementById("cnpj-input")) { $('cnpj-input').addEventListener('input', (event) => { event.currentTarget.value = formatCnpj(event.currentTarget.value); }); }
if (document.getElementById("cnpj-search")) { $('cnpj-search').addEventListener('click', async () => {
  const cnpj = $('cnpj-input').value.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj)) return say('cnpj-result', 'Informe um CNPJ válido com 14 caracteres.');
  queriedCompany = null; $('cnpj-fill-lead').hidden = true; $('cnpj-copy').hidden = true;
  $('cnpj-search').disabled = true; $('cnpj-search').textContent = 'Consultando…';
  say('cnpj-result', 'Consultando dados públicos do cadastro…');
  try {
    const response = await fetch(`/api/cnpj/${encodeURIComponent(cnpj)}`);
    if (!response.ok) { let message = 'Não foi possível encontrar este cadastro.'; try { const body = await response.json(); message = body.error || message; } catch {} throw new Error(message); }
    const data = await response.json();
    queriedCompany = { cnpj, legalName: data.razao_social || '', tradeName: data.nome_fantasia || '', status: data.descricao_situacao_cadastral || '', cnae: data.cnae_fiscal_descricao || '', street: data.logradouro || '', number: [data.numero, data.complemento].filter(Boolean).join(' · '), neighborhood: data.bairro || '', city: data.municipio || '', state: data.uf || '', postalCode: data.cep || '', openingDate: data.data_inicio_atividade || '', email: data.email || '', phone: data.ddd_telefone_1 || data.telefone || '' };
    renderCompanyResult(queriedCompany);
    window.kitOfferNext?.($('cnpj-result'));
    $('cnpj-fill-lead').hidden = false; $('cnpj-copy').hidden = false;
  } catch (error) { say('cnpj-result', error.message || 'Consulta indisponível. Tente novamente mais tarde.'); }
  finally { $('cnpj-search').disabled = false; $('cnpj-search').textContent = 'Consultar empresa'; }
}); }
if (document.getElementById("cnpj-fill-lead")) { $('cnpj-fill-lead').addEventListener('click', () => {
  if (!queriedCompany) return;
  const companies = readStore('companies');
  if (!companies.some((x) => x.cnpj === queriedCompany.cnpj)) companies.unshift({ ...queriedCompany, checkedAt: new Date().toISOString() });
  writeStore('companies', companies.slice(0, 1000)); renderCompanies();
  qualifyCompany(queriedCompany);
}); }
const transferKey = localStoreKey('company-for-lead');
function qualifyCompany(company) {
  try {
    sessionStorage.setItem(transferKey, JSON.stringify({cnpj:company.cnpj, time:Date.now()}));
    window.kitNavigateToTool('tool-lead');
  } catch {
    say('cnpj-result','Não foi possível abrir o qualificador. Copie o cadastro para continuar.');
  }
}
if (document.getElementById("cnpj-saved")) { $('cnpj-saved').addEventListener('click', (event) => {
  const cnpj = event.target.dataset.companyDelete;
  if (cnpj) { writeStore('companies', readStore('companies').filter((item) => item.cnpj !== cnpj)); renderCompanies(); return; }
  const useCnpj = event.target.dataset.companyUse;
  if (useCnpj) {
    const company = readStore('companies').find(item => item.cnpj === useCnpj);
    if (company) qualifyCompany(company);
  }
}); }
if (document.getElementById("cnpj-copy")) { $('cnpj-copy').addEventListener('click', async () => {
  if (!queriedCompany) return;
  const c = queriedCompany, text = `Razão social: ${c.legalName}\nNome fantasia: ${c.tradeName}\nCNPJ: ${formatCnpj(c.cnpj)}\nSituação cadastral: ${c.status}\nAtividade principal: ${c.cnae}\nEndereço: ${[c.street,c.number,c.neighborhood,c.city,c.state,c.postalCode].filter(Boolean).join(', ')}\nE-mail publicado: ${c.email}\nTelefone publicado: ${c.phone}`;
  try { await navigator.clipboard.writeText(text); $('cnpj-copy').textContent = 'Cadastro copiado'; setTimeout(() => { $('cnpj-copy').textContent = 'Copiar cadastro'; }, 1800); } catch { $('cnpj-copy').textContent = 'Não foi possível copiar'; }
}); }
if (document.getElementById("cnpj-saved")) { renderCompanies(); }

// Lead qualification ends with a specific next step and a reusable local record.
if (document.body.dataset.toolSlug === 'qualificar-leads') {
  try {
    const key = localStoreKey('company-for-lead');
    const transfer = JSON.parse(sessionStorage.getItem(key));
    sessionStorage.removeItem(key);
    if (transfer && Date.now()-transfer.time < 60000) {
      const company = readStore('companies').find(row=>row.cnpj===transfer.cnpj);
      if (company) {
        $('l-company').value = company.tradeName || company.legalName;
        $('l-source').value = 'Prospecção da equipe';
      }
    }
  } catch { /* Manual entry remains available. */ }
}
let evaluatedLead = null;
const defaultLeadWeights = { fit:25, urgency:25, decision:25, budget:25 };
let leadWeights = { ...defaultLeadWeights };
const leadPolicyPanel = document.createElement('details');
leadPolicyPanel.className = 'pricing-policy-panel';
leadPolicyPanel.innerHTML = '<summary>Pesos da qualificação</summary><p>Distribua 100 pontos entre os critérios. Os pesos salvos são usados nas próximas avaliações deste espaço.</p><div class="tool-fields"></div><button type="button" class="tool-button secondary">Salvar pesos</button><p role="status" aria-live="polite"></p>';
if (document.getElementById("l-result")) { $('l-result').after(leadPolicyPanel); }
const leadWeightLabels = {fit:'Aderência',urgency:'Prazo',decision:'Decisão',budget:'Orçamento'};
for (const [key,label] of Object.entries(leadWeightLabels)) {
  const field = document.createElement('label'), input = document.createElement('input');
  field.textContent = label + ' (%)'; input.type='number'; input.min='0'; input.max='100'; input.step='1'; input.value='25'; input.id='lead-weight-'+key;
  field.append(input); leadPolicyPanel.querySelector('.tool-fields').append(field);
}
const leadPolicyStatus = leadPolicyPanel.querySelector('[role=status]');
function loadLeadPolicy() {
  if (!$('l-save')) return;
  const saved = readStore('lead-policy').find(row=>row.id==='default');
  const valid = saved && Object.keys(defaultLeadWeights).every(key=>Number.isInteger(saved[key]) && saved[key]>=0 && saved[key]<=100) &&
    Object.keys(defaultLeadWeights).reduce((sum,key)=>sum+saved[key],0)===100;
  const nextWeights = valid ? Object.fromEntries(Object.keys(defaultLeadWeights).map(key=>[key,saved[key]])) : { ...defaultLeadWeights };
  if (JSON.stringify(nextWeights) !== JSON.stringify(leadWeights)) { evaluatedLead=null; $('l-save').hidden=true; }
  leadWeights = nextWeights;
  for (const key of Object.keys(leadWeights)) $('lead-weight-'+key).value=String(leadWeights[key]);
  leadPolicyStatus.textContent = valid ? 'Pesos salvos carregados.' : 'Pesos iguais em uso.';
}
leadPolicyPanel.querySelector('button').addEventListener('click',()=>{
  const weights=Object.fromEntries(Object.keys(defaultLeadWeights).map(key=>[key,Number($('lead-weight-'+key).value)]));
  if (Object.keys(weights).some(key=>!$('lead-weight-'+key).value || !Number.isInteger(weights[key]) || weights[key]<0 || weights[key]>100) ||
      Object.values(weights).reduce((sum,value)=>sum+value,0)!==100) { leadPolicyStatus.textContent='Informe percentuais inteiros que somem 100.'; return; }
  if (window.kitSyncSuspended || (activeOrganizationForStorage() && !window.kitWorkspaceVerified)) { leadPolicyStatus.textContent='Aguarde a confirmação da equipe.'; return; }
  if (!writeStore('lead-policy',[{id:'default',...weights}])) { leadPolicyStatus.textContent='Não foi possível salvar os pesos.'; return; }
  leadWeights=weights; leadPolicyStatus.textContent='Pesos salvos neste espaço.';
  evaluatedLead=null; $('l-save').hidden=true;
});
if (document.getElementById("l-result")) { loadLeadPolicy(); }
if (document.getElementById("l-result")) { window.addEventListener('kit:workspace-synced',loadLeadPolicy); }
const leadPoints = (value,key) => Number(value) * leadWeights[key] / 2;
function leadRecommendation(fit, urgency, decision, budget) {
  if (fit === 0) return 'Confirme se a necessidade está dentro do que a solução atende. Se não houver aderência, não avance com uma oferta.';
  if (decision === 0) return 'Pergunte quem participa da decisão e combine a próxima conversa com as pessoas certas.';
  if (budget === 0) return 'Pergunte como o investimento será avaliado e quem aprova o orçamento.';
  if (urgency === 0) return 'Combine uma data para retomar e pergunte qual prazo o cliente tem em mente.';
  if (fit === 1) return 'Peça um exemplo do problema e valide qual parte dele a solução precisa resolver.';
  if (decision === 1) return 'Peça para conhecer o decisor e confirme como a decisão será tomada.';
  if (budget === 1) return 'Combine quando a validação do orçamento termina e qual informação falta.';
  if (urgency < 2) return 'Confirme o evento ou prazo que orienta a decisão e marque o próximo passo.';
  return 'Aderência, prazo, decisão e orçamento têm sinais fortes. Combine uma reunião de escopo e registre o próximo compromisso.';
}
function renderLeads() {
  if (!$('l-list')) return;
  const leads = readStore('followups').filter((x) => typeof x.id === 'string' && typeof x.name === 'string' && typeof x.company === 'string' && Number.isFinite(x.leadScore));
  $('l-count').textContent = String(leads.length);
  $('l-list').innerHTML = leads.length ? leads.map((x) => `<div class="saved-row"><span><b>${esc(x.company)}</b> · ${esc(x.name)}${x.role ? ` · ${esc(x.role)}` : ''}<small>${esc(x.leadSource || x.source || '')} · ${x.leadScore}/100 · ${x.opportunityValue ? brl(x.opportunityValue) : 'valor não estimado'}${x.need ? ` · Necessidade: ${esc(x.need)}` : ''} · Próximo passo: ${esc(x.action)}</small></span><span class="row-actions"><button class="text-button" data-lead-open="${esc(x.id)}">Ver na agenda</button></span></div>`).join('') : `<p class="tool-empty-state">Ao salvar a qualificação, ela entra diretamente na agenda única como uma oportunidade em etapa de qualificação.</p>`;
}
function leadStableKey(lead) {
  const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]+/g, ' ').trim();
  const identity = `${normalize(lead.email) || normalize(lead.name)}|${normalize(lead.company)}`;
  let hash = 2166136261; for (const char of identity) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  return `q_${(hash >>> 0).toString(36)}`;
}
function migrateLegacyLeads() {
  const oldLeads = readStore('leads'); if (!oldLeads.length) return;
  const entries = readStore('followups');
  for (const lead of oldLeads) {
    const leadKey = leadStableKey(lead);
    if (entries.some((item) => item.leadId === lead.id || item.leadKey === leadKey || item.id === lead.opportunityId)) continue;
    const score = Number.isFinite(lead.score) ? lead.score : 0;
    entries.push({ id: lead.opportunityId || `lead_${leadKey}`, leadId: lead.id, leadKey, name: lead.name || lead.company || 'Lead importado', company: lead.company || '', role: lead.role || '', email: lead.email || '', need: lead.need || '', leadSource: lead.source || '', leadScore: score, fit: lead.fit, urgency: lead.urgency, decision: lead.decision, budget: lead.budget, opportunityValue: Number(lead.value) || 0, stage: 'Qualificação', action: lead.nextStep || 'Confirmar necessidade e combinar o próximo passo.', date: addDaysISO(todayISO(), score >= 75 ? 1 : 3), lastContactDate: validISODate(lead.createdAt?.slice?.(0, 10)) ? lead.createdAt.slice(0, 10) : todayISO(), staleAfterDays: 7, priority: score < 50 ? 'alta' : 'normal', done: false, source: 'legacy-lead', createdAt: lead.createdAt || new Date().toISOString() });
  }
  writeStore('followups', entries); writeStore('leads', []);
}
if (document.getElementById("l-score")) { $('l-score').addEventListener('click', () => {
  const name = $('l-name').value.trim(), role = $('l-role').value.trim(), email = $('l-email').value.trim(), company = $('l-company').value.trim(), need = $('l-need').value.trim(), valueText = $('l-value').value.trim();
  const value = valueText ? Number(valueText) : 0;
  const selected = ['l-fit','l-urgency','l-decision','l-budget','l-source'].map((id) => $(id).value);
  if (!name || !company || !need) return say('l-result', 'Informe o contato, a empresa e o problema descrito pelo cliente antes de avaliar.');
  if (selected.some((item) => item === '')) return say('l-result', 'Escolha uma resposta para cada sinal. Se ainda não foi conversado, selecione a opção “não informado” correspondente.');
  const fit = Number($('l-fit').value), urgency = Number($('l-urgency').value), decision = Number($('l-decision').value), budget = Number($('l-budget').value);
  if (name.length > 120 || role.length > 120 || email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) || company.length > 160 || need.length > 400 || !Number.isFinite(value) || value < 0 || value > 1e12) return say('l-result', 'Confira contato, e-mail e valor estimado; o limite de valor é R$ 1 trilhão.');
  const fitPoints = leadPoints(fit,'fit'), urgencyPoints = leadPoints(urgency,'urgency'), decisionPoints = leadPoints(decision,'decision'), budgetPoints = leadPoints(budget,'budget');
  const score = Math.round(fitPoints + urgencyPoints + decisionPoints + budgetPoints);
  const recommendation = leadRecommendation(fit, urgency, decision, budget);
  evaluatedLead = { id: crypto.randomUUID(), name, role, email, company, value, need, source: $('l-source').value, fit, urgency, decision, budget, score, weights:{...leadWeights}, nextStep: recommendation, createdAt: new Date().toISOString() };
  $('l-result').textContent = `Sinais de qualificação: ${score}/100\nAderência observada: ${fitPoints.toFixed(1)}/${leadWeights.fit}\nPrazo informado: ${urgencyPoints.toFixed(1)}/${leadWeights.urgency}\nPapel na decisão: ${decisionPoints.toFixed(1)}/${leadWeights.decision}\nOrçamento conversado: ${budgetPoints.toFixed(1)}/${leadWeights.budget}\n\nPróxima pergunta ou ação: ${recommendation}\n\nO total descreve os sinais informados; não é uma previsão de fechamento.`;
  $('l-save').hidden = false;
  window.kitOfferNext?.($('l-result'));
}); }
if (document.getElementById("l-save")) { $('l-save').addEventListener('click', () => {
  if (!evaluatedLead) return;
  const leadKey = leadStableKey(evaluatedLead);
  const record = { id: `lead_${leadKey}`, leadId: leadKey, leadKey, name: evaluatedLead.name, company: evaluatedLead.company, role: evaluatedLead.role, email: evaluatedLead.email, need: evaluatedLead.need, leadSource: evaluatedLead.source, leadScore: evaluatedLead.score, fit: evaluatedLead.fit, urgency: evaluatedLead.urgency, decision: evaluatedLead.decision, budget: evaluatedLead.budget, opportunityValue: evaluatedLead.value, stage: 'Qualificação', action: evaluatedLead.nextStep, date: addDaysISO(todayISO(), evaluatedLead.score >= 75 ? 1 : 3), lastContactDate: todayISO(), staleAfterDays: 7, priority: evaluatedLead.score < 50 ? 'alta' : 'normal', source: 'lead-qualification' };
  record.qualificationWeights = { ...evaluatedLead.weights };
  const result = createOpportunity(record);
  $('l-save').hidden = true;
  say('l-result', `Qualificação salva na agenda única ${storageDescription()} como oportunidade em etapa de qualificação. Próximo passo: ${result.entry.action}`);
  renderLeads(); window.kitNavigateToTool?.('tool-followup');
}); }
if (document.getElementById("l-list")) { $('l-list').addEventListener('click', (event) => {
  if (event.target.dataset.leadOpen) window.kitNavigateToTool?.('tool-followup');
}); }
if (document.getElementById("l-result")) { migrateLegacyLeads(); }
if (document.getElementById("l-result")) { renderLeads(); }
if (document.getElementById('l-name')) for (const id of ['l-name','l-role','l-email','l-company','l-need','l-value','l-source','l-fit','l-urgency','l-decision','l-budget']) {
  $(id).addEventListener('input',()=>{ evaluatedLead=null; $('l-save').hidden=true; });
}

// CSV parser with quoted fields and escaped quotes.
function detectCSVDelimiter(text) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') i++;
      else quoted = !quoted;
    } else if (!quoted && (ch === '\n' || ch === '\r')) break;
    else if (!quoted && Object.hasOwn(counts, ch)) counts[ch]++;
  }
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
}
function parseCSV(text, delimiter = ',') {
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (ch === '"') quoted = false; else field += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(field); if (row.length >= 200) throw new Error('O arquivo pode ter no máximo 200 colunas.'); field = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(field); if (row.some((v) => v.trim())) rows.push(row); if (rows.length > 20001) throw new Error('O arquivo excede o limite de 20.000 linhas.'); row = []; field = ''; }
    else field += ch;
    if (field.length > 100000) throw new Error('Um campo excede o limite de 100.000 caracteres.');
  }
  if (quoted) throw new Error('CSV inválido: campo entre aspas não foi fechado.');
  row.push(field); if (row.some((v) => v.trim())) rows.push(row);
  if (rows.length > 20001) throw new Error('O arquivo excede o limite de 20.000 linhas.');
  return rows;
}
function quoteCSV(value) {
  let s = String(value ?? '');
  // Spreadsheet programs may ignore leading whitespace and invisible characters.
  if (/^[\s\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f]*[=+\-@＝＋－＠]/u.test(s) || /^[\t\r\n]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
function downloadCSV(rows, name) {
  const blob = new Blob(['\uFEFF' + rows.map((row) => row.map(quoteCSV).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
let importRows = null, rejectedRows = null, crmRows = [];
if (document.getElementById("csv-file")) { $('csv-file').addEventListener('change', async (event) => {
  const file = event.target.files[0]; if (!file) return;
  $('csv-download').hidden = true; $('csv-download-rejected').hidden = true; $('csv-preview').replaceChildren(); importRows = null; rejectedRows = null;
  if (file.size > 10 * 1024 * 1024) return say('csv-result', 'O arquivo excede o limite de 10 MB.');
  let rows; try { const text = await file.text(); rows = parseCSV(text, detectCSVDelimiter(text)); } catch (error) { return say('csv-result', error.message); }
  if (rows.length < 2) return say('csv-result', 'O CSV precisa ter um cabeçalho e pelo menos uma linha.');
  const header = rows[0].map((h) => h.trim()), normalized = header.map((h) => h.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''));
  if (header.some((h) => !h) || new Set(normalized).size !== normalized.length) return say('csv-result', 'O cabeçalho tem colunas vazias ou repetidas. Ajuste os nomes e tente novamente.');
  const emailIndex = normalized.findIndex((h) => /^(email|emailprincipal|emailcorporativo)$/.test(h));
  const phoneIndex = normalized.findIndex((h) => /^(telefone|celular|phone|mobile|whatsapp)$/.test(h));
  const cnpjIndex = normalized.findIndex((h) => /^(cnpj|documento)$/.test(h));
  const nameIndex = normalized.findIndex((h) => /^(nome|contato|name|contact|lead)$/.test(h));
  const companyIndex = normalized.findIndex((h) => /^(empresa|company|account|organizacao)$/.test(h));
  if (emailIndex < 0 && cnpjIndex < 0 && phoneIndex < 0 && !(nameIndex >= 0 && companyIndex >= 0)) return say('csv-result', 'Não encontrei colunas para identificar e deduplicar contatos. Inclua e-mail, CNPJ, telefone ou nome e empresa no cabeçalho.');
  const seen = new Set(), cleaned = [header], rejected = [header.concat(['linha_origem', 'motivo'])];
  let duplicateCount = 0, invalidCount = 0, empty = 0, inconsistent = 0;
  for (let index = 1; index < rows.length; index++) {
    const source = rows[index].map((v) => v.trim());
    if (!source.some(Boolean)) { empty++; continue; }
    let reason = '';
    if (source.length !== header.length) { reason = `Quantidade de colunas diferente do cabeçalho (${source.length} recebidas, ${header.length} esperadas)`; inconsistent++; }
    const row = header.map((_, i) => source[i] || '');
    if (!reason && emailIndex >= 0 && row[emailIndex] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row[emailIndex])) { reason = 'E-mail inválido'; invalidCount++; }
    const documentKey = cnpjIndex >= 0 ? row[cnpjIndex].toUpperCase().replace(/[^0-9A-Z]/g, '') : '';
    const phoneKey = phoneIndex >= 0 ? row[phoneIndex].replace(/\D/g, '') : '';
    const contactName = nameIndex >= 0 ? normalizeSearch(row[nameIndex]) : '';
    const companyName = companyIndex >= 0 ? normalizeSearch(row[companyIndex]) : '';
    const key = emailIndex >= 0 && row[emailIndex] ? `email:${row[emailIndex].toLocaleLowerCase('pt-BR')}` : documentKey ? `cnpj:${documentKey}` : phoneKey ? `fone:${phoneKey}` : contactName && companyName ? `contato:${contactName}|${companyName}` : '';
    if (!reason && !key) reason = 'Contato sem identificador para deduplicação';
    if (!reason && key && seen.has(key)) { reason = 'Contato duplicado'; duplicateCount++; }
    if (reason) { rejected.push(row.concat([String(index + 1), reason])); continue; }
    if (key) seen.add(key);
    if (emailIndex >= 0 && row[emailIndex]) row[emailIndex] = row[emailIndex].toLocaleLowerCase('pt-BR');
    if (phoneIndex >= 0 && row[phoneIndex]) row[phoneIndex] = row[phoneIndex].replace(/\D/g, '');
    if (cnpjIndex >= 0 && row[cnpjIndex]) row[cnpjIndex] = row[cnpjIndex].toUpperCase().replace(/[^0-9A-Z]/g, '');
    cleaned.push(row);
  }
  importRows = cleaned; rejectedRows = rejected.length > 1 ? rejected : null;
  $('csv-download').hidden = cleaned.length < 2; $('csv-download-rejected').hidden = !rejectedRows;
  if (cleaned.length > 1) window.kitOfferNext?.($('csv-preview'));
  const preview = $('csv-preview');
  const table = document.createElement('table'); table.className = 'data-preview';
  const head = document.createElement('tr');
  for (const label of header.slice(0, 6)) { const th = document.createElement('th'); th.textContent = label; head.append(th); }
  const thead = document.createElement('thead'); thead.append(head); table.append(thead);
  const body = document.createElement('tbody');
  for (const row of cleaned.slice(1, 7)) { const tr = document.createElement('tr'); for (const value of row.slice(0, 6)) { const td = document.createElement('td'); td.textContent = value; tr.append(td); } body.append(tr); }
  table.append(body); preview.append(table);
  const cleanCount=cleaned.length-1;
  say('csv-result', `${file.name}\n${cleanCount} ${cleanCount===1?'contato':'contatos'} no arquivo limpo · ${duplicateCount} ${duplicateCount===1?'duplicado separado':'duplicados separados'} · ${invalidCount} ${invalidCount===1?'e-mail inválido':'e-mails inválidos'} · ${inconsistent} ${inconsistent===1?'linha com colunas desalinhadas':'linhas com colunas desalinhadas'} · ${empty} ${empty===1?'linha vazia ignorada':'linhas vazias ignoradas'}${cleaned[0].length > 6 ? '\nA prévia mostra as 6 primeiras colunas; o arquivo baixado mantém todas.' : ''}`);
}); }
if (document.getElementById("csv-download")) { $('csv-download').addEventListener('click', () => { if (importRows) downloadCSV(importRows, 'contatos-limpos.csv'); }); }
if (document.getElementById("csv-download-rejected")) { $('csv-download-rejected').addEventListener('click', () => { if (rejectedRows) downloadCSV(rejectedRows, 'contatos-para-revisar.csv'); }); }

// Follow-up reminders persisted in browser storage.
function renderFollowups() {
  if (!$('f-list')) return;
  const entries = readStore('followups').filter((x) => typeof x.name === 'string' && typeof x.action === 'string' && typeof x.id === 'string' && validISODate(x.date) && ['normal', 'alta', 'baixa'].includes(x.priority || 'normal'));
  const filter = $('f-filter').value, today = todayISO();
  const daysSinceContact = (item) => item.lastContactDate && validISODate(item.lastContactDate) ? Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${item.lastContactDate}T00:00:00Z`)) / 86400000) : 0;
  const isStale = (item) => !item.done && Number.isInteger(Number(item.staleAfterDays)) && daysSinceContact(item) >= Number(item.staleAfterDays);
  const visible = entries.filter((x) => filter === 'all' || (filter === 'done' ? x.done : filter === 'today' ? !x.done && x.date <= today : filter === 'stale' ? isStale(x) : !x.done)).sort((a, b) => Number(Boolean(a.done)) - Number(Boolean(b.done)) || a.date.localeCompare(b.date) || (a.priority === 'alta' ? -1 : b.priority === 'alta' ? 1 : 0));
  if (!visible.length) return say('f-list', entries.length ? 'Nenhuma tarefa nesta visualização.' : 'Sua agenda está vazia. Adicione aqui um retorno combinado ou uma ação com data definida.');
  $('f-list').innerHTML = visible.map((x) => {
    const days = daysSinceContact(x), stale = isStale(x), status = x.done ? (x.outcome === 'won' ? 'ganha' : x.outcome === 'lost' ? 'perdida' : 'concluída') : stale ? `sem retorno há ${days} dias` : x.date < today ? 'retorno atrasado' : x.date === today ? 'retorno hoje' : 'retorno agendado';
    const deal = x.opportunityValue ? `${brl(x.opportunityValue)} · ` : '';
    const isOpportunity = Boolean(x.stage || x.crmProvider || x.opportunityValue || x.leadId);
    return `<div class="saved-row task-row opportunity-row ${x.done ? 'is-done' : stale || x.date < today ? 'is-overdue' : ''}"><span><b>${esc(x.name)}</b>${x.company ? ` · ${esc(x.company)}` : ''}<small>${deal}${esc(x.stage || 'Relacionamento')} · último contato ${esc(x.lastContactDate || 'não informado')} · ${status} · próximo passo: ${esc(x.action)} · ${esc(x.date)} · prioridade ${esc(x.priority || 'normal')}${Number.isFinite(Number(x.leadScore)) ? ` · qualificação ${Number(x.leadScore)}/100` : ''}${x.crmProvider ? ` · origem ${esc(x.crmProvider)}` : ''}</small></span><span class="row-actions">${x.done ? `<button class="text-button" data-followup-reopen="${esc(x.id)}">Reabrir</button>` : `<button class="text-button" data-contact-followup="${esc(x.id)}">Registrar contato</button><button class="text-button" data-postpone="${esc(x.id)}">Adiar 1 dia</button><button class="text-button" data-complete-followup="${esc(x.id)}">Concluir</button>${isOpportunity ? `<button class="text-button" data-followup-outcome="won" data-followup-id="${esc(x.id)}">Marcar ganha</button><button class="text-button" data-followup-outcome="lost" data-followup-id="${esc(x.id)}">Marcar perdida</button>` : ''}` }<button class="text-button" data-delete-followup="${esc(x.id)}" aria-label="Excluir oportunidade">Excluir</button></span></div>`;
  }).join('');
}
if (document.getElementById("f-last-contact")) { $('f-last-contact').value ||= todayISO(); }
function migrateLegacyStaleOpportunities() {
  const legacy = readStore('stale'); if (!legacy.length) return;
  const entries = readStore('followups');
  for (const old of legacy) {
    if (entries.some((item) => item.legacyStaleId === old.id)) continue;
    const date = validISODate(old.date) ? old.date : todayISO(), threshold = Number.isInteger(old.threshold) && old.threshold > 0 && old.threshold <= 3650 ? old.threshold : 7;
    const outcome = ['won', 'lost'].includes(old.status) ? old.status : '';
    entries.push({ id: `stale_${String(old.id).replace(/[^A-Za-z0-9_-]/g, '_')}`, legacyStaleId: old.id, name: old.name || 'Oportunidade importada', action: old.action || 'Retomar contato e confirmar o próximo passo.', date: addDaysISO(date, threshold), priority: 'normal', done: Boolean(outcome), outcome, opportunityValue: Number(old.value) || 0, stage: old.stage || 'Descoberta', lastContactDate: date, staleAfterDays: threshold, createdAt: old.createdAt || new Date().toISOString(), source: 'legacy-stale' });
  }
  writeStore('followups', entries); writeStore('stale', []);
}
function createOpportunity(record) {
  const entries = readStore('followups');
  const index = entries.findIndex((item) => item.id === record.id || (record.leadKey && item.leadKey === record.leadKey) || (record.crmProvider && item.crmProvider === record.crmProvider && item.crmDealId === record.crmDealId));
  if (index >= 0) {
    if (record.crmProvider) entries[index] = { ...entries[index], company: record.company || entries[index].company, opportunityValue: record.opportunityValue ?? entries[index].opportunityValue, stage: record.stage || entries[index].stage, lastContactDate: record.lastContactDate || entries[index].lastContactDate, crmSnapshotAt: new Date().toISOString() };
    if (record.leadKey) {
      const current = entries[index], advanced = current.stage !== 'Qualificação';
      entries[index] = { ...current, ...record, id: current.id, stage: advanced ? current.stage : record.stage, action: advanced ? current.action : record.action, date: advanced ? current.date : record.date, done: current.done, outcome: current.outcome || '' };
    }
    writeStore('followups', entries); renderFollowups(); return { entry: entries[index], created: false };
  }
  const entry = { ...record, done: Boolean(record.done), outcome: record.outcome || '', createdAt: new Date().toISOString() };
  entries.unshift(entry); writeStore('followups', entries); renderFollowups(); return { entry, created: true };
}
function onWorkspaceSynced() { if ($('f-list')) { migrateLegacyStaleOpportunities(); renderFollowups(); } if ($('l-result')) { migrateLegacyLeads(); renderLeads(); } }
if (document.getElementById("f-list")) { window.addEventListener('kit:workspace-synced', onWorkspaceSynced); }
if (document.getElementById("f-list")) { migrateLegacyStaleOpportunities(); }
if (document.getElementById("f-filter")) { $('f-filter').addEventListener('change', renderFollowups); }
if (document.getElementById("f-add")) { $('f-add').addEventListener('click', () => {
  const name = $('f-name').value.trim(), company = $('f-company').value.trim(), action = $('f-action').value.trim(), date = $('f-date').value, lastContactDate = $('f-last-contact').value, valueText = $('f-value').value.trim(), opportunityValue = valueText ? Number(valueText) : 0, staleAfterDays = Number($('f-stale-days').value), stage = $('f-stage').value;
  if (!name || !action || !date) return say('f-list', 'Preencha cliente, ação e data.');
  if (name.length > 120 || company.length > 160 || action.length > 500 || !validISODate(date) || !validISODate(lastContactDate) || !Number.isInteger(staleAfterDays) || staleAfterDays < 1 || staleAfterDays > 3650 || !Number.isFinite(opportunityValue) || opportunityValue < 0 || opportunityValue > 1e12) return say('f-list', 'Confira os campos, os limites de valor e as datas.');
  const entries = readStore('followups'); if (entries.length >= 1000) return say('f-list', 'Limite de 1.000 oportunidades e próximos passos atingido. Exporte ou remova alguns registros.'); entries.push({ id: crypto.randomUUID(), name, company, action, date, lastContactDate, staleAfterDays, opportunityValue, stage, priority: $('f-priority').value, done: false, createdAt: new Date().toISOString() }); writeStore('followups', entries);
  $('f-name').value = ''; $('f-company').value = ''; $('f-action').value = ''; $('f-value').value = ''; $('f-last-contact').value = todayISO(); $('f-filter').value = 'open'; renderFollowups();
  window.kitOfferNext?.($('f-list'));
}); }
if (document.getElementById("f-list")) { $('f-list').addEventListener('click', (e) => {
  const postpone=e.target.dataset.postpone;
  if(postpone){
    const entries=readStore('followups').map(row=>row.id===postpone && !row.done
      ? {...row,date:addDaysISO(row.date>todayISO()?row.date:todayISO(),1)} : row);
    if(writeStore('followups',entries)) renderFollowups();
    return;
  }
  const id = e.target.dataset.deleteFollowup;
  if (id) { writeStore('followups', readStore('followups').filter((x) => x.id !== id)); renderFollowups(); renderLeads(); return; }
  const contactId = e.target.dataset.contactFollowup;
  if (contactId) { writeStore('followups', readStore('followups').map((x) => x.id === contactId ? { ...x, lastContactDate: todayISO(), date: addDaysISO(todayISO(), 3) } : x)); renderFollowups(); return; }
  const reopenId = e.target.dataset.followupReopen;
  if (reopenId) { writeStore('followups', readStore('followups').map((x) => x.id === reopenId ? { ...x, done: false, outcome: '', lastContactDate: todayISO(), date: addDaysISO(todayISO(), 1) } : x)); renderFollowups(); return; }
  const outcomeId = e.target.dataset.followupId, outcome = e.target.dataset.followupOutcome;
  if (outcomeId && ['won', 'lost'].includes(outcome)) { writeStore('followups', readStore('followups').map((x) => x.id === outcomeId ? { ...x, done: true, outcome, closedAt: new Date().toISOString() } : x)); renderFollowups(); return; }
  const doneId = e.target.dataset.completeFollowup;
  if (doneId) { writeStore('followups', readStore('followups').map((x) => x.id === doneId ? { ...x, done: true, completedAt: new Date().toISOString() } : x)); renderFollowups(); }
}); }
if (document.getElementById("f-list")) { renderFollowups(); }

// Meeting notes become structured decisions and due-dated follow-up tasks locally.
let meetingSummary = '', meetingTasks = [], lastMeetingRecord = null;
const meetingHistoryAction = addHistoryAction('m-result', 'meeting-notes', 'Notas organizadas', () => lastMeetingRecord);
async function requestProAI(path, payload, statusId) {
  const organizationId = sessionStorage.getItem('kit:active-organization');
  if (!organizationId) { showProAccess(statusId, 'Entre na conta e selecione uma organização para usar a IA. O modo local continua disponível.'); return null; }
  const button = $(path.includes('meeting') ? 'm-ai-summarize' : 'msg-ai-generate');
  button.disabled = true; say(statusId, 'Processando no Cloudflare Workers AI…');
  try {
    const response = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, organizationId }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if(response.status===401 || response.status===402) {
        showProAccess(statusId,response.status===401?'Entre na conta para usar a IA.':'O plano Pro libera a adaptação com IA. Você pode continuar no modo local gratuito.');
        return null;
      }
      const message = data.error || 'A geração não foi concluída. Tente novamente.';
      say(statusId, message); return null;
    }
    say(statusId, `${data.remaining} de ${data.limit} gerações de IA restantes neste ciclo.`);
    return data.result;
  } catch { say(statusId, 'Não foi possível conectar ao serviço de IA. Tente novamente.'); return null; }
  finally { button.disabled = false; }
}

if (document.getElementById("m-summarize")) { $('m-summarize').addEventListener('click', () => {
  const notes = $('m-notes').value;
  if (notes.length > 20000) return say('m-result', 'As notas podem ter no máximo 20.000 caracteres.');
  const lines = notes.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (!lines.length) return say('m-result', 'Cole as notas da reunião primeiro.');
  const groups = { 'Ações': [], 'Decisões': [], 'Riscos': [], 'Outras notas': [] }; meetingTasks = [];
  for (const line of lines) {
    const match = line.match(/^(a[cç][aã]o|decis[aã]o|risco)\s*:\s*(.*)$/i);
    if (!match) { groups['Outras notas'].push(line); continue; }
    const kind = match[1].toLocaleLowerCase('pt-BR').startsWith('a') ? 'Ações' : match[1].toLocaleLowerCase('pt-BR').startsWith('d') ? 'Decisões' : 'Riscos';
    let text = match[2].trim(), owner = '', due = '';
    const ownerMatch = text.match(/(?:\||;|—)\s*(?:respons[aá]vel|dono)\s*:\s*([^|;—]+)/i);
    const dueMatch = text.match(/(?:\||;|—)\s*prazo\s*:\s*([^|;—]+)/i);
    if (ownerMatch) owner = ownerMatch[1].trim().slice(0, 120);
    if (dueMatch) due = normalizeCRMDate(dueMatch[1].trim());
    text = text.replace(/\s*(?:\||;|—)\s*(?:respons[aá]vel|dono)\s*:\s*[^|;—]+/ig, '').replace(/\s*(?:\||;|—)\s*prazo\s*:\s*[^|;—]+/ig, '').trim();
    if (kind === 'Ações') { groups[kind].push(`${text}${owner ? ` · responsável: ${owner}` : ''}${due ? ` · prazo: ${due}` : ' · prazo não informado (sugerido para amanhã)'}`); meetingTasks.push({ action: text, owner, date: due && due >= todayISO() ? due : addDaysISO(todayISO(), 1), originalDue: due, suggestedDue: !due }); }
    else groups[kind].push(text);
  }
  meetingSummary = Object.entries(groups).filter(([, items]) => items.length).map(([heading, items]) => `${heading}\n${items.map((x) => `• ${x}`).join('\n')}`).join('\n\n');
  say('m-result', meetingSummary);
  $('m-create-tasks').hidden = meetingTasks.length === 0; $('m-copy').hidden = false;
  lastMeetingRecord = { meeting: $('m-client').value.trim(), summary: meetingSummary }; meetingHistoryAction.markReady();
}); }
if (document.getElementById("m-create-tasks")) { $('m-create-tasks').addEventListener('click', async () => {
  const meeting = $('m-client').value.trim() || 'Reunião comercial';
  if (!meetingTasks.length) return;
  const followups = readStore('followups');
  if (meetingTasks.length > 100 || meetingTasks.some((task) => !task.action?.trim() || task.action.length > 500 || !validISODate(task.date))) return say('m-result', 'Revise a lista: cada ação precisa ter descrição e data válida; o limite é de 100 tarefas por reunião.');
  const sourceMeetingId = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(meetingSummary)).then((bytes) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join(''));
  if (followups.some((entry) => entry.sourceMeetingId === sourceMeetingId && entry.name === meeting)) return say('m-result', 'As tarefas desta reunião já foram adicionadas à agenda.');
  if (followups.length + meetingTasks.length > 1000) return say('m-result', 'Limite de tarefas atingido. Exclua algumas antes de criar as ações da reunião.');
  for (const task of meetingTasks) followups.push({ id: crypto.randomUUID(), sourceMeetingId, name: meeting, action: `${task.action}${task.owner ? ` (responsável: ${task.owner})` : ''}${task.suggestedDue ? ' (prazo sugerido para amanhã; confirme)' : ''}${task.originalDue && task.originalDue < todayISO() ? ` — prazo original vencido em ${task.originalDue}` : ''}`, date: task.date, priority: task.originalDue && task.originalDue < todayISO() ? 'alta' : 'normal', done: false, createdAt: new Date().toISOString() });
  writeStore('followups', followups); if ($('f-filter')) $('f-filter').value = 'open'; renderFollowups();
  say('m-result', `${meetingTasks.length} tarefa(s) adicionada(s) à agenda. ${meetingSummary}`);
  window.kitNavigateToTool?.('tool-followup');
}); }
if (document.getElementById("m-copy")) { $('m-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(meetingSummary); say('m-copy', 'Copiado ✓'); } catch { say('m-result', 'Não foi possível acessar a área de transferência neste navegador.'); } }); }
if (document.getElementById("m-ai-summarize")) { $('m-ai-summarize').addEventListener('click', async () => {
  const notes = $('m-notes').value, client = $('m-client').value.trim();
  if (!notes.trim()) return say('m-ai-status', 'Cole as notas da reunião primeiro.');
  if (new TextEncoder().encode(notes).length > 14000 || client.length > 120) return say('m-ai-status', 'As notas podem ter até 14 KB e o nome da reunião até 120 caracteres.');
  const result = await requestProAI('/api/ai/meeting-summary', { notes, client }, 'm-ai-status');
  if (!result) return;
  const groups = [['Resumo', result.summary ? [result.summary] : []], ['Ações', (result.actions || []).map(item => `${item.task}${item.owner ? ` · responsável: ${item.owner}` : ''}${item.due ? ` · prazo informado: ${item.due}` : ' · prazo não informado'}`)], ['Decisões', result.decisions || []], ['Riscos', result.risks || []], ['Perguntas em aberto', result.openQuestions || []]].filter(([, items]) => items.length);
  meetingSummary = groups.map(([heading, items]) => `${heading}\n${items.map(item => `• ${item}`).join('\n')}`).join('\n\n');
  const today = todayISO();
  meetingTasks = (result.actions || []).map(item => { const due = item.due ? normalizeCRMDate(item.due) : ''; const usableDue = due && due >= today ? due : ''; return { action: item.task, owner: item.owner || '', date: usableDue || addDaysISO(today, 1), originalDue: due, suggestedDue: !due }; });
  say('m-result', meetingSummary || 'Não há tópicos para mostrar.'); $('m-create-tasks').hidden = meetingTasks.length === 0; $('m-copy').hidden = false;
  lastMeetingRecord = { meeting: client, summary: meetingSummary }; meetingHistoryAction.markReady();
}); }

// Contextual messages with a concrete CTA; WhatsApp opens only after the user asks.
let generatedMessage = '', lastMessageRecord = null;
const messageHistoryAction = addHistoryAction('msg-result', 'message-draft', 'Rascunho de mensagem', () => lastMessageRecord);
if (document.getElementById("msg-generate")) { $('msg-generate').addEventListener('click', () => {
  const channel = $('msg-channel').value, kind = $('msg-kind').value, name = $('msg-name').value.trim(), company = $('msg-company').value.trim(), context = $('msg-context').value.trim(), cta = $('msg-cta').value.trim();
  if (!name || !company || !context) return say('msg-result', 'Informe contato, assinatura e o assunto concreto da conversa para evitar uma mensagem genérica.');
  if (name.length > 120 || company.length > 120 || context.length > 300 || cta.length > 240) return say('msg-result', 'Confira os limites dos campos: 120 caracteres para nomes, 300 para contexto e 240 para o próximo passo.');
  const first = `Olá, ${name}, tudo bem?`;
  const bodies = {
    followup: `Retomo nossa conversa sobre ${context}. Queria entender como isso avançou e se surgiu alguma dúvida que eu possa esclarecer.`,
    proposal: `Como combinado, envio a proposta para ${context}. Deixei o escopo e as condições organizados para facilitar a revisão.`,
    meeting: `Quero mostrar, em uma demonstração breve, como podemos tratar ${context}. Posso sugerir alguns horários para você?`,
    postmeeting: `Obrigado pela conversa. Registrei os pontos sobre ${context} e quero confirmar se entendi corretamente o que é mais importante para vocês.`,
    decision: `Estou acompanhando a decisão sobre ${context}. Existe alguma informação pendente ou pessoa que devemos incluir para conseguir avançar?`,
    nurture: `Encontrei um material relacionado a ${context} e achei que poderia ajudar na avaliação. Se for útil, posso destacar os trechos mais relevantes para o seu cenário.`,
  };
  const next = cta || 'Se fizer sentido, me diga qual próximo passo funciona melhor para você.';
  const subjects = { followup: 'Próximos passos', proposal: 'Proposta comercial', meeting: 'Demonstração', postmeeting: 'Resumo da nossa conversa', decision: 'Decisão e próximos passos', nurture: 'Material sobre o tema' };
  generatedMessage = channel === 'E-mail' ? `Assunto: ${subjects[kind]} — ${context}\n\n${first}\n\n${bodies[kind]}\n\n${next}\n\nAbraços,\n${company}` : `${first}\n\n${bodies[kind]}\n\n${next}\n\n${company}`;
  say('msg-result', generatedMessage); $('msg-count').textContent = `${generatedMessage.length} caracteres · Revise o tom, as informações e o próximo passo antes de enviar.`;
  $('msg-copy').hidden = false; $('msg-open').hidden = channel !== 'WhatsApp';
  lastMessageRecord = { channel, kind, recipient: name, signature: company, context, nextStep: next, draft: generatedMessage }; messageHistoryAction.markReady();
}); }
if (document.getElementById("msg-copy")) { $('msg-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(generatedMessage); say('msg-copy', 'Copiado ✓'); } catch { say('msg-result', 'Não foi possível acessar a área de transferência neste navegador.'); } }); }
if (document.getElementById("msg-open")) { $('msg-open').addEventListener('click', () => { if (generatedMessage) window.open(`https://wa.me/?text=${encodeURIComponent(generatedMessage)}`, '_blank', 'noopener,noreferrer'); }); }
if (document.getElementById("msg-ai-generate")) { $('msg-ai-generate').addEventListener('click', async () => {
  const payload = { channel: $('msg-channel').value, purpose: $('msg-kind').value, recipient: $('msg-name').value.trim(), signature: $('msg-company').value.trim(), context: $('msg-context').value.trim(), nextStep: $('msg-cta').value.trim() };
  if (!payload.recipient || !payload.signature || !payload.context) return say('msg-ai-status', 'Informe destinatário, assinatura e contexto antes de gerar.');
  const result = await requestProAI('/api/ai/message-draft', payload, 'msg-ai-status');
  if (!result) return;
  generatedMessage = payload.channel === 'E-mail' ? `Assunto: ${result.subject}\n\n${result.body}\n\n${payload.signature}` : `${result.body}\n\n${payload.signature}`;
  say('msg-result', generatedMessage); $('msg-count').textContent = `${generatedMessage.length} caracteres · Revise nomes, fatos e próximo passo antes de enviar.`;
  $('msg-copy').hidden = false; $('msg-open').hidden = payload.channel !== 'WhatsApp';
  lastMessageRecord = { ...payload, draft: generatedMessage }; messageHistoryAction.markReady();
}); }

// Goal dashboard shows pace, gap, and pipeline coverage, then stores named snapshots.
function renderGoalScenarios() {
  if (!$('g-scenarios')) return;
  const scenarios = readStore('goal-scenarios').filter((x) => typeof x.id === 'string' && typeof x.name === 'string' && Number.isFinite(x.goal) && Number.isFinite(x.percent) && Number.isFinite(x.sold));
  $('g-scenarios-title').textContent = `Cenários salvos ${storageDescription()}`;
  $('g-export').hidden = !scenarios.length;
  $('g-scenarios').innerHTML = scenarios.length ? scenarios.map((x) => `<div class="saved-row"><span><b>${esc(x.name)}</b><small>${esc(x.period)} · ${x.percent.toFixed(1)}% da meta · ${brl(x.sold)} vendidos</small></span><span class="row-actions"><button class="text-button" data-goal-load="${esc(x.id)}">Abrir</button><button class="text-button" data-goal-delete="${esc(x.id)}">Excluir</button></span></div>`).join('') : 'Nenhum cenário salvo. Calcule um resultado e salve-o para comparar períodos.';
}
const monthStart = `${todayISO().slice(0, 7)}-01`;
const monthEndDate = new Date(`${monthStart}T00:00:00Z`); monthEndDate.setUTCMonth(monthEndDate.getUTCMonth() + 1, 0);
if (document.getElementById("g-start")) { $('g-start').value = monthStart; } if (document.getElementById("g-end")) { $('g-end').value = monthEndDate.toISOString().slice(0, 10); }
function calculateGoal() {
  if ($('g-result').dataset.calculated === 'true') $('g-result').dataset.calculated = 'false';
  const [goal, sold, pipeline, conversion] = readNumbers(['g-goal', 'g-sold', 'g-pipe', 'g-conversion']) || [];
  const start = $('g-start').value, end = $('g-end').value;
  if (![goal, sold, pipeline, conversion].every(Number.isFinite) || goal <= 0 || [goal, sold, pipeline].some((v) => v < 0 || v > 1e12) || conversion < 0 || conversion > 100 || !validISODate(start) || !validISODate(end) || end < start) return say('g-result', 'Informe uma meta positiva, valores válidos, conversão de 0 a 100% e um período coerente.');
  const percent = sold / goal * 100, remaining = Math.max(0, goal - sold), weighted = pipeline * conversion / 100;
  const daysTotal = Math.max(1, Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1);
  const currentDate = todayISO(), daysElapsed = Math.min(daysTotal, Math.max(0, Math.round((Date.parse(`${currentDate}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1));
  const expected = goal * daysElapsed / daysTotal, daysLeft = Math.max(0, daysTotal - daysElapsed);
  const neededPerDay = daysLeft ? remaining / daysLeft : remaining;
  const coverage = remaining ? weighted / remaining : Infinity;
  const forecast = sold + weighted;
  const status = percent >= 100 ? 'Meta atingida.' : weighted >= remaining ? 'O pipeline ponderado cobre o valor que falta, conforme a conversão informada.' : 'O pipeline ponderado ainda não cobre o gap; aumente cobertura ou revise a conversão usada.';
  $('g-save').hidden = false;
  $('g-progress').querySelector('span').style.width = `${Math.min(100, Math.max(0, percent))}%`;
  $('g-progress').setAttribute('aria-valuenow', String(Math.min(100, Math.max(0, percent))));
  $('g-result').dataset.calculated = 'true';
  say('g-result', `Atingimento ${percent.toFixed(1)}% · ${brl(sold)} de ${brl(goal)}\nGap ${brl(remaining)} · Projeção simples ${brl(forecast)} (${forecast >= goal ? 'acima' : 'abaixo'} da meta)\nPipeline ponderado ${brl(weighted)} · Cobertura do gap ${Number.isFinite(coverage) ? `${coverage.toFixed(2)}×` : 'meta atingida'}\nRitmo esperado hoje ${brl(expected)} · Ritmo diário necessário daqui até o fim ${brl(neededPerDay)}\n\n${status}`);
  window.kitOfferNext?.($('g-result'));
  return { goal, sold, pipeline, conversion, percent, remaining, weighted, coverage: Number.isFinite(coverage) ? coverage : 0, forecast, start, end, daysLeft };
}
if (document.getElementById("g-calc")) { $('g-calc').addEventListener('click', calculateGoal); }
if (document.getElementById("g-save")) { $('g-save').addEventListener('click', () => {
  if ($('g-result').dataset.calculated !== 'true') return say('g-result', 'Recalcule antes de salvar o cenário.');
  const result = calculateGoal(); if (!result) return;
  const label = $('g-name').value.trim().slice(0, 100);
  if (!label) return say('g-result', 'Informe o nome do time ou da pessoa antes de salvar o cenário.');
  const scenarios = readStore('goal-scenarios');
  if (scenarios.length >= 100) return say('g-result', 'Limite de 100 cenários atingido. Exclua algum antes de salvar.');
  scenarios.unshift({ ...result, id: crypto.randomUUID(), name: label, period: `${result.start} a ${result.end}`, createdAt: new Date().toISOString() });
  writeStore('goal-scenarios', scenarios); renderGoalScenarios();
}); }
if (document.getElementById("g-scenarios")) { $('g-scenarios').addEventListener('click', (event) => {
  const id = event.target.dataset.goalDelete;
  if (id) { writeStore('goal-scenarios', readStore('goal-scenarios').filter((x) => x.id !== id)); renderGoalScenarios(); return; }
  const loadId = event.target.dataset.goalLoad;
  if (loadId) { const x = readStore('goal-scenarios').find((item) => item.id === loadId); if (x) { $('g-name').value = x.name; $('g-goal').value = x.goal; $('g-sold').value = x.sold; $('g-pipe').value = x.pipeline; $('g-conversion').value = x.conversion; $('g-start').value = x.start; $('g-end').value = x.end; calculateGoal(); } }
}); }
if (document.getElementById('g-goal')) for (const id of ['g-goal','g-sold','g-pipe','g-conversion','g-start','g-end']) $(id).addEventListener('input', () => {
  $('g-result').dataset.calculated = 'false';
  $('g-save').hidden = true;
  $('g-result').textContent = 'Dados alterados. Calcule novamente para salvar o cenário atualizado.';
});
if (document.getElementById("g-export")) { $('g-export').addEventListener('click', () => {
  const rows = readStore('goal-scenarios');
  if (!rows.length) return say('g-result', 'Salve ao menos um cenário antes de exportar.');
  downloadCSV([['cenario', 'periodo', 'meta', 'vendido', 'pipeline_aberto', 'conversao_pct', 'atingimento_pct', 'pipeline_ponderado', 'projecao'], ...rows.map((x) => [x.name, x.period, x.goal, x.sold, x.pipeline, x.conversion, x.percent.toFixed(1), x.weighted, x.forecast])], 'cenarios-de-metas.csv');
}); }
if (document.getElementById("g-scenarios")) { renderGoalScenarios(); }

// In-browser text index for selected sales materials.
let materials = [];
let materialSelection = 0;
function activeOrg() { return activeOrganizationForStorage(); }
function renderSharedMaterials(files, query) {
  const root = $('materials-shared-result'); root.replaceChildren();
  if (!files.length) { root.textContent = query ? 'Nenhum arquivo compartilhado corresponde à busca.' : 'A biblioteca desta organização ainda não tem arquivos.'; return; }
  for (const file of files) {
    const row = document.createElement('article'); row.className = 'saved-row material-hit';
    const copy = document.createElement('div'); const title = document.createElement('strong'); title.textContent = file.filename;
    const meta = document.createElement('small'); meta.textContent = `Enviado em ${new Date(file.uploadedAt).toLocaleString('pt-BR')}`; copy.append(title, meta);
    if (file.excerpt) { const excerpt = document.createElement('p'); excerpt.textContent = file.excerpt; copy.append(excerpt); }
    const actions = document.createElement('span'); actions.className = 'row-actions';
    const download = document.createElement('a'); download.className = 'text-button'; download.href = `/api/materials/${encodeURIComponent(file.id)}?organizationId=${encodeURIComponent(activeOrg())}`; download.textContent = 'Baixar'; actions.append(download);
    if (file.canDelete) { const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'text-button'; remove.textContent = 'Remover'; remove.addEventListener('click', async () => { if (!confirm(`Remover ${file.filename} da biblioteca da equipe?`)) return; const response = await fetch(`/api/materials/${encodeURIComponent(file.id)}?organizationId=${encodeURIComponent(activeOrg())}`, { method: 'DELETE', credentials: 'same-origin' }); if (response.ok) loadSharedMaterials($('materials-query').value.trim()); else say('materials-share-status', 'Não foi possível remover o arquivo.'); }); actions.append(remove); }
    row.append(copy, actions); root.append(row);
  }
}
async function loadSharedMaterials(query = '') {
  const organizationId = activeOrg(); if (!organizationId) { say('materials-share-status', 'Entre na sua conta e selecione uma organização para acessar a biblioteca compartilhada.'); return; }
  say('materials-share-status', 'Carregando biblioteca da organização…');
  try { const params = new URLSearchParams({ organizationId }); if (query) params.set('q', query); const response = await fetch(`/api/materials?${params}`, { credentials: 'same-origin', cache: 'no-store' }); const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Biblioteca indisponível.'); renderSharedMaterials(data.files || [], query); say('materials-share-status', `${data.files?.length || 0} arquivo(s) na organização. Busca indexada; até 100 arquivos compartilhados.`); }
  catch (error) { say('materials-share-status', error.message || 'Não foi possível carregar a biblioteca.'); }
}
if (document.getElementById("materials-files")) { $('materials-files').addEventListener('change', async (e) => {
  const selection = ++materialSelection;
  const files = [...e.target.files];
  materials = []; $('materials-share').disabled = true; $('materials-search').disabled = true;
  if (files.length > 100 || files.some((f) => f.size > 5 * 1024 * 1024) || files.reduce((n, f) => n + f.size, 0) > 25 * 1024 * 1024) { materials = []; $('materials-mode').disabled = true; $('materials-search').disabled = true; $('materials-share').disabled = true; return say('materials-result', 'Selecione até 100 arquivos, com no máximo 5 MB cada e 25 MB no total.'); }
  say('materials-result', 'Extraindo texto dos arquivos…');
  try {
    const extracted = [];
    for (const file of files) {
      if (!window.kitExtractMaterial) await new Promise((resolve, reject) => {
        const ready = () => { clearTimeout(timeout); resolve(); };
        const timeout = setTimeout(() => { window.removeEventListener('kit:material-extraction-ready', ready); reject(new Error('Não foi possível carregar o leitor. Atualize a página e tente novamente.')); }, 15000);
        window.addEventListener('kit:material-extraction-ready', ready, { once: true });
      });
      const text = await window.kitExtractMaterial(file);
      if (!text.trim()) throw new Error(`${file.name} não contém texto pesquisável. PDFs digitalizados precisam de OCR.`);
      extracted.push({ name: file.name.slice(0, 255), text, file });
    }
    if (selection !== materialSelection) return;
    materials = extracted;
  } catch (error) {
    if (selection !== materialSelection) return;
    return say('materials-result', error.message || 'Não foi possível ler os arquivos. Confira os formatos e tente novamente.');
  }
  $('materials-mode').disabled = !files.length; $('materials-search').disabled = !files.length;
  say('materials-result', `${materials.length} arquivos carregados em memória nesta sessão. Digite termos para encontrar materiais e trechos correspondentes.`);
  $('materials-share').disabled = !files.length || !activeOrg();
}); }
if (document.getElementById("materials-share")) { $('materials-share').addEventListener('click', async () => {
  if (!activeOrg() || !materials.length) return say('materials-share-status', 'Entre na sua conta, selecione uma organização e escolha os arquivos primeiro.');
  $('materials-share').disabled = true;
  try {
    for (let index = 0; index < materials.length; index++) {
      const item = materials[index], body = new FormData(); body.append('file', item.file, item.name);
      if (/\.(pdf|docx)$/i.test(item.name)) body.append('searchText', item.text.slice(0, 200000));
      say('materials-share-status', `Enviando ${index + 1} de ${materials.length}: ${item.name}…`);
      const response = await fetch(`/api/materials?organizationId=${encodeURIComponent(activeOrg())}`, { method: 'POST', credentials: 'same-origin', body }); const data = await response.json(); if (!response.ok) throw new Error(data.error || `Não foi possível enviar ${item.name}.`);
    }
    say('materials-share-status', `${materials.length} arquivo(s) enviados à biblioteca da organização.`); await loadSharedMaterials('');
  } catch (error) { say('materials-share-status', error.message || 'O envio foi interrompido. Os arquivos já enviados continuam na biblioteca.'); await loadSharedMaterials(''); }
  finally { $('materials-share').disabled = false; }
}); }
if (document.getElementById("materials-library-refresh")) { $('materials-library-refresh').addEventListener('click', () => loadSharedMaterials('')); }
if (document.getElementById("materials-share")) { window.addEventListener('kit:organization-changed', () => { $('materials-share').disabled = !materials.length || !activeOrg(); loadSharedMaterials(''); }); }
if (document.getElementById("materials-search-shared")) { $('materials-search-shared').addEventListener('click', () => { const query = $('materials-query').value.trim(); if (query.length < 2) return say('materials-share-status', 'Digite ao menos dois caracteres para buscar na biblioteca.'); loadSharedMaterials(query); }); }
function normalizeSearch(value) { return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR'); }
function searchMaterials() {
  const raw = $('materials-query').value.trim().replace(/^"|"$/g, '');
  if (!raw) return say('materials-result', 'Digite uma palavra ou uma frase para buscar.');
  const terms = [...new Set(raw.split(/\s+/).map(normalizeSearch).filter(Boolean))];
  const mode = $('materials-mode').value;
  const hits = materials.map((file) => {
    const content = normalizeSearch(file.text), filename = normalizeSearch(file.name);
    const found = terms.filter((term) => content.includes(term));
    const fileMatch = terms.some((term) => filename.includes(term));
    return { ...file, content, filename, found, fileMatch, score: found.reduce((sum, term) => sum + (content.match(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length, 0) };
  }).filter((file) => mode === 'all' ? terms.every((term) => file.content.includes(term) || file.filename.includes(term)) : file.found.length || file.fileMatch).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'pt-BR'));
  const result = $('materials-result'); result.replaceChildren();
  if (!hits.length) { result.textContent = 'Nenhum arquivo contém os termos consultados.'; return; }
  const summary = document.createElement('p'); summary.className = 'tool-help'; summary.textContent = `${hits.length} arquivo(s) encontrado(s). ${mode === 'all' ? 'Todos os termos precisam aparecer no arquivo.' : 'Basta um dos termos aparecer.'}`; result.append(summary);
  for (const file of hits.slice(0, 100)) {
    const row = document.createElement('article'); row.className = 'material-hit';
    const title = document.createElement('h4'); title.textContent = file.name;
    const count = document.createElement('small'); count.textContent = file.score ? `${file.score} ocorrência(s) · ${file.found.length}/${terms.length} termos` : 'Correspondência no nome do arquivo';
    row.append(title, count);
    let cursor = 0, snippets = 0;
    for (const term of terms) {
      const index = file.content.indexOf(term, cursor);
      if (index < 0 || snippets >= 3) continue;
      const from = Math.max(0, index - 90), to = Math.min(file.text.length, index + term.length + 140);
      const snippet = document.createElement('p'); snippet.textContent = `${from ? '…' : ''}${file.text.slice(from, to).replace(/\s+/g, ' ')}${to < file.text.length ? '…' : ''}`;
      row.append(snippet); cursor = index + term.length; snippets++;
    }
    result.append(row);
  }
  if (hits.length > 100) { const note = document.createElement('p'); note.textContent = `Exibindo 100 de ${hits.length} arquivos.`; result.append(note); }
}
if (document.getElementById("materials-search")) { $('materials-search').addEventListener('click', searchMaterials); }
if (document.getElementById("materials-query")) { $('materials-query').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (materials.length) searchMaterials(); else $('materials-search-shared').click(); } }); }

// UTM-aware short links, with D1-backed per-owner click counters on Cloudflare.
async function refreshLinks() {
  try {
    const response = await fetch('/api/links', { cache: 'no-store' });
    if (!response.ok) { say('short-result', 'Os links não puderam ser carregados. Tente novamente.'); return; }
    const items = await response.json();
    const scope = response.headers.get('X-Link-Scope') === 'workspace' ? 'desta organização' : 'deste navegador';
    const clicks = items.reduce((sum, item) => sum + (Number(item.clicks) || 0), 0);
    say('short-stats', `${items.length} links ${scope} · ${clicks} cliques registrados`);
    $('short-result').innerHTML = items.length ? items.map((x) => `<div class="saved-row"><span><a href="/r/${encodeURIComponent(x.code)}" target="_blank" rel="noopener noreferrer">${location.origin}/r/${esc(x.code)}</a><small>${esc(x.url)} · ${Number(x.clicks) || 0} cliques</small></span><button class="text-button" data-copy-link="${esc(x.code)}">Copiar</button></div>`).join('') : `Os links criados aparecem aqui e ficam associados a ${scope}.`;
  } catch { say('short-result', 'Não foi possível carregar os links agora.'); }
}
if (document.getElementById("short-create")) { $('short-create').addEventListener('click', async () => {
  let destination;
  try { destination = new URL($('short-url').value.trim()); } catch { return say('short-result', 'Informe uma URL completa começando com https://.'); }
  if (destination.protocol !== 'https:' || destination.username || destination.password || destination.hostname.length > 253) return say('short-result', 'Use uma URL HTTPS pública sem credenciais embutidas.');
  const params = [['utm_source', 'short-source'], ['utm_medium', 'short-medium'], ['utm_campaign', 'short-campaign']];
  for (const [key, id] of params) {
    const value = $(id).value.trim();
    if (value.length > Number($(id).maxLength) || /[\u0000-\u001f]/.test(value)) return say('short-result', 'Remova caracteres de controle e confira os limites dos campos de campanha.');
    if (value) destination.searchParams.set(key, value);
  }
  try {
    const response = await fetch('/api/links', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: destination.toString() }) });
    if (!response.ok) return say('short-result', await response.text());
    $('short-url').value = ''; $('short-source').value = ''; $('short-medium').value = ''; $('short-campaign').value = '';
    await refreshLinks(); say('short-stats', 'Link criado com os parâmetros informados. Envie-o ao cliente e acompanhe os cliques abaixo.');
    window.kitOfferNext?.($('short-stats'));
  } catch { say('short-result', 'Não foi possível criar o link. Tente novamente.'); }
}); }
if (document.getElementById("short-result")) { $('short-result').addEventListener('click', async (e) => { const code = e.target.dataset.copyLink; if (code) { try { await navigator.clipboard.writeText(`${location.origin}/r/${code}`); e.target.textContent = 'Copiado'; } catch { say('short-stats', 'Não foi possível acessar a área de transferência neste navegador.'); } } }); }
if (document.body.dataset.toolSlug === 'links-rastreaveis') {
  void refreshLinks();
  const refreshVisibleLinks = () => { if (!document.hidden) void refreshLinks(); };
  const linkRefreshTimer = window.setInterval(refreshVisibleLinks, 60000);
  document.addEventListener('visibilitychange', refreshVisibleLinks);
  window.addEventListener('pagehide', () => window.clearInterval(linkRefreshTimer), { once: true });
}

// Estimated payout, with base rate and accelerator shown separately.
if (document.getElementById("c-calc")) { $('c-calc').addEventListener('click', () => {
  const optionalNumber = (id) => { const value = $(id).value.trim(); return value === '' ? 0 : Number(value); };
  const sales = Number($('c-sales').value), cancelled = optionalNumber('c-cancelled'), goal = optionalNumber('c-goal'), base = Number($('c-base').value), accelerator = Number($('c-bonus').value);
  if (![sales, cancelled, goal, base, accelerator].every(Number.isFinite) || [sales, cancelled, goal].some((x) => x < 0 || x > 1e12) || cancelled > sales || base < 0 || accelerator < 0 || base > 100 || accelerator > 100) return say('c-result', 'Confira vendas, cancelamentos (que não podem exceder as vendas), meta e percentuais.');
  const eligible = sales - cancelled, excess = goal ? Math.max(0, eligible - goal) : 0, attainment = goal ? eligible / goal * 100 : null;
  const basePay = eligible * base / 100, acceleratorPay = excess * accelerator / 100, total = basePay + acceleratorPay, effective = eligible ? total / eligible * 100 : 0;
  say('c-result', `Resumo de comissão\nVendas líquidas elegíveis: ${brl(eligible)}\nAtingimento: ${attainment === null ? 'meta não informada' : `${attainment.toFixed(1)}%`} · Parcela acima da meta: ${brl(excess)}\nComissão base (${base}%): ${brl(basePay)}\nAdicional (${accelerator}% somente no excedente): ${brl(acceleratorPay)}${attainment === null ? ' · informe uma meta para calcular o adicional' : ''}\nEstimativa total: ${brl(total)} · taxa efetiva: ${effective.toFixed(2)}%\n\nEstimativa baseada nas regras preenchidas; valide a base de cálculo e as condições do plano de comissão da empresa.`);
  lastCommissionRecord = { sales, cancelled, goal, basePercent: base, acceleratorPercent: accelerator, eligible, basePay, acceleratorPay, total };
  commissionHistoryAction.markReady();
}); }
let lastCommissionRecord = null;
const commissionHistoryAction = addHistoryAction('c-result', 'commission', 'Estimativa de comissão', () => lastCommissionRecord);

// Calendar invite download; event is created locally.
function icsEscape(value) { return String(value).replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll(',', '\\,').replaceAll(';', '\\;'); }
if (document.getElementById("cal-create")) { $('cal-create').addEventListener('click', () => {
  const client = $('cal-client').value.trim(), contact = $('cal-contact').value.trim(), owner = $('cal-owner').value.trim(), email = $('cal-email').value.trim(), description = $('cal-description').value.trim(), start = $('cal-date').value, duration = Number($('cal-duration').value), begin = new Date(start);
  if (!client || client.length > 160 || !owner || owner.length > 120 || contact.length > 120 || description.length > 500 || !start || Number.isNaN(begin.getTime()) || !Number.isFinite(duration) || !Number.isInteger(duration) || duration < 15 || duration > 1440 || (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))) return say('cal-result', 'Confira cliente, contato, responsável, data, descrição, duração inteira entre 15 minutos e 24 horas e e-mail válido se houver convidado.');
  const end = new Date(begin.getTime() + duration * 60000), stamp = (d) => d.toISOString().replaceAll('-', '').replaceAll(':', '').replace(/\.\d{3}Z$/, 'Z');
  const summary = `Demonstração · ${client}${contact ? ` · ${contact}` : ''}`;
  const details = `${description || 'Demonstração comercial'}\nResponsável: ${owner}${contact ? `\nContato: ${contact}` : ''}`;
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Volup AI//Kit Comercial//PT-BR','CALSCALE:GREGORIAN','METHOD:PUBLISH','BEGIN:VEVENT',`UID:${crypto.randomUUID()}@kitvolupai.volup-gerencia.workers.dev`,`DTSTAMP:${stamp(new Date())}`,`DTSTART:${stamp(begin)}`,`DTEND:${stamp(end)}`,`SUMMARY:${icsEscape(summary)}`,`DESCRIPTION:${icsEscape(details)}`];
  if (email) lines.push(`ATTENDEE;CN=${icsEscape(contact || email)};RSVP=TRUE:mailto:${email}`);
  lines.push('END:VEVENT','END:VCALENDAR');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' })); a.download = 'demonstracao.ics'; a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  const googleDates = `${stamp(begin).replace(/Z$/, '')}/${stamp(end).replace(/Z$/, '')}`;
  $('cal-google').dataset.url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(summary)}&dates=${encodeURIComponent(googleDates)}&details=${encodeURIComponent(details)}${email ? `&add=${encodeURIComponent(email)}` : ''}`;
  $('cal-google').hidden = false;
  say('cal-result', `Convite criado para ${begin.toLocaleString('pt-BR')} até ${end.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. O arquivo .ics pode ser anexado a um e-mail ou aberto no calendário. ${email ? `Convidado: ${email}.` : 'Adicione o e-mail do cliente se quiser incluí-lo como convidado.'}`);
  lastCalendarRecord = { client, contact, owner, email, start: begin.toISOString(), end: end.toISOString(), durationMinutes: duration, description };
  calendarHistoryAction.markReady();
}); }
let lastCalendarRecord = null;
let lastCalendarOperationKey = "";
const calendarOperations = new Map();
const calendarNewButton = document.createElement('button');
calendarNewButton.type = 'button'; calendarNewButton.className = 'tool-button secondary';
calendarNewButton.textContent = 'Criar outro evento'; calendarNewButton.hidden = true;
if (document.getElementById("cal-create-connected")) { $('cal-create-connected').after(calendarNewButton); }
calendarNewButton.addEventListener('click', () => {
  calendarOperations.delete(lastCalendarOperationKey);
  try { sessionStorage.removeItem(lastCalendarOperationKey); } catch {}
  lastCalendarOperationKey = ""; calendarNewButton.hidden = true;
  say('cal-result', 'Pronto para criar outro evento.');
});
async function calendarOperationId(provider, payload) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([provider, payload])));
  const hash = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  const key = 'kit:calendar-operation:' + hash;
  let operationId = calendarOperations.get(key);
  try { operationId ||= sessionStorage.getItem(key); } catch {}
  if (!operationId) operationId = crypto.randomUUID();
  calendarOperations.set(key, operationId);
  try { sessionStorage.setItem(key, operationId); } catch {}
  lastCalendarOperationKey = key;
  return operationId;
}
const calendarHistoryAction = addHistoryAction('cal-result', 'calendar-invite', 'Convite de demonstração', () => lastCalendarRecord);
if (document.getElementById("cal-google")) { $('cal-google').addEventListener('click', () => { const url = $('cal-google').dataset.url; if (url) window.open(url, '_blank', 'noopener,noreferrer'); }); }
if (document.getElementById("cal-provider")) { $('cal-provider').addEventListener('change', async () => {
  const provider = $('cal-provider').value, org = activeOrganizationForStorage();
  $('cal-check-availability').disabled = !provider || !org; $('cal-create-connected').disabled = !provider || !org;
  if (!provider || !org) return;
  try { const response = await fetch(`/api/integrations?organizationId=${encodeURIComponent(org)}`, { credentials: 'same-origin', cache: 'no-store' }); const data = await response.json(); const connected = data.providers?.some((item) => item.id === provider && item.connected); $('cal-check-availability').disabled = !connected; $('cal-create-connected').disabled = !connected; if (!connected) say('cal-result', `Conecte ${provider === 'google' ? 'Google Calendar' : 'Outlook Calendar'} em Minha conta antes de continuar.`); }
  catch { $('cal-check-availability').disabled = true; $('cal-create-connected').disabled = true; say('cal-result', 'Não foi possível verificar a conexão do calendário.'); }
}); }
function calendarPayload() {
  const start = new Date($('cal-date').value), duration = Number($('cal-duration').value), end = new Date(start.getTime() + duration * 60000);
  if (!Number.isFinite(start.getTime()) || !Number.isInteger(duration) || duration < 15 || duration > 1440) { say('cal-result', 'Informe data e duração válida antes de consultar o calendário.'); return null; }
  const email = $('cal-email').value.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { say('cal-result', 'Confira o e-mail do contato.'); return null; }
  return { organizationId: activeOrganizationForStorage(), start: start.toISOString(), end: end.toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', subject: `Demonstração · ${$('cal-client').value.trim()}`, description: `${$('cal-description').value.trim()}\nResponsável: ${$('cal-owner').value.trim()}${$('cal-contact').value.trim() ? `\nContato: ${$('cal-contact').value.trim()}` : ''}`, email, sendInvite: $('cal-send-invite').checked };
}
if (document.getElementById("cal-check-availability")) { $('cal-check-availability').addEventListener('click', async () => {
  const payload = calendarPayload(); if (!payload) return;
  const provider = $('cal-provider').value; $('cal-check-availability').disabled = true; say('cal-result', 'Consultando horários ocupados…');
  try { const response = await fetch(`/api/integrations/${provider}/calendar/availability`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Não foi possível consultar a disponibilidade.'); const busy = provider === 'google' ? Object.values(data.result.calendars || {}).flatMap((calendar) => calendar.busy || []) : (data.result.value || []).flatMap((schedule) => schedule.scheduleItems || []); say('cal-result', busy.length ? `Este intervalo tem ${busy.length} período(s) ocupado(s). Escolha outro horário e consulte novamente.` : 'Nenhum compromisso ocupado neste intervalo. Confira a data e o fuso antes de criar o evento.'); }
  catch (error) { say('cal-result', error.message || 'Falha ao consultar o calendário.'); }
  finally { $('cal-check-availability').disabled = false; }
}); }
if (document.getElementById("cal-create-connected")) { $('cal-create-connected').addEventListener('click', async () => {
  const payload = calendarPayload(); if (!payload) return;
  if (!$('cal-client').value.trim() || !$('cal-owner').value.trim()) return say('cal-result', 'Informe cliente e responsável antes de criar o evento.');
  if (payload.sendInvite && !payload.email) return say('cal-result', 'Informe o e-mail do contato para enviar o convite.');
  calendarNewButton.hidden = true;
  const provider = $('cal-provider').value; $('cal-create-connected').disabled = true; say('cal-result', 'Criando evento no calendário…');
  try { const operationId = await calendarOperationId(provider, payload); const response = await fetch(`/api/integrations/${provider}/calendar/events`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, operationId }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Não foi possível criar o evento.'); const link = data.url ? ` ${data.url}` : ''; say('cal-result', `Evento criado no calendário conectado.${link}`); lastCalendarRecord = { ...payload, provider, eventId: data.id, eventUrl: data.url }; calendarHistoryAction.markReady(); calendarNewButton.hidden = false; }
  catch (error) { say('cal-result', (error.message || 'Falha ao criar o evento.') + ' Tente novamente sem alterar os dados para consultar a mesma operação.'); }
  finally { $('cal-create-connected').disabled = false; }
}); }

// CRM CSV mini-assistant. Deterministic lookups, not generative AI.
let crmHeaders = [], crmViewRows = [];
const crmKey = (value) => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
function crmValue(value) {
  const raw = String(value ?? '').trim().replace(/[^\d,.-]/g, '');
  if (!raw) return null;
  let number = raw;
  if (raw.includes(',') && raw.includes('.')) number = raw.lastIndexOf(',') > raw.lastIndexOf('.') ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '');
  else if (raw.includes(',')) number = /,\d{1,2}$/.test(raw) ? raw.replace(',', '.') : raw.replace(/,/g, '');
  const parsed = Number(number); return Number.isFinite(parsed) ? parsed : null;
}
function parseDelimitedCSV(text, delimiter) {
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) { if (char === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (char === '"') quoted = false; else field += char; }
    else if (char === '"') quoted = true;
    else if (char === delimiter) { row.push(field); field = ''; }
    else if (char === '\n' || char === '\r') { if (char === '\r' && text[i + 1] === '\n') i++; row.push(field); if (row.some((value) => value.trim())) rows.push(row); row = []; field = ''; if (rows.length > 20001) throw new Error('O arquivo excede 20.000 registros.'); }
    else field += char;
    if (field.length > 100000) throw new Error('Um campo excede 100.000 caracteres.');
  }
  if (quoted) throw new Error('CSV inválido: campo entre aspas não foi fechado.');
  row.push(field); if (row.some((value) => value.trim())) rows.push(row);
  if (rows.length > 20001) throw new Error('O arquivo excede 20.000 registros.');
  return rows;
}
function buildCRMRows(rows) {
  crmHeaders = rows[0].slice(0, 200).map((value) => value.trim().slice(0, 200));
  const keys = crmHeaders.map(crmKey);
  const locate = (patterns) => keys.findIndex((key) => patterns.some((pattern) => pattern.test(key)));
  const columns = {
    name: locate([/^(nome|contato|contact|lead|leadname|contactname)$/]),
    company: locate([/^(empresa|company|account|organizacao|organization|razaosocial)$/]),
    status: locate([/^(status|etapa|fase|stage|dealstage|situacao)$/]),
    owner: locate([/^(responsavel|vendedor|owner|salesrep|consultor)$/]),
    value: locate([/^(valor|value|amount|montante|dealvalue|receita|revenue)$/]),
    next: locate([/^(proximocontato|proximaatividade|followup|dataretorno|nextactivity|nextstepdate|nextcontact)$/]),
  };
  if (rows.length > 20001 || rows.slice(1).some((row) => row.some((value) => value.length > 2000) || row.length !== crmHeaders.length)) throw new Error('A exportação precisa ter até 20.000 linhas, campos de até 2.000 caracteres e a mesma quantidade de colunas em todas as linhas.');
  return rows.slice(1).filter((row) => row.some((value) => value.trim())).map((source, index) => {
    const raw = crmHeaders.map((_, column) => (source[column] || '').slice(0, 2000).trim());
    const record = { id: index, raw, fields: Object.fromEntries(crmHeaders.map((header, column) => [header, raw[column]])) };
    for (const [name, column] of Object.entries(columns)) record[name] = column < 0 ? '' : raw[column];
    record.date = normalizeCRMDate(record.next);
    record.amount = crmValue(record.value);
    return record;
  });
}
function fillCRMFilters() {
  const owners = [...new Set(crmRows.map((row) => row.owner).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const stages = [...new Set(crmRows.map((row) => row.status).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  for (const [id, values, firstLabel] of [['crm-owner', owners, 'Todos'], ['crm-stage', stages, 'Todas as etapas']]) {
    const select = $(id); select.replaceChildren(new Option(firstLabel, ''));
    for (const value of values) select.add(new Option(value, value));
  }
}
function filterCRM() {
  if (!crmRows.length) return say('crm-result', 'Carregue uma exportação CSV primeiro.');
  const view = $('crm-view').value, owner = normalizeSearch($('crm-owner').value), stage = normalizeSearch($('crm-stage').value), terms = normalizeSearch($('crm-question').value).split(/\s+/).filter(Boolean), today = todayISO(), staleDate = addDaysISO(today, -7);
  const won = (row) => /ganh|won|fechado positivo|conclu[ií]do/i.test(row.status), lost = (row) => /perdid|lost|fechado negativo/i.test(row.status), open = (row) => !won(row) && !lost(row);
  crmViewRows = crmRows.filter((row) => {
    if (owner && normalizeSearch(row.owner) !== owner) return false;
    if (stage && normalizeSearch(row.status) !== stage) return false;
    if (view === 'due' && !(row.date && row.date <= today && open(row))) return false;
    if (view === 'stale' && !(row.date && row.date <= staleDate && open(row))) return false;
    if (view === 'open' && !open(row)) return false;
    if (view === 'won' && !won(row)) return false;
    if (view === 'lost' && !lost(row)) return false;
    return terms.every((term) => normalizeSearch([row.name, row.company, row.status, row.owner, row.value, row.next, ...Object.values(row.fields)].join(' ')).includes(term));
  }).sort((a, b) => {
    if (view === 'due' || view === 'stale') return (a.date || '9999-99-99').localeCompare(b.date || '9999-99-99');
    return (b.amount ?? -Infinity) - (a.amount ?? -Infinity);
  });

  const total = crmViewRows.reduce((sum, row) => sum + (row.amount ?? 0), 0), invalidAmounts = crmViewRows.filter((row) => row.value && row.amount === null).length, overdue = crmViewRows.filter((row) => row.date && row.date < today && open(row)).length;
  $('crm-summary').innerHTML = `<div><small>Oportunidades</small><b>${crmViewRows.length}</b></div><div><small>Valores reconhecidos</small><b>${brl(total)}</b></div><div><small>Em atraso</small><b>${overdue}</b></div>${invalidAmounts ? `<p class="tool-help">${invalidAmounts} valor(es) não puderam ser interpretados e ficaram fora do total. Confira a coluna de valor no arquivo.</p>` : ''}`;
  const columns = [['company', 'Empresa'], ['name', 'Contato'], ['status', 'Etapa'], ['owner', 'Responsável'], ['value', 'Valor'], ['next', 'Próximo contato']].filter(([key]) => crmHeaders.some((header) => ({ company: /empresa|company|account|organization/i, name: /nome|contato|contact|lead/i, status: /status|etapa|fase|stage/i, owner: /responsável|responsavel|vendedor|owner|salesrep/i, value: /valor|value|amount|receita|revenue/i, next: /próximo|proximo|follow.?up|retorno|next.?activity/i })[key].test(header)));
  const selectedColumns = columns.length ? columns : crmHeaders.slice(0, 6).map((header) => [header, header]);
  const head = selectedColumns.map(([, label]) => `<th>${esc(label)}</th>`).join('');
  const body = crmViewRows.slice(0, 200).map((row) => {
    const cells = selectedColumns.map(([key]) => {
      const value = key === 'company' ? row.company : key === 'name' ? row.name : key === 'status' ? row.status : key === 'owner' ? row.owner : key === 'value' ? (row.value ? (row.amount === null ? 'Valor não reconhecido' : brl(row.amount)) : '') : key === 'next' ? row.next : row.fields[key] || '';
      return `<td>${esc(value)}</td>`;
    }).join('');
    return `<tr>${cells}<td><button class="text-button" data-crm-followup="${row.id}">Adicionar à agenda única</button>${row.provider && row.externalId ? `<button class="text-button" data-crm-qualify="${row.id}">Registrar qualificação</button>` : ''}</td></tr>`;
  }).join('');
  const connectedList = crmViewRows.every(row => row.provider && row.externalId);
  const list = connectedList ? `<div class="crm-deal-list">${crmViewRows.slice(0, 200).map(row => `<article class="crm-deal"><div><strong>${esc(row.name || row.externalId)}</strong><p>${esc([row.company, row.status, row.owner].filter(Boolean).join(' · '))}</p>${row.next ? `<p>Próximo contato: ${esc(row.next)}</p>` : ''}</div><div class="row-actions"><button class="tool-button secondary" data-crm-followup="${row.id}">Adicionar à agenda</button><button class="tool-button secondary" data-crm-qualify="${row.id}">Registrar qualificação</button></div></article>`).join('')}</div>` : `<div class="table-scroll"><table class="data-preview"><thead><tr>${head}<th>Ação</th></tr></thead><tbody>${body}</tbody></table></div>`;
  $('crm-result').innerHTML = crmViewRows.length ? `${list}${crmViewRows.length > 200 ? `<p class="tool-help">Exibindo 200 de ${crmViewRows.length}. A exportação contém todos os resultados.</p>` : ''}` : 'Nenhuma oportunidade corresponde a esses filtros.';
  $('crm-export').hidden = crmViewRows.length === 0;
  if (crmViewRows.length) window.kitOfferNext?.($('crm-result'));
}
if (document.getElementById("crm-file")) { $('crm-file').addEventListener('change', async (e) => {
  const file = e.target.files[0]; if (!file) return;
  $('crm-ask').disabled = true;
  try {
  crmRows = []; crmViewRows = []; $('crm-owner').replaceChildren(new Option('Todos', '')); $('crm-stage').replaceChildren(new Option('Todas as etapas', '')); $('crm-export').hidden = true; $('crm-summary').replaceChildren(); $('crm-result').replaceChildren(); say('crm-loaded', 'Lendo a exportação localmente…');
  if (file.size > 10 * 1024 * 1024) return say('crm-loaded', 'O arquivo excede o limite de 10 MB.');
  let text; try { text = await file.text(); } catch { return say('crm-loaded', 'Não foi possível ler o arquivo.'); }
  let rows; try { rows = parseCSV(text, detectCSVDelimiter(text)); } catch (error) { return say('crm-loaded', error.message); }
  if (rows.length < 2) return say('crm-loaded', 'CSV sem registros.');
  if (rows[0].length > 200) return say('crm-loaded', 'O arquivo tem mais de 200 colunas; remova colunas que não serão analisadas e tente novamente.');
  const headerKeys = rows[0].map(crmKey);
  if (rows[0].some((value) => !value.trim()) || new Set(headerKeys).size !== headerKeys.length) return say('crm-loaded', 'O cabeçalho tem nomes vazios ou repetidos. Corrija o CSV e tente novamente.');
  try { crmRows = buildCRMRows(rows); } catch (error) { return say('crm-loaded', error.message || 'O arquivo não pode ser consultado.'); } fillCRMFilters();
  const known = [['empresa', /empresa|company|account|organization/i], ['contato', /nome|contato|contact|lead/i], ['etapa', /status|etapa|fase|stage/i], ['responsável', /responsável|responsavel|vendedor|owner/i], ['valor', /valor|value|amount|receita|revenue/i], ['próximo contato', /próximo|proximo|follow.?up|retorno|next.?activity/i]].filter(([, pattern]) => crmHeaders.some((header) => pattern.test(header))).map(([name]) => name);
  say('crm-loaded', `${file.name} · ${crmRows.length} registros lidos. Campos reconhecidos: ${known.length ? known.join(', ') : 'nenhum campo padrão; a busca ainda consulta todas as colunas.'}`);
  filterCRM();
  } finally { $('crm-ask').disabled = false; }
}); }
if (document.getElementById("crm-ask")) { $('crm-ask').addEventListener('click', filterCRM); }
if (document.getElementById("crm-view")) { $('crm-view').addEventListener('change', filterCRM); }
if (document.getElementById("crm-owner")) { $('crm-owner').addEventListener('change', filterCRM); }
if (document.getElementById("crm-stage")) { $('crm-stage').addEventListener('change', filterCRM); }
if (document.getElementById("crm-question")) { $('crm-question').addEventListener('keydown', (event) => { if (event.key === 'Enter') filterCRM(); }); }
if (document.getElementById("crm-export")) { $('crm-export').addEventListener('click', () => { if (crmViewRows.length) downloadCSV([crmHeaders, ...crmViewRows.map((row) => row.raw)], 'oportunidades-filtradas.csv'); }); }
let crmPageCursors = [''], crmPageIndex = 0, crmNextCursor = null;
const crmPagination = document.createElement('nav');
crmPagination.className = 'crm-pagination'; crmPagination.setAttribute('aria-label', 'Páginas do CRM'); crmPagination.hidden = true;
const crmPrevious = document.createElement('button'), crmNext = document.createElement('button'), crmPageLabel = document.createElement('span');
for (const button of [crmPrevious, crmNext]) { button.type = 'button'; button.className = 'tool-button secondary'; }
crmPrevious.textContent = 'Página anterior'; crmNext.textContent = 'Próxima página';
crmPagination.append(crmPrevious, crmPageLabel, crmNext); if (document.getElementById("crm-result")) { $('crm-result').after(crmPagination); }
async function loadCRMPage(index, cursor = '') {
  const provider = $('crm-provider').value, organizationId = activeOrganizationForStorage();
  if (!provider || !organizationId) return say('crm-loaded', 'Entre na sua conta, selecione uma organização e conecte HubSpot ou Pipedrive em Minha conta.');
  $('crm-load-provider').disabled = $('crm-provider').disabled = true; crmPrevious.disabled = crmNext.disabled = true; crmRows = []; crmViewRows = []; $('crm-result').replaceChildren(); $('crm-summary').replaceChildren(); say('crm-loaded', 'Consultando negócios no CRM…');
  try {
    const params = new URLSearchParams({ organizationId }); if (cursor) params.set('cursor', cursor);
    const response = await fetch(`/api/integrations/${provider}/deals?${params}`, { credentials: 'same-origin', cache: 'no-store' }), data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Não foi possível consultar o CRM.');
    if (index === 0) crmPageCursors = [''];
    else crmPageCursors[index] = cursor;
    crmPageIndex = index; crmNextCursor = data.nextCursor || null;
    crmPagination.hidden = !crmNextCursor && index === 0;
    crmPageLabel.textContent = `Página ${index + 1}`;
    const deals = data.deals || [];
    crmHeaders = ['Empresa','Contato','Etapa','Responsável','Valor','Próximo contato'];
    crmRows = deals.map((deal,index) => { const raw=[deal.company || '',deal.name || '',deal.status || '',deal.owner || '',deal.value || '',deal.next || '']; return { id:index, externalId:String(deal.id || ''), provider, raw, fields:Object.fromEntries(crmHeaders.map((header,i)=>[header,raw[i]])), company:raw[0],name:raw[1],status:raw[2],owner:raw[3],value:raw[4],next:raw[5],date:normalizeCRMDate(raw[5]),amount:crmValue(raw[4]) }; });
    fillCRMFilters(); say('crm-loaded', `${deals.length} ${deals.length === 1 ? 'negócio' : 'negócios'} nesta página do ${provider === 'hubspot' ? 'HubSpot' : 'Pipedrive'}. Os filtros se aplicam à página atual.`); filterCRM();
  } catch (error) { crmPagination.hidden = true; say('crm-loaded', error.message || 'Não foi possível consultar o CRM. Confira a conexão em Minha conta.'); }
  finally { $('crm-load-provider').disabled = $('crm-provider').disabled = false; crmPrevious.disabled = crmPageIndex === 0; crmNext.disabled = !crmNextCursor; }
}
if (document.getElementById("crm-load-provider")) { $('crm-load-provider').addEventListener('click', () => { void loadCRMPage(0); }); }
crmPrevious.addEventListener('click', () => { if (crmPageIndex > 0) void loadCRMPage(crmPageIndex - 1, crmPageCursors[crmPageIndex - 1]); });
crmNext.addEventListener('click', () => { if (crmNextCursor) void loadCRMPage(crmPageIndex + 1, crmNextCursor); });
if (document.getElementById("crm-provider")) { $('crm-provider').addEventListener('change', () => { crmPagination.hidden = true; crmPageCursors = ['']; crmPageIndex = 0; crmNextCursor = null; crmRows = []; crmViewRows = []; $('crm-result').replaceChildren(); $('crm-summary').replaceChildren(); $('crm-load-provider').disabled = $('crm-provider').selectedOptions[0]?.disabled || !activeOrganizationForStorage(); }); }
async function refreshProviderChoices() {
  const organizationId = activeOrganizationForStorage();
  if (!organizationId) { $('crm-load-provider').disabled = true; $('crm-loaded').textContent = 'Conecte um CRM em Minha conta para consultar dados online.'; return; }
  try {
    const response = await fetch(`/api/integrations?organizationId=${encodeURIComponent(organizationId)}`, { credentials: 'same-origin', cache: 'no-store' }), data = await response.json();
    if (!response.ok) return;
    const connected = new Set((data.providers || []).filter((provider) => provider.connected).map((provider) => provider.id));
    for (const option of ($('crm-provider')?.options || [])) if (option.value) option.disabled = !connected.has(option.value);
    for (const option of ($('cal-provider')?.options || [])) if (option.value) option.disabled = !connected.has(option.value);
    $('crm-load-provider').disabled = !connected.has($('crm-provider').value);
    if (!connected.has($('crm-provider').value)) say('crm-loaded', 'Conecte HubSpot ou Pipedrive em Minha conta para consultar negócios.');
  } catch { /* Local CSV tools remain available without account integrations. */ }
}
if (document.getElementById("crm-provider")) { refreshProviderChoices(); }
if (document.getElementById("crm-result")) { $('crm-result').addEventListener('click', (event) => {
  const button = event.target.closest('[data-crm-followup]'); if (!button) return;
  const row = crmRows.find((item) => item.id === Number(button.dataset.crmFollowup)); if (!row) return;
  const crmProvider = row.provider || 'csv';
  const lastContactDate = row.date && row.date <= todayISO() ? row.date : todayISO();
  const outcome = /ganh|won|fechado positivo/i.test(row.status) ? 'won' : /perdid|lost|fechado negativo/i.test(row.status) ? 'lost' : '';
  const dealColumn = Object.entries(row.fields || {}).find(([key]) => /deal|neg[oó]cio|oportunidade|t[ií]tulo/i.test(key));
  let hash = 2166136261; for (const char of `${row.company}|${dealColumn?.[1] || row.name}`) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  const stableId = row.provider ? row.externalId : `csv_${(hash >>> 0).toString(36)}`;
  const stableKey = `crm_${crmProvider}_${stableId}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120);
  const result = createOpportunity({ id: stableKey, crmProvider, crmDealId: String(stableId), name: row.name || row.company || 'Oportunidade do CRM', company: row.company || '', action: row.status ? `Retomar ${row.status.toLocaleLowerCase('pt-BR')} e confirmar o próximo passo.` : 'Retomar contato e confirmar o próximo passo.', date: row.date && row.date >= todayISO() ? row.date : addDaysISO(todayISO(), 1), lastContactDate, staleAfterDays: 7, opportunityValue: row.amount || 0, stage: row.status || 'Importada do CRM', priority: row.date && row.date < todayISO() ? 'alta' : 'normal', source: row.provider ? 'crm-connected' : 'crm-csv', done: Boolean(outcome), outcome });
  say('f-list', result.created ? `${result.entry.name} adicionada à agenda única. O registro mantém a referência do CRM/CSV para evitar criar cópias na próxima consulta.` : `${result.entry.name} já está na agenda única; nenhum duplicado foi criado.`);
  window.kitNavigateToTool?.('tool-followup');
}); }

function normalizeCRMDate(value) {
  const raw = String(value ?? '').trim();
  if (validISODate(raw.slice(0, 10))) return raw.slice(0, 10);
  const serial = Number(raw);
  if (/^\d{5}(?:\.0+)?$/.test(raw) && serial >= 20000 && serial <= 80000) return new Date(Date.UTC(1899, 11, 30) + serial * 86400000).toISOString().slice(0, 10);
  const br = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!br) return '';
  const year = br[3].length === 2 ? `20${br[3]}` : br[3];
  const iso = `${year}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`;
  return validISODate(iso) ? iso : '';
}

function esc(value) { return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch])); }

// Portable local backup: import merges by record id and rejects malformed datasets.
const backupKeys = ['leads', 'companies', 'followups', 'stale', 'goal-scenarios', 'tool-history', 'pricing-policy', 'lead-policy'];
const backupFields = {
  leads: ['id','name','role','email','company','value','need','source','score','nextStep','createdAt','updatedAt'],
  companies: ['cnpj','legalName','tradeName','status','cnae','address','email','phone','checkedAt'],
  followups: ['id','name','action','date','priority','done','createdAt','completedAt','company','role','email','need','leadId','leadKey','leadScore','fit','urgency','decision','budget','opportunityValue','stage','lastContactDate','staleAfterDays','source','leadSource','qualificationWeights','updatedAt'],
  stale: ['id','name','date','value','threshold','stage','action','status','createdAt'],
  'goal-scenarios': ['id','name','period','start','end','goal','sold','pipeline','conversion','percent','remaining','weighted','coverage','forecast','daysLeft','createdAt'],
  'tool-history': ['id','type','title','data','createdAt','updatedAt'],
  'pricing-policy': ['id','limit','floor','updatedAt'],
  'lead-policy': ['id','fit','urgency','decision','budget','updatedAt'],
};
const backupLabels = { leads: 'Leads', companies: 'Empresas', followups: 'Ações de follow-up', stale: 'Oportunidades paradas', 'goal-scenarios': 'Cenários de meta', 'tool-history': 'Resultados salvos', 'pricing-policy': 'Política de preços', 'lead-policy': 'Pesos da qualificação' };
function confirmBackupImport(counts) {
  const dialog = $('backup-preview');
  if (!dialog?.showModal) return Promise.resolve(window.confirm(`Importar backup?\n${counts.added} novos registros serão adicionados. Conflitos manterão a versão local.`) ? new Set() : null);
  const list = $('backup-preview-counts'); list.replaceChildren();
  for (const key of backupKeys) {
    const count = counts.byKey.get(key);
    if (!count || (!count.added && !count.replaced)) continue;
    const row = document.createElement('div'), label = document.createElement('dt'), added = document.createElement('dd'), updated = document.createElement('dd');
    label.textContent = backupLabels[key]; added.textContent = `${count.added} novos`; updated.textContent = `${count.replaced} com diferenças`;
    row.append(label, added, updated); list.append(row);
  }
  $('backup-preview-sync').textContent = activeOrganizationForStorage()
    ? 'Depois de aplicar, as alterações serão enviadas para a organização ativa e compartilhadas com a equipe.'
    : 'A importação altera somente os dados deste navegador. Nada será enviado a uma equipe.';
  const conflicts = $('backup-conflicts'); conflicts.replaceChildren();
  $('backup-conflict-section').hidden = !counts.conflicts.length;
  for (const conflict of counts.conflicts) {
    const details = document.createElement('details'), summary = document.createElement('summary'), comparison = document.createElement('pre'), label = document.createElement('label'), select = document.createElement('select');
    details.className = 'backup-conflict';
    summary.textContent = `${backupLabels[conflict.key]} · ${String(conflict.local.name || conflict.local.legalName || conflict.local.title || conflict.id).slice(0,120)}`;
    const fields = backupFields[conflict.key].filter(field => field !== 'updatedAt' && JSON.stringify(conflict.local[field]) !== JSON.stringify(conflict.file[field]));
    const display = value => (value && typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value ?? '—')).slice(0, 2000);
    comparison.textContent = fields.map(field => `${field}\nLocal: ${display(conflict.local[field])}\nArquivo: ${display(conflict.file[field])}`).join('\n\n');
    label.textContent = 'Versão a manter';
    for (const [value, text] of [['local','Manter versão local'],['file','Usar versão do arquivo']]) { const option = document.createElement('option'); option.value=value; option.textContent=text; select.append(option); }
    conflict.select = select; label.append(select); details.append(summary, comparison, label); conflicts.append(details);
  }
  dialog.returnValue = '';
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm' ? new Set(counts.conflicts.filter(c => c.select.value === 'file')) : null), { once: true });
    dialog.showModal();
  });
}
function validBackupRecord(key, item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const text = (value, max) => typeof value === 'string' && value.length <= max;
  const id = text(item.id, 80) && /^[A-Za-z0-9_-]+$/.test(item.id);
  const number = (value, min = 0, max = 1e12) => Number.isFinite(value) && value >= min && value <= max;
  if (key === 'leads') return id && text(item.name, 120) && text(item.company, 160) && text(item.role || '', 120) && text(item.email || '', 254) && text(item.need || '', 400) && number(item.value) && number(item.score, 0, 100) && text(item.nextStep, 800);
  if (key === 'companies') return text(item.cnpj, 14) && /^[A-Za-z0-9]{14}$/.test(item.cnpj) && text(item.legalName, 300) && text(item.tradeName || '', 300) && text(item.address || '', 500) && text(item.email || '', 254);
  if (key === 'followups') {
    const optionalText = {company:160,role:120,email:254,need:400,leadId:120,leadKey:120,stage:100,source:120,leadSource:120};
    const optionalNumbers = {leadScore:100,fit:2,urgency:2,decision:2,budget:2,opportunityValue:1e12,staleAfterDays:3650};
    const weights = item.qualificationWeights;
    return id && text(item.name, 120) && text(item.action, 500) && validISODate(item.date) &&
      ['normal','alta','baixa'].includes(item.priority || 'normal') && (item.done === undefined || typeof item.done === 'boolean') &&
      Object.entries(optionalText).every(([key,max])=>item[key] === undefined || text(item[key],max)) &&
      Object.entries(optionalNumbers).every(([key,max])=>item[key] === undefined || number(item[key],0,max)) &&
      (item.lastContactDate === undefined || validISODate(item.lastContactDate)) &&
      (weights === undefined || (weights && [weights.fit,weights.urgency,weights.decision,weights.budget].every(n=>Number.isInteger(n)&&n>=0&&n<=100) &&
        weights.fit+weights.urgency+weights.decision+weights.budget===100));
  }
  if (key === 'stale') return id && text(item.name, 120) && validISODate(item.date) && number(item.value) && Number.isInteger(item.threshold) && item.threshold >= 1 && item.threshold <= 3650 && text(item.stage || '', 100) && text(item.action || '', 300);
  if (key === 'goal-scenarios') return id && text(item.name, 100) && validISODate(item.start) && validISODate(item.end) && number(item.goal, 0.01) && number(item.sold) && number(item.pipeline) && number(item.conversion, 0, 100) && number(item.percent, 0, 1e6);
  if (key === 'tool-history') return id && ['pricing','meeting-notes','message-draft','commission','calendar-invite'].includes(item.type) && text(item.title, 120) && item.data && typeof item.data === 'object' && !Array.isArray(item.data) && JSON.stringify(item.data).length <= 16000 && text(item.createdAt, 40);
  if (key === 'pricing-policy') return item.id === 'default' && number(item.limit, 0, 100) && (item.floor === null || number(item.floor, 0, 99.9));
  if (key === 'lead-policy') {
    const weights = [item.fit,item.urgency,item.decision,item.budget];
    return item.id === 'default' && weights.every(n=>Number.isInteger(n) && n>=0 && n<=100) && weights.reduce((a,b)=>a+b,0)===100;
  }
  return false;
}
if (document.getElementById("backup-export")) { $('backup-export').addEventListener('click', () => {
  const data = Object.fromEntries(backupKeys.map((key) => [key, readStore(key)]));
  const blob = new Blob([JSON.stringify({ format: 'kitvolupai-backup', version: 2, exportedAt: new Date().toISOString(), data }, null, 2)], { type: 'application/json' });
  const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `kit-volupai-backup-${todayISO()}.json`; link.click(); window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  say('backup-status', 'Backup baixado. Guarde o arquivo em um local protegido; ele pode conter dados de clientes.');
}); }
if (document.getElementById("backup-file")) { $('backup-file').addEventListener('change', async (event) => {
  const file = event.target.files[0]; event.target.value = ''; if (!file) return;
  say('backup-status', '');
  if (file.size > 5 * 1024 * 1024) return say('backup-status', 'O arquivo de backup excede o limite de 5 MB.');
  let backup;
  try { backup = JSON.parse(await file.text()); } catch { return say('backup-status', 'O arquivo não contém JSON válido.'); }
  if (backup?.format !== 'kitvolupai-backup' || ![1,2].includes(backup?.version) || !backup.data || !backupKeys.filter((key) => !['pricing-policy','lead-policy'].includes(key) && (key !== 'tool-history' || backup.version === 2)).every((key) => Array.isArray(backup.data[key]) && backup.data[key].length <= 1000) || ['pricing-policy','lead-policy'].some(key=>backup.data[key] !== undefined && (!Array.isArray(backup.data[key]) || backup.data[key].length > 1))) return say('backup-status', 'Formato de backup incompatível ou dados incompletos.');
  backup.data['tool-history'] ||= [];
  backup.data['pricing-policy'] ||= [];
  backup.data['lead-policy'] ||= [];
  for (const key of backupKeys) if (!backup.data[key].every((item) => validBackupRecord(key, item))) return say('backup-status', `O backup contém um registro inválido em “${key}”; nenhum dado foi alterado.`);
  const plan = new Map(), pending = [], byKey = new Map(), conflicts = [], snapshots = new Map();
  let added=0, replaced=0;
  for(const key of backupKeys) {
    if(!backup.data[key].length) continue;
    const rows=readStore(key), merged=new Map(rows.map(row=>[storeRecordId(row),row]));
    snapshots.set(key, localStorage.getItem(localStoreKey(key)));
    const seen=new Set();
    try {
      if(JSON.parse(localStorage.getItem(localStoreKey(key)) ?? '[]').length!==merged.size) throw Error();
    } catch { return say('backup-status','Há registros locais inconsistentes. Importação cancelada.'); }
    let keyAdded = 0, keyReplaced = 0;
    for(const item of backup.data[key]) {
      const id=storeRecordId(item);
      if(!id || seen.has(id)) return say('backup-status','Identificador ausente ou repetido no arquivo. Nada foi alterado.');
      seen.add(id);
      const clean = Object.fromEntries(backupFields[key].filter(field=>Object.hasOwn(item,field)).map(field=>[field,item[field]]));
      if(merged.has(id)) {
        const local = merged.get(id);
        const same = backupFields[key].filter(field => field !== 'updatedAt').every(field => JSON.stringify(local[field]) === JSON.stringify(clean[field]));
        if (same) continue;
        conflicts.push({key,id,local,file:clean}); replaced++; keyReplaced++;
      } else { added++; keyAdded++; }
      merged.set(id,clean);
    }
    if(merged.size>1000) return say('backup-status','A mescla ultrapassaria mil registros em uma lista. Nada foi alterado.');
    plan.set(key,[...merged.values()]);
    byKey.set(key,{ added:keyAdded, replaced:keyReplaced });
  }
  if(!plan.size) return say('backup-status','A cópia está vazia.');
  const destination = activeOrganizationForStorage();
  if(window.kitSyncSuspended || (destination && !window.kitWorkspaceVerified)) return say('backup-status','Aguarde a confirmação da equipe antes de importar.');
  const accepted = await confirmBackupImport({ added, replaced, byKey, conflicts });
  if (!accepted) return;
  if ([...snapshots].some(([key, value]) => localStorage.getItem(localStoreKey(key)) !== value) || activeOrganizationForStorage() !== destination || window.kitSyncSuspended || (destination && !window.kitWorkspaceVerified)) return say('backup-status','Os dados ou a equipe mudaram durante a revisão. Selecione o arquivo novamente.');
  for (const conflict of conflicts) if (!accepted.has(conflict)) {
    const rows = plan.get(conflict.key); const index = rows.findIndex(row => storeRecordId(row) === conflict.id);
    if (index >= 0) rows[index] = conflict.local;
  }
  const previous = Object.fromEntries(backupKeys.map((key) => [key, localStorage.getItem(localStoreKey(key))]));
  const previousTombstones = Object.fromEntries(backupKeys.map((key) => [key, localStorage.getItem(localTombstoneKey(key))]));
  try {
    for(const [key,rows] of plan) if(!writeStore(key,rows,pending)) throw Error();
  } catch {
    for (const key of backupKeys) { try { const value = previous[key], storageKey = localStoreKey(key), tombstones = previousTombstones[key], tombstoneStorageKey = localTombstoneKey(key); if (value === null) localStorage.removeItem(storageKey); else localStorage.setItem(storageKey, value); if (tombstones === null) localStorage.removeItem(tombstoneStorageKey); else localStorage.setItem(tombstoneStorageKey, tombstones); } catch { /* preserve other data when rollback itself cannot finish */ } }
    return say('backup-status','Falha ao salvar. Confira os dados locais antes de tentar novamente. Nenhuma alteração foi enviada à equipe.');
  }
  for(const [key,diff] of pending) window.kitSyncStore?.(key,diff);
  migrateLegacyStaleOpportunities(); migrateLegacyLeads(); renderCompanies(); renderLeads(); renderFollowups(); renderGoalScenarios(); renderToolHistory(); loadPricingPolicy(); loadLeadPolicy();
  say('backup-status', 'Backup importado e mesclado.');
}); }
