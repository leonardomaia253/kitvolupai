const items = document.querySelector('#items');
document.querySelector('#add-item').addEventListener('click', () => {
  if (items.children.length >= 100) return;
  const row = document.createElement('div');
  row.className = 'item-row';
  row.innerHTML = '<label>Descrição<input name="item_description" required maxlength="180" placeholder="Serviço ou produto"></label><label class="quantity">Quantidade<input name="item_quantity" required type="number" min="1" step="1" value="1"></label><label class="price">Preço unitário<input name="item_price" required type="number" min="0" step="0.01" placeholder="0,00"></label><button class="remove-item" type="button" aria-label="Remover item" title="Remover item">Remover</button>';
  items.append(row);
  row.querySelector('input').focus();
});
items.addEventListener('click', (event) => {
  if (event.target.matches('.remove-item') && items.children.length > 1) event.target.closest('.item-row').remove();
});
const validUntil = document.querySelector('[name="valid_until"]');
const suggestedDate = new Date(); suggestedDate.setDate(suggestedDate.getDate() + 14);
if (!validUntil.value) validUntil.value = [suggestedDate.getFullYear(), String(suggestedDate.getMonth() + 1).padStart(2, '0'), String(suggestedDate.getDate()).padStart(2, '0')].join('-');

const saveOptions = document.querySelector('#proposal-save-options');
const saveCheck = document.querySelector('#proposal-save');
const saveOrg = document.querySelector('#proposal-organization');
const historySection = document.querySelector('#proposal-history');
const historyOrg = document.querySelector('#proposal-history-org');
const historyList = document.querySelector('#proposal-history-list');
const historyStatus = document.querySelector('#proposal-history-status');
const historyMore = document.querySelector('#proposal-history-more');
const requestKey = document.querySelector('#proposal-request-key');
let nextOffset = null;
let historyRequest = 0;
const form = document.querySelector('#proposal-form');
const pricingOrgValue = document.querySelector('#pricing-organization-value');
const pricingApprovalValue = document.querySelector('#pricing-approval-value');
const pricingPanel = document.createElement('div');
pricingPanel.hidden = true;
pricingPanel.className = 'fields proposal-pricing-panel';
const orgLabel = document.createElement('label'); orgLabel.textContent = 'Política de preços';
const pricingOrg = document.createElement('select');
pricingOrg.add(new Option('Proposta individual', '')); orgLabel.append(pricingOrg);
const approvalLabel = document.createElement('label'); approvalLabel.textContent = 'Aprovação de desconto';
const pricingApproval = document.createElement('select'); approvalLabel.append(pricingApproval);
const pricingStatus = document.createElement('p'); pricingStatus.setAttribute('role', 'status');
const costLabel=document.createElement('label');costLabel.textContent='Custo total do projeto na moeda da proposta';
const cost=document.createElement('input');cost.name='cost';cost.type='number';cost.min='0';cost.step='0.01';costLabel.append(cost);
pricingPanel.append(orgLabel,costLabel, approvalLabel, pricingStatus);
document.querySelector('[data-proposal-step="2"] .proposal-step-actions').before(pricingPanel);
let approvalLoad = 0;
async function loadApprovals() {
  const generation = ++approvalLoad, org = pricingOrg.value;
  const previous = pricingApprovalValue.value;
  pricingOrgValue.value = org;
  pricingApproval.replaceChildren(new Option('Sem aprovação selecionada', ''));
  pricingApprovalLabelVisibility(false);
  if (!org) { pricingApprovalValue.value = ''; pricingStatus.textContent = 'A política da equipe não será aplicada.'; return; }
  pricingStatus.textContent = 'Consultando aprovações da equipe…';
  try {
    const response = await fetch('/api/pricing/approvals?' + new URLSearchParams({organizationId:org}), {credentials:'same-origin', cache:'no-store'});
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (generation !== approvalLoad) return;
    for (const row of data.requests.filter(r => r.status === 'approved' && r.requesterId === data.userId)) {
      pricingApproval.add(new Option(`${row.context} · ${(row.referenceCents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})} · ${row.discountBps/100}%`, row.id));
    }
    pricingApproval.value = [...pricingApproval.options].some(o => o.value === previous) ? previous : '';
    pricingApprovalValue.value = pricingApproval.value;
    pricingApprovalLabelVisibility(pricingApproval.options.length > 1);
    pricingStatus.textContent = 'Acima do limite da equipe, selecione uma aprovação com o mesmo cliente, subtotal e desconto.';
  } catch { if (generation === approvalLoad) { pricingApprovalValue.value = ''; pricingStatus.textContent = 'Não foi possível consultar aprovações. Tente novamente ao selecionar a organização.'; } }
}
function pricingApprovalLabelVisibility(visible) { approvalLabel.hidden = !visible; }
pricingOrg.addEventListener('change', () => {
  pricingApprovalValue.value = ''; saveOrg.value = pricingOrg.value;
  if (!pricingOrg.value && saveCheck.checked) { saveCheck.checked = false; updateSave(); }
  void loadApprovals();
});
pricingApproval.addEventListener('change', () => { pricingApprovalValue.value = pricingApproval.value; });
const updateSave = () => {
  saveOrg.disabled = !saveCheck.checked;
  saveOrg.required = saveCheck.checked;
  requestKey.value = '';
};
saveCheck.addEventListener('change', updateSave);
form.addEventListener('input', () => { requestKey.value = ''; });
form.addEventListener('submit', () => {
  if (saveCheck.checked && !requestKey.value) requestKey.value = crypto.randomUUID();
});
updateSave();

async function loadHistory(offset = 0) {
  const generation = ++historyRequest;
  const organizationId = historyOrg.value;
  if (!organizationId) return;
  if (!offset) historyList.replaceChildren();
  historyMore.hidden = true;
  historyStatus.textContent = 'Carregando propostas…';
  try {
    const params = new URLSearchParams({ organizationId, offset: String(offset) });
    const response = await fetch(`/api/proposals?${params}`, { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) throw new Error('Não foi possível carregar as propostas.');
    const data = await response.json();
    if (generation !== historyRequest) return;
    for (const proposal of data.proposals) {
      const row = document.createElement('li');
      const link = document.createElement('a');
      link.href = `/api/proposals/${encodeURIComponent(proposal.id)}?${new URLSearchParams({ organizationId })}`;
      link.textContent = `${proposal.title} · ${proposal.client}`;
      const remove = document.createElement('button');
      remove.type = 'button'; remove.textContent = 'Excluir';
      remove.addEventListener('click', async () => {
        if (!confirm('Excluir esta proposta da organização?')) return;
        remove.disabled = true;
        try {
          const result = await fetch(`/api/proposals/${encodeURIComponent(proposal.id)}?${new URLSearchParams({ organizationId })}`, { method: 'DELETE', credentials: 'same-origin' });
          if (!result.ok) throw new Error();
          await loadHistory();
        } catch { historyStatus.textContent = 'Não foi possível excluir a proposta.'; remove.disabled = false; }
      });
      row.append(link);if(data.canDelete)row.append(' ',remove);historyList.append(row);
    }
    nextOffset = data.nextOffset;
    historyMore.hidden = nextOffset === null;
    historyStatus.textContent = historyList.children.length ? '' : 'Nenhuma proposta salva nesta organização.';
  } catch (error) { if (generation === historyRequest) historyStatus.textContent = error.message; }
}
function selectPricingOrg(org) {
  pricingOrg.value = org;
  pricingApprovalValue.value = '';
  void loadApprovals();
}
historyOrg.addEventListener('change', () => { saveOrg.value = historyOrg.value; updateSave(); selectPricingOrg(saveOrg.value); void loadHistory(); });
saveOrg.addEventListener('change', () => { historyOrg.value = saveOrg.value; selectPricingOrg(saveOrg.value); void loadHistory(); });
saveCheck.addEventListener('change', () => {
  if (saveCheck.checked && !pricingOrg.value && saveOrg.value) selectPricingOrg(saveOrg.value);
  if (saveCheck.checked && pricingOrg.value) saveOrg.value = pricingOrg.value;
});
historyMore.addEventListener('click', () => { if (nextOffset !== null) void loadHistory(nextOffset); });
void (async () => {
  try {
    const response = await fetch('/api/workspace', { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) return;
    const workspace = await response.json();
    if (!workspace.organizations?.length) return;
    for (const org of workspace.organizations) {
      saveOrg.add(new Option(org.name, org.id));
      historyOrg.add(new Option(org.name, org.id));
      pricingOrg.add(new Option(org.name, org.id));
    }
    pricingOrg.remove(0);
    let active = ''; try { active = sessionStorage.getItem('kit:active-organization') || ''; } catch { /* storage unavailable */ }
    if (workspace.organizations.some(org => org.id === pricingOrgValue.value)) active = pricingOrgValue.value;
    if (!workspace.organizations.some(org => org.id === active)) active = workspace.organizations[0].id;
    if (workspace.organizations.some(org => org.id === active)) saveOrg.value = historyOrg.value = active;
    pricingOrg.value = active;
    pricingPanel.hidden = false;
    await loadApprovals();
    saveOptions.hidden = false; historySection.hidden = false;
    await loadHistory();
  } catch { /* The proposal form remains available without an account. */ }
})();
