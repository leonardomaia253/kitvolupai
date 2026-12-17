(() => {
  const results = document.getElementById('crm-result');
  if (!results) return;
  let dialog, selected, records, saving = false;
  const element = (tag, text) => { const node = document.createElement(tag); if (text) node.textContent = text; return node; };
  function createDialog() {
    dialog = element('dialog'); dialog.className = 'crm-qualification-dialog';
    const heading = element('h2', 'Registrar qualificação no CRM'); heading.id = 'crm-qualification-title';
    dialog.setAttribute('aria-labelledby', heading.id);
    const form = element('form'), target = element('p'), label = element('label', 'Qualificação salva');
    const select = element('select'); select.required = true; label.append(select);
    const preview = element('pre'), status = element('p'); status.setAttribute('role', 'status');
    const actions = element('div'); actions.className = 'row-actions';
    const submit = element('button', 'Registrar nota no CRM'); submit.type = 'submit'; submit.className = 'tool-button';
    const cancel = element('button', 'Cancelar'); cancel.type = 'button'; cancel.className = 'tool-button secondary';
    cancel.addEventListener('click', () => dialog.close());
    actions.append(submit, cancel); form.append(target, label, preview, actions, status); dialog.append(heading, form); document.body.append(dialog);
    select.addEventListener('change', () => {
      const record = records[Number(select.value)];
      preview.textContent = select.value !== '' && record ? note(record) : '';
    });
    form.addEventListener('submit', async event => {
      event.preventDefault(); if (saving || select.value === '' || !selected) return;
      const record = records[Number(select.value)], organizationId = activeOrganizationForStorage();
      if (!record || !organizationId) { status.textContent = 'Selecione uma organização e uma qualificação.'; return; }
      saving = true; submit.disabled = true; cancel.disabled = true; status.textContent = 'Registrando nota…';
      try {
        const response = await fetch('/api/integrations/' + selected.provider + '/qualification', {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ organizationId, dealId: selected.externalId, score: Math.round(record.leadScore),
            need: String(record.need || '').slice(0, 400), nextStep: String(record.action || '').slice(0, 500) })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Não foi possível confirmar o envio.');
        status.textContent = data.replay ? 'Esta nota já havia sido registrada.' : 'Nota registrada no negócio do CRM.';
        submit.disabled = true;
      } catch (error) {
        status.textContent = error instanceof TypeError ? 'O envio não foi confirmado. Confira o CRM antes de tentar novamente.' : error.message || 'Confira o CRM antes de tentar novamente.';
        submit.disabled = false;
      } finally { saving = false; cancel.disabled = false; }
    });
    dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  }
  function note(record) {
    return ['Qualificação: ' + Math.round(record.leadScore) + '/100',
      record.need && 'Necessidade: ' + String(record.need).slice(0, 400), 'Próximo passo: ' + String(record.action || '').slice(0, 500)].filter(Boolean).join('\n');
  }
  results.addEventListener('click', event => {
    const button = event.target.closest('[data-crm-qualify]'); if (!button) return;
    selected = crmRows.find(row => row.id === Number(button.dataset.crmQualify));
    if (!selected?.provider || !selected.externalId) return;
    records = readStore('followups').filter(row => Number.isFinite(row.leadScore) && row.action);
    if (!dialog) createDialog();
    const select = dialog.querySelector('select');
    select.replaceChildren(new Option('Selecione uma qualificação', ''));
    records.forEach((record, index) => select.add(new Option((record.company || record.name || 'Oportunidade') + ' · ' + Math.round(record.leadScore) + '/100', String(index))));
    dialog.querySelector('form > p').textContent = 'Destino ' + (selected.provider === 'hubspot' ? 'HubSpot' : 'Pipedrive') + ' · ' + (selected.name || selected.externalId) + ' · ID ' + selected.externalId;
    dialog.querySelector('pre').textContent = '';
    dialog.querySelector('[role=status]').textContent = records.length ? 'Revise o conteúdo antes de registrar a nota.' : 'Salve uma avaliação no Qualificador de leads primeiro.';
    dialog.querySelector('[type=submit]').disabled = !records.length;
    dialog.showModal();
  });
})();
