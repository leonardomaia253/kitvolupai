void (async () => {
  const policy = {
    'tool-discount': { tool: 'pricing', actions: ['d-calc'] },
    'tool-cnpj': { tool: 'cnpj' },
    'tool-lead': { tool: 'leads', actions: ['l-score'] },
    'tool-csv': { tool: 'csv', changes: ['csv-file'] },
    'tool-followup': { tool: 'followups', actions: ['f-add'] },
    'tool-meeting': { tool: 'meetings', actions: ['m-summarize'] },
    'tool-messages': { tool: 'messages', actions: ['msg-generate'] },
    'tool-goals': { tool: 'goals', actions: ['g-calc'] },
    'tool-search': { tool: 'materials', actions: ['materials-search', 'materials-search-shared', 'materials-share'] },
    'tool-short': { tool: 'links' },
    'tool-commission': { tool: 'commission', actions: ['c-calc'] },
    'tool-calendar': { tool: 'calendar', actions: ['cal-create', 'cal-check-availability'] },
    'tool-crm': { tool: 'crm', actions: ['crm-load-provider', 'crm-ask'], changes: ['crm-file'] },
    'tool-duns': { tool: 'duns', actions: ['duns-prepare'] },
  };
  const proposalPolicy = { tool: 'proposal' };
  // Keep the interface aligned with the server's current limits.
  const guardedIds = new Set(Object.values(policy).flatMap(item => [...(item.actions || []), ...(item.changes || [])]));
  const queued = new Map();
  const guard = event => {
    const target = event.target instanceof Element ? event.target.closest('[id]') : null;
    if (target && guardedIds.has(target.id)) {
      event.preventDefault(); event.stopImmediatePropagation();
      queued.set(target, event.type);
    }
  };
  document.addEventListener('click', guard, true);
  document.addEventListener('change', guard, true);
  try {
    const embedded=document.getElementById('kit-pricing');
    const catalog=embedded ? JSON.parse(embedded.textContent) : await fetch('/api/pricing/catalog',{cache:'no-store'}).then(response=>{
      if (!response.ok) throw new Error();
      return response.json();
    });
    for (const item of [...Object.values(policy), proposalPolicy]) {
      const limit = catalog.tools[item.tool];
      if (!Number.isInteger(limit?.free) || !Number.isInteger(limit?.pro)) throw new Error();
      Object.assign(item, limit);
    }
  } catch {
    const notice = document.createElement('p'); notice.setAttribute('role','alert');
    notice.textContent = 'Não foi possível carregar as cotas. Recarregue a página para usar as ferramentas.';
    document.querySelector('main')?.prepend(notice);
    return;
  }
  document.removeEventListener('click', guard, true);
  document.removeEventListener('change', guard, true);
  const pending = new Map();
  const activeOrg = () => { try { return sessionStorage.getItem('kit:active-organization') || ''; } catch { return ''; } };
  const monthLabel = 'por mês';
  const quotaScope = () => activeOrg() ? ' A cota é compartilhada pela equipe.' : '';
  const ensureBadge = (card, item) => {
    let badge = card.querySelector('.tool-quota');
    if (!badge) {
      badge = document.createElement('p'); badge.className = 'tool-quota'; badge.setAttribute('role', 'status');
      const content = card.querySelector('.tool-content'); content?.prepend(badge);
    }
    badge.textContent = `Plano gratuito: até ${item.free} usos por mês. Plano Pro: até ${item.pro} por ciclo mensal.${quotaScope()}`;
    return badge;
  };
  const cards = new Map();
  for (const [id, item] of Object.entries(policy)) {
    const card = document.querySelector(`.tool-panel[data-tool-id="${id}"]`) || document.getElementById(id);
    if (!card) continue;
    cards.set(item.tool, { card, item }); ensureBadge(card, item);
  }
  const proposalForm = document.querySelector('form[action="/proposta"]');
  if (proposalForm) {
    const badge = document.createElement('p'); badge.className = 'tool-quota'; badge.setAttribute('role', 'status');
    badge.textContent = `Plano gratuito: até ${proposalPolicy.free} propostas por mês. Plano Pro: até ${proposalPolicy.pro} por ciclo mensal.${quotaScope()}`;
    proposalForm.prepend(badge);
  }
  const tell = (card, message, showPlan = false) => {
    let notice = card.querySelector('.tool-quota-notice');
    if (!notice) { notice = document.createElement('p'); notice.className = 'tool-quota-notice'; notice.setAttribute('role', 'alert'); card.querySelector('.tool-content')?.prepend(notice); }
    notice.replaceChildren(document.createTextNode(message));
    if (showPlan) {
      const link = document.createElement('a'); link.href = '/planos/'; link.textContent = 'Comparar com o Pro'; notice.append(link);
    }
  };
  async function reserve(card, item) {
    const prior = pending.get(item.tool);
    if (prior) {
      tell(card, 'Uma solicitação desta ferramenta já está em andamento. Aguarde a conclusão.');
      return false;
    }
    const task = (async () => {
      const response = await fetch('/api/tools/usage', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool: item.tool, ...(activeOrg() ? { organizationId: activeOrg() } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Object.assign(new Error(data.error || 'Não foi possível validar sua cota.'), { upgrade: data.upgradeRequired });
      const badge = ensureBadge(card, item);
      badge.textContent = `${data.tier === 'pro' ? 'Plano Pro' : 'Plano gratuito'}: ${data.remaining} de ${data.limit} usos restantes ${data.tier === 'pro' ? 'neste ciclo' : 'neste mês'}.${quotaScope()}`;
      const notice = card.querySelector('.tool-quota-notice'); if (notice) notice.remove();
      return true;
    })().catch((error) => { tell(card, error.message, Boolean(error.upgrade)); return false; })
      .finally(() => pending.delete(item.tool));
    pending.set(item.tool, task); return task;
  }
  const byElement = new Map();
  for (const { card, item } of cards.values()) {
    for (const id of item.actions || []) { const node = document.getElementById(id); if (node) byElement.set(node, { card, item }); }
    for (const id of item.changes || []) { const node = document.getElementById(id); if (node) byElement.set(node, { card, item, change: true }); }
  }
  const replay = new WeakSet();
  document.addEventListener('click', (event) => {
    const node = event.target instanceof Element ? event.target.closest('button') : null;
    const entry = node && byElement.get(node);
    if (!entry || entry.change || replay.has(node)) { if (node && replay.has(node)) replay.delete(node); return; }
    event.preventDefault(); event.stopImmediatePropagation();
    if (node.id === 'duns-lookup-cnpj') {
      const cnpj = document.getElementById('duns-cnpj').value.toUpperCase().replace(/[^0-9A-Z]/g, '');
      if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj)) { node.dispatchEvent(new CustomEvent('duns-invalid')); return; }
    } else if (node.id === 'c-calc') {
      const requiredValues = ['c-sales', 'c-base', 'c-bonus'].map((id) => document.getElementById(id));
      const missing = requiredValues.find((input) => !input.value.trim());
      if (missing) {
        missing.setCustomValidity('Preencha este campo para calcular a estimativa.');
        missing.reportValidity();
        missing.addEventListener('input', () => missing.setCustomValidity(''), { once: true });
        return;
      }
      const commissionInputs = [...requiredValues, document.getElementById('c-cancelled'), document.getElementById('c-goal')];
      const invalid = commissionInputs.find((input) => !input.checkValidity());
      if (invalid) { invalid.reportValidity(); return; }
      const sales = Number(requiredValues[0].value);
      const cancelled = document.getElementById('c-cancelled');
      if (Number(cancelled.value) > sales || commissionInputs.slice(0, 1).concat(commissionInputs.slice(3)).some(input => Number(input.value) > 1e12)) {
        const field = Number(cancelled.value) > sales ? cancelled : commissionInputs.find(input => Number(input.value) > 1e12);
        field.setCustomValidity('Confira os valores. Cancelamentos não podem exceder as vendas e valores monetários devem ser até 1 trilhão.');
        field.reportValidity();
        field.addEventListener('input', () => field.setCustomValidity(''), { once: true });
        return;
      }
      if (node.form && !node.form.reportValidity()) return;
    } else if (node.form && !node.form.reportValidity()) return;
    if (node.disabled) return;
    node.disabled = true;
    void reserve(entry.card, entry.item).then((ok) => {
      node.disabled = false;
      if (ok) { replay.add(node); node.click(); }
    }).catch(() => { node.disabled = false; });
  }, true);
  document.addEventListener('change', (event) => {
    const node = event.target;
    if (node instanceof Element && replay.has(node)) { replay.delete(node); return; }
    const entry = node instanceof Element ? byElement.get(node) : null;
    if (!entry?.change) return;
    event.stopImmediatePropagation();
    const files = [...(node.files || [])]; if (!files.length) return;
    void reserve(entry.card, entry.item).then((ok) => {
      if (!ok) { node.value = ''; return; }
      replay.add(node);
      const transfer = new DataTransfer(); files.forEach((file) => transfer.items.add(file)); node.files = transfer.files;
      node.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }, true);
  proposalForm?.addEventListener('submit', () => {
    let organization = proposalForm.querySelector('input[name="organization_id"]');
    if (!organization) {
      organization = document.createElement('input'); organization.type = 'hidden'; organization.name = 'organization_id';
      proposalForm.append(organization);
    }
    organization.value = activeOrg();
  });
  // A file may be selected while the catalog is loading. Deliver its change
  // after the quota listeners are installed so the selection is not lost.
  for (const [node, type] of queued) {
    if (!node.isConnected) continue;
    if (type === 'change') node.dispatchEvent(new Event('change', { bubbles: true }));
    else node.click();
  }
})();
