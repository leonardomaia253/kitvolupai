const $ = (id) => document.getElementById(id);
const say = (id, value) => { $(id).textContent = value; };
const brl = (value) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value) || 0);
const readStore = (key) => { try { const value = JSON.parse(localStorage.getItem(`kit:${key}`) || '[]'); return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object' && !Array.isArray(item)).slice(0, 1000) : []; } catch { return []; } };
const writeStore = (key, value) => localStorage.setItem(`kit:${key}`, JSON.stringify(value));
const todayISO = () => new Date().toISOString().slice(0, 10);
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
    'tool-discount': 'Receita', 'tool-commission': 'Receita', 'tool-goals': 'Receita', 'tool-stale': 'Receita',
    'tool-cnpj': 'Prospecção', 'tool-lead': 'Prospecção', 'tool-crm': 'Prospecção',
    'tool-followup': 'Relacionamento', 'tool-meeting': 'Relacionamento', 'tool-messages': 'Relacionamento', 'tool-calendar': 'Relacionamento',
    'tool-csv': 'Operação', 'tool-search': 'Operação', 'tool-short': 'Operação',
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
    button.innerHTML = `<span class="tool-nav-index">${String(index + 1).padStart(2, '0')}</span><span class="tool-nav-copy"><b>${esc(title)}</b><small>${esc(description)}</small></span>`;
    button.setAttribute('aria-pressed', 'false');
    const panel = document.createElement('section');
    panel.className = 'tool-panel';
    panel.hidden = true;
    panel.setAttribute('aria-label', title);
    if (content) panel.append(content);
    button.addEventListener('click', () => activate(entry));
    groupSection.append(button);
    panels.append(panel);
    card.remove();
    const entry = { id: card.id, title, description, group, button, panel };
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
    if (history.replaceState) history.replaceState(null, '', `#${entry.id}`);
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

  const hashEntry = entries.find((entry) => `#${entry.id}` === location.hash);
  activate(hashEntry || entries[0]);
}
initToolWorkspace();

// Calculadora de desconto e margem
$('d-calc').addEventListener('click', () => {
  const [price, rate, limit] = readNumbers(['d-price', 'd-rate', 'd-limit']) || [];
  const costValue = $('d-cost').value.trim(), cost = costValue === '' ? 0 : Number(costValue);
  if (![price, rate, limit, cost].every(Number.isFinite) || price < 0 || price > 1e12 || rate < 0 || rate > 100 || limit < 0 || limit > 100 || cost < 0 || cost > 1e12) return say('d-result', 'Informe preço e custo entre 0 e 1 trilhão e percentuais entre 0 e 100.');
  const finalPrice = price * (1 - rate / 100), margin = finalPrice ? (finalPrice - cost) / finalPrice * 100 : 0;
  say('d-result', `Preço final: ${brl(finalPrice)} · Economia: ${brl(price - finalPrice)} · Margem estimada: ${margin.toFixed(1)}% · ${rate > limit ? 'Solicite aprovação: desconto acima do limite.' : 'Dentro do limite de aprovação.'}`);
});

// Consulta CNPJ via proxy local para a BrasilAPI.
$('cnpj-search').addEventListener('click', async () => {
  const cnpj = $('cnpj-input').value.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj)) return say('cnpj-result', 'Informe um CNPJ válido com 14 caracteres.');
  say('cnpj-result', 'Consultando cadastro…');
  try {
    const response = await fetch(`/api/cnpj/${encodeURIComponent(cnpj)}`);
    if (!response.ok) throw new Error(await response.text());
    const data = await response.json();
    const address = [data.logradouro, data.numero, data.municipio, data.uf].filter(Boolean).join(', ');
    say('cnpj-result', `${data.razao_social || 'Empresa'}${data.nome_fantasia ? ` (${data.nome_fantasia})` : ''}\nSituação: ${data.descricao_situacao_cadastral || '—'}\nCNAE: ${data.cnae_fiscal_descricao || '—'}\nEndereço: ${address || '—'}\nE-mail: ${data.email || '—'}`);
  } catch (error) { say('cnpj-result', error.message || 'Consulta indisponível. Tente novamente mais tarde.'); }
});

// Qualificação de leads, rubricada em quatro critérios simples.
$('l-score').addEventListener('click', () => {
  const score = ['l-fit', 'l-urgency', 'l-decision', 'l-budget'].reduce((sum, id) => sum + Number($(id).value), 0);
  const tier = score >= 7 ? 'Prioridade alta' : score >= 4 ? 'Prioridade média' : 'Nutrir e qualificar';
  say('l-result', `${score}/8 pontos — ${tier}. Revise os critérios e adapte a rubrica ao processo da equipe.`);
});

// CSV parser with quoted fields and escaped quotes.
function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (ch === '"') quoted = false; else field += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); if (row.length >= 200) throw new Error('O arquivo pode ter no máximo 200 colunas.'); field = ''; }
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
  if (/^[\u0000-\u0020]*[=+\-@]/.test(s)) s = `'${s.replace(/^[\u0000-\u0020]+/, '')}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
function downloadCSV(rows, name) {
  const blob = new Blob(['\uFEFF' + rows.map((row) => row.map(quoteCSV).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
let importRows = null, crmRows = [];
$('csv-file').addEventListener('change', async (event) => {
  const file = event.target.files[0]; if (!file) return;
  if (file.size > 10 * 1024 * 1024) return say('csv-result', 'O arquivo excede o limite de 10 MB.');
  let rows; try { rows = parseCSV(await file.text()); } catch (error) { return say('csv-result', error.message); }
  if (rows.length < 2) return say('csv-result', 'O CSV precisa ter um cabeçalho e pelo menos uma linha.');
  const header = rows[0], emailIndex = header.findIndex((h) => /e-?mail/i.test(h));
  const seen = new Set(), cleaned = [header]; let duplicates = 0, empty = 0;
  for (const source of rows.slice(1)) {
    const row = header.map((_, i) => (source[i] || '').trim());
    if (!row.some(Boolean)) { empty++; continue; }
    if (emailIndex >= 0 && row[emailIndex]) { const email = row[emailIndex].toLowerCase(); if (seen.has(email)) { duplicates++; continue; } seen.add(email); }
    cleaned.push(row);
  }
  importRows = cleaned; $('csv-download').hidden = false;
  say('csv-result', `${cleaned.length - 1} contatos válidos · ${duplicates} duplicados removidos · ${empty} linhas vazias removidas. Colunas: ${header.map(esc).join(', ')}`);
});
$('csv-download').addEventListener('click', () => { if (importRows) downloadCSV(importRows, 'contatos-limpos.csv'); });

// Follow-up reminders persisted in browser storage.
function renderFollowups() {
  const entries = readStore('followups').filter((x) => typeof x.name === 'string' && typeof x.action === 'string' && validISODate(x.date)).sort((a, b) => a.date.localeCompare(b.date));
  if (!entries.length) return say('f-list', 'Nenhum lembrete cadastrado.');
  $('f-list').innerHTML = entries.map((x) => `<div class="saved-row"><span><b>${esc(x.name)}</b> · ${esc(x.action)}<small>${esc(x.date)} · ${x.date < todayISO() ? 'atrasado' : x.date === todayISO() ? 'hoje' : 'agendado'}</small></span><button data-delete-followup="${esc(x.id)}" aria-label="Excluir">×</button></div>`).join('');
}
$('f-date').value = todayISO();
$('f-add').addEventListener('click', () => {
  const name = $('f-name').value.trim(), action = $('f-action').value.trim(), date = $('f-date').value;
  if (!name || !action || !date) return say('f-list', 'Preencha cliente, ação e data.');
  if (name.length > 120 || action.length > 500 || !validISODate(date)) return say('f-list', 'Confira os limites de texto e informe uma data válida.');
  const entries = readStore('followups'); if (entries.length >= 1000) return say('f-list', 'Limite de 1.000 lembretes atingido. Exclua alguns para continuar.'); entries.push({ id: crypto.randomUUID(), name, action, date }); writeStore('followups', entries);
  $('f-name').value = ''; $('f-action').value = ''; renderFollowups();
});
$('f-list').addEventListener('click', (e) => { const id = e.target.dataset.deleteFollowup; if (id) { writeStore('followups', readStore('followups').filter((x) => x.id !== id)); renderFollowups(); } }); renderFollowups();

// Meeting notes to action/decision/risk sections without sending notes away.
let meetingSummary = '';
$('m-summarize').addEventListener('click', () => {
  if ($('m-notes').value.length > 20000) return say('m-result', 'As notas podem ter no máximo 20.000 caracteres.');
  const lines = $('m-notes').value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (!lines.length) return say('m-result', 'Cole as notas da reunião primeiro.');
  const groups = { 'Ações': [], 'Decisões': [], 'Riscos': [], 'Outras notas': [] };
  for (const line of lines) { const match = line.match(/^(a[cç][aã]o|decis[aã]o|risco)\s*:\s*(.*)$/i); if (!match) groups['Outras notas'].push(line); else groups[match[1].toLowerCase().startsWith('a') ? 'Ações' : match[1].toLowerCase().startsWith('d') ? 'Decisões' : 'Riscos'].push(match[2]); }
  meetingSummary = Object.entries(groups).filter(([, items]) => items.length).map(([heading, items]) => `${heading}\n${items.map((x) => `• ${x}`).join('\n')}`).join('\n\n');
  say('m-result', meetingSummary); $('m-copy').hidden = false;
});
$('m-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(meetingSummary); say('m-copy', 'Copiado ✓'); } catch { say('m-result', 'Não foi possível acessar a área de transferência neste navegador.'); } });

// Approved message patterns; user supplies the personalized details.
let generatedMessage = '';
$('msg-generate').addEventListener('click', () => {
  const channel = $('msg-channel').value, kind = $('msg-kind').value, name = $('msg-name').value.trim() || 'tudo bem', company = $('msg-company').value.trim() || 'nosso time', context = $('msg-context').value.trim() || 'o que conversamos';
  if (name.length > 160 || company.length > 120 || context.length > 500) return say('msg-result', 'Limite: 160 caracteres para o contato, 120 para a empresa e 500 para o contexto.');
  const first = name === 'tudo bem' ? 'Olá, tudo bem?' : `Olá, ${name}, tudo bem?`;
  const body = kind === 'followup' ? `Retomando ${context}, queria saber se conseguiu avaliar os próximos passos. Posso ajudar com alguma informação?` : kind === 'proposal' ? `Como combinado, estou enviando a proposta sobre ${context}. Se fizer sentido, podemos revisar juntos e alinhar os próximos passos.` : `Gostaria de agendar uma demonstração para mostrar como ${company} pode ajudar com ${context}. Qual horário funciona melhor para você?`;
  generatedMessage = channel === 'E-mail' ? `Assunto: ${kind === 'proposal' ? 'Proposta comercial' : kind === 'meeting' ? 'Demonstração' : 'Próximos passos'} — ${context}\n\n${first}\n\n${body}\n\nAbraços,\n${company}` : `${first}\n\n${body}\n\n${company}`;
  say('msg-result', generatedMessage); $('msg-copy').hidden = false;
});
$('msg-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(generatedMessage); say('msg-copy', 'Copiado ✓'); } catch { say('msg-result', 'Não foi possível acessar a área de transferência neste navegador.'); } });

// Targets and pipeline dashboard.
$('g-calc').addEventListener('click', () => {
  const [goal, sold, pipeline, conversion] = readNumbers(['g-goal', 'g-sold', 'g-pipe', 'g-conversion']) || [];
  if (![goal, sold, pipeline, conversion].every(Number.isFinite) || goal <= 0 || [goal, sold, pipeline].some((v) => v < 0 || v > 1e12) || conversion < 0 || conversion > 100) return say('g-result', 'Informe valores entre 0 e 1 trilhão, meta maior que zero e conversão entre 0 e 100.');
  const remaining = Math.max(0, goal - sold), weighted = pipeline * conversion / 100, coverage = remaining ? pipeline / remaining : 0;
  say('g-result', `Atingimento: ${(sold / goal * 100).toFixed(1)}% (${brl(sold)} de ${brl(goal)})\nFalta: ${brl(remaining)} · Pipeline ponderado: ${brl(weighted)} · Cobertura: ${coverage.toFixed(2)}×`);
});

// Stale proposals are tracked and flagged by elapsed days.
function renderStale() {
  const items = readStore('stale').filter((x) => typeof x.name === 'string' && x.name.length <= 120 && typeof x.id === 'string' && validISODate(x.date) && Number.isFinite(x.value) && x.value >= 0 && x.value <= 1e12 && Number.isInteger(x.threshold) && x.threshold >= 1 && x.threshold <= 3650).sort((a, b) => a.date.localeCompare(b.date));
  if (!items.length) return say('s-list', 'Nenhuma proposta acompanhada.');
  $('s-list').innerHTML = items.map((x) => { const days = Math.floor((Date.now() - new Date(`${x.date}T00:00:00`).getTime()) / 86400000); return `<div class="saved-row"><span><b>${esc(x.name)}</b> · ${brl(x.value)}<small>${days >= x.threshold ? `⚠ ${days} dias sem contato` : `${days} dias · alerta em ${esc(x.threshold)} dias`}</small></span><button data-delete-stale="${esc(x.id)}" aria-label="Excluir">×</button></div>`; }).join('');
}
$('s-date').value = todayISO();
$('s-add').addEventListener('click', () => { const name = $('s-name').value.trim(), date = $('s-date').value, value = Number($('s-value').value), threshold = Number($('s-days').value); if (!name || name.length > 120 || !validISODate(date) || !Number.isFinite(value) || value < 0 || value > 1e12 || !Number.isInteger(threshold) || threshold < 1 || threshold > 3650) return say('s-list', 'Confira cliente, valor, data e limite de dias.'); const items = readStore('stale').filter((x) => typeof x.name === 'string' && x.name.length <= 120 && typeof x.id === 'string' && validISODate(x.date) && Number.isFinite(x.value) && x.value >= 0 && x.value <= 1e12 && Number.isInteger(x.threshold) && x.threshold >= 1 && x.threshold <= 3650); if (items.length >= 1000) return say('s-list', 'Limite de 1.000 propostas atingido. Exclua algumas para continuar.'); items.push({ id: crypto.randomUUID(), name, date, value, threshold }); writeStore('stale', items); renderStale(); });
$('s-list').addEventListener('click', (e) => { const id = e.target.dataset.deleteStale; if (id) { writeStore('stale', readStore('stale').filter((x) => x.id !== id)); renderStale(); } }); renderStale();

// In-browser text index for selected sales materials.
let materials = [];
$('materials-files').addEventListener('change', async (e) => { const files = [...e.target.files]; if (files.length > 100 || files.some((f) => f.size > 5 * 1024 * 1024) || files.reduce((n, f) => n + f.size, 0) > 25 * 1024 * 1024) { materials = []; $('materials-query').disabled = true; $('materials-search').disabled = true; return say('materials-result', 'Selecione até 100 arquivos, com no máximo 5 MB cada e 25 MB no total.'); } materials = await Promise.all(files.map(async (file) => ({ name: file.name.slice(0, 255), text: await file.text() }))); $('materials-query').disabled = !files.length; $('materials-search').disabled = !files.length; say('materials-result', `${materials.length} arquivos indexados temporariamente nesta sessão.`); });
$('materials-search').addEventListener('click', () => { const q = $('materials-query').value.trim().toLowerCase(); if (!q) return say('materials-result', 'Digite um termo para buscar.'); const hits = materials.map((f) => ({ ...f, index: f.text.toLowerCase().indexOf(q) })).filter((f) => f.index >= 0).map((f) => `${f.name}: …${f.text.slice(Math.max(0, f.index - 70), f.index + q.length + 110).replace(/\s+/g, ' ')}…`); say('materials-result', hits.join('\n\n') || 'Nenhuma ocorrência encontrada.'); });

// Short link creation and live click counts (server memory).
async function refreshLinks() { try { const r = await fetch('/api/links', { cache: 'no-store' }); if (!r.ok) return; const items = await r.json(); $('short-result').innerHTML = items.length ? items.map((x) => `<div class="saved-row"><span><a href="/r/${esc(x.code)}" target="_blank" rel="noopener">${location.origin}/r/${esc(x.code)}</a><small>${esc(x.url)} · ${Number(x.clicks) || 0} cliques</small></span><button data-copy-link="${esc(x.code)}" aria-label="Copiar link">⧉</button></div>`).join('') : 'Nenhum link criado neste navegador.'; } catch { /* local service may be restarting */ } }
$('short-create').addEventListener('click', async () => { try { const response = await fetch('/api/links', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: $('short-url').value.trim() }) }); if (!response.ok) return say('short-result', await response.text()); $('short-url').value = ''; await refreshLinks(); } catch { say('short-result', 'Não foi possível criar o link.'); } });
$('short-result').addEventListener('click', async (e) => { const code = e.target.dataset.copyLink; if (code) { try { await navigator.clipboard.writeText(`${location.origin}/r/${code}`); } catch { say('short-result', 'Não foi possível acessar a área de transferência neste navegador.'); } } }); refreshLinks(); window.setInterval(refreshLinks, 30000);

// Commission estimate. Bonus applies when sold amount reaches quota.
$('c-calc').addEventListener('click', () => { const [sales, goal, base, bonus] = readNumbers(['c-sales', 'c-goal', 'c-base', 'c-bonus']) || []; if (![sales, goal, base, bonus].every(Number.isFinite) || [sales, goal].some((x) => x < 0 || x > 1e12) || base < 0 || bonus < 0 || base > 100 || bonus > 100 || base + bonus > 100) return say('c-result', 'Confira valores entre 0 e 1 trilhão e percentuais cuja soma não passe de 100%.'); const hit = goal > 0 && sales >= goal, rate = base + (hit ? bonus : 0); say('c-result', `Atingimento: ${goal ? (sales / goal * 100).toFixed(1) : '—'}% · Faixa aplicada: ${rate}% · Comissão estimada: ${brl(sales * rate / 100)}${hit ? ' (inclui bônus por meta)' : ''}`); });

// Calendar invite download; event is created locally.
function icsEscape(value) { return String(value).replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll(',', '\\,').replaceAll(';', '\\;'); }
$('cal-create').addEventListener('click', () => { const client = $('cal-client').value.trim(), owner = $('cal-owner').value.trim(), description = $('cal-description').value.trim(), start = $('cal-date').value, duration = Number($('cal-duration').value), begin = new Date(start); if (!client || client.length > 160 || owner.length > 120 || description.length > 500 || !start || Number.isNaN(begin.getTime()) || !Number.isFinite(duration) || duration < 15 || duration > 1440) return say('cal-result', 'Confira cliente, responsável, data e duração entre 15 minutos e 24 horas.'); const end = new Date(begin.getTime() + duration * 60000), stamp = (d) => d.toISOString().replaceAll('-', '').replaceAll(':', '').replace(/\.\d{3}Z$/, 'Z'); const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Volup AI//Kit Comercial//PT-BR','BEGIN:VEVENT',`UID:${crypto.randomUUID()}@volupai.com`,`DTSTAMP:${stamp(new Date())}`,`DTSTART:${stamp(begin)}`,`DTEND:${stamp(end)}`,`SUMMARY:${icsEscape(`Demonstração · ${client}`)}`,`DESCRIPTION:${icsEscape(`${description}\nResponsável: ${owner}`)}`,'END:VEVENT','END:VCALENDAR']; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' })); a.download = 'demonstracao.ics'; a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 1000); say('cal-result', 'Convite .ics baixado. Abra o arquivo para adicionar ao calendário.'); });

// CRM CSV mini-assistant. Deterministic lookups, not generative AI.
$('crm-file').addEventListener('change', async (e) => { const file = e.target.files[0]; if (!file) return; if (file.size > 10 * 1024 * 1024) return say('crm-loaded', 'O arquivo excede o limite de 10 MB.'); let rows; try { rows = parseCSV(await file.text()); } catch (error) { return say('crm-loaded', error.message); } if (rows.length < 2) return say('crm-loaded', 'CSV sem registros.'); const headers = rows[0].slice(0, 200).map((x) => x.trim().slice(0, 200).toLowerCase()); crmRows = rows.slice(1).filter((r) => r.some((v) => v.trim())).map((values) => Object.fromEntries(headers.map((h, i) => [h, (values[i] || '').slice(0, 2000).trim()]))); say('crm-loaded', `${crmRows.length} registros carregados. Colunas: ${headers.map(esc).join(', ')}`); });
$('crm-ask').addEventListener('click', () => {
  const question = $('crm-question').value.trim().toLowerCase(); if (!crmRows.length) return say('crm-result', 'Carregue uma exportação CSV primeiro.'); if (!question) return say('crm-result', 'Digite uma pergunta.');
  const dueQuery = /hoje|atrasad|follow.?up/.test(question);
  const statusWord = dueQuery ? null : ['negociação','negociacao','ganho','perdido','proposta','lead'].find((x) => question.includes(x));
  const ownerWord = question.match(/(?:respons[aá]vel|vendedor|dono)\s+(?:é\s+)?([\p{L}\p{N} .'-]+)/u)?.[1]?.trim();
  let result = crmRows.filter((row) => { const status = Object.entries(row).find(([k]) => /status|etapa|fase/.test(k))?.[1]?.toLowerCase() || ''; const owner = Object.entries(row).find(([k]) => /respons[aá]vel|vendedor|owner/.test(k))?.[1]?.toLowerCase() || ''; const rawNext = Object.entries(row).find(([k]) => /pr[oó]ximo.?contato|follow.?up|data.?retorno/.test(k))?.[1] || ''; const next = normalizeCRMDate(rawNext); return (!statusWord || status.includes(statusWord)) && (!ownerWord || owner.includes(ownerWord.toLowerCase())) && (!dueQuery || (next && next <= todayISO())); });
  if (!statusWord && !ownerWord && !dueQuery) { const terms = question.split(/\s+/).filter((x) => x.length > 2); result = crmRows.filter((row) => terms.some((term) => Object.values(row).join(' ').toLowerCase().includes(term))); }
  const display = result.slice(0, 30).map((row) => Object.entries(row).map(([k,v]) => `${k}: ${v}`).join(' · ').slice(0, 1500));
  say('crm-result', `${result.length} registro(s) encontrado(s)${result.length > 30 ? ' · exibindo os primeiros 30' : ''}${display.length ? `\n${display.join('\n')}` : ''}`);
});

function normalizeCRMDate(value) {
  const raw = String(value ?? '').trim();
  if (validISODate(raw.slice(0, 10))) return raw.slice(0, 10);
  const br = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!br) return '';
  const iso = `${br[3]}-${br[2]}-${br[1]}`;
  return validISODate(iso) ? iso : '';
}

function esc(value) { return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch])); }
