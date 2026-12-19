(() => {
  const policy = {
    'tool-discount': { tool: 'pricing', free: 100, pro: 1000, actions: ['d-calc'] },
    'tool-cnpj': { tool: 'cnpj', free: 20, pro: 200, actions: ['cnpj-search'] },
    'tool-lead': { tool: 'leads', free: 50, pro: 500, actions: ['l-score'] },
    'tool-csv': { tool: 'csv', free: 10, pro: 100, changes: ['csv-file'] },
    'tool-followup': { tool: 'followups', free: 50, pro: 500, actions: ['f-add'] },
    'tool-meeting': { tool: 'meetings', free: 20, pro: 200, actions: ['m-summarize'] },
    'tool-messages': { tool: 'messages', free: 20, pro: 200, actions: ['msg-generate'] },
    'tool-goals': { tool: 'goals', free: 20, pro: 200, actions: ['g-calc'] },
    'tool-search': { tool: 'materials', free: 20, pro: 200, actions: ['materials-search', 'materials-search-shared', 'materials-share'] },
    'tool-short': { tool: 'links', free: 20, pro: 500, actions: ['short-create'] },
    'tool-commission': { tool: 'commission', free: 50, pro: 500, actions: ['c-calc'] },
    'tool-calendar': { tool: 'calendar', free: 5, pro: 100, actions: ['cal-create', 'cal-check-availability', 'cal-create-connected'] },
    'tool-crm': { tool: 'crm', free: 20, pro: 200, actions: ['crm-load-provider', 'crm-ask'], changes: ['crm-file'] },
    'tool-duns': { tool: 'duns', free: 20, pro: 200, actions: ['duns-prepare', 'duns-lookup-cnpj'] },
  };
  const proposalPolicy = { tool: 'proposal', free: 10, pro: 100 };
  const pending = new Map();
  const activeOrg = () => { try { return sessionStorage.getItem('kit:active-organization') || ''; } catch { return ''; } };
  const monthLabel = 'por mês';
  const quotaScope = () => activeOrg() ? 'compartilhada pela equipe com este espaço ativo' : 'por endereço IP enquanto não há espaço ativo';
  const ensureBadge = (card, item) => {
    let badge = card.querySelector('.tool-quota');
    if (!badge) {
      badge = document.createElement('p'); badge.className = 'tool-quota'; badge.setAttribute('role', 'status');
      const content = card.querySelector('.tool-content'); content?.prepend(badge);
    }
    badge.textContent = `Plano gratuito: até ${item.free} usos por mês. Plano Pro: até ${item.pro} por ciclo mensal. A cota é ${quotaScope()}.`;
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
    badge.textContent = `Plano gratuito: até ${proposalPolicy.free} propostas por mês. Plano Pro: até ${proposalPolicy.pro} por ciclo mensal. A contagem é ${quotaScope()}.`;
    proposalForm.prepend(badge);
  }
  const tell = (card, message, showPlan = false) => {
    let notice = card.querySelector('.tool-quota-notice');
    if (!notice) { notice = document.createElement('p'); notice.className = 'tool-quota-notice'; notice.setAttribute('role', 'alert'); card.querySelector('.tool-content')?.prepend(notice); }
    notice.replaceChildren(document.createTextNode(message));
    if (showPlan) {
      const link = document.createElement('a'); link.href = '/conta/'; link.textContent = ' Ver plano Pro, R$ 99,90 por mês.'; notice.append(link);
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
      badge.textContent = `${data.tier === 'pro' ? 'Plano Pro' : 'Plano gratuito'}: ${data.remaining} de ${data.limit} usos restantes ${data.tier === 'pro' ? 'neste ciclo' : 'neste mês'}. A contagem é ${quotaScope()}.`;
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
})();
