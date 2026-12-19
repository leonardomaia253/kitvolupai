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
validUntil.value = [suggestedDate.getFullYear(), String(suggestedDate.getMonth() + 1).padStart(2, '0'), String(suggestedDate.getDate()).padStart(2, '0')].join('-');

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
      row.append(link, ' ', remove); historyList.append(row);
    }
    nextOffset = data.nextOffset;
    historyMore.hidden = nextOffset === null;
    historyStatus.textContent = historyList.children.length ? '' : 'Nenhuma proposta salva nesta organização.';
  } catch (error) { if (generation === historyRequest) historyStatus.textContent = error.message; }
}
historyOrg.addEventListener('change', () => { saveOrg.value = historyOrg.value; updateSave(); void loadHistory(); });
saveOrg.addEventListener('change', () => { historyOrg.value = saveOrg.value; void loadHistory(); });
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
    }
    let active = ''; try { active = sessionStorage.getItem('kit:active-organization') || ''; } catch { /* storage unavailable */ }
    if (workspace.organizations.some(org => org.id === active)) saveOrg.value = historyOrg.value = active;
    saveOptions.hidden = false; historySection.hidden = false;
    await loadHistory();
  } catch { /* The proposal form remains available without an account. */ }
})();
