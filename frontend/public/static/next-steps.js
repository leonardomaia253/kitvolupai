// Recommendations contain navigation only. Form values stay in the current tool.
(() => {
  const suggestions = {
    'precos-e-descontos':['Preparar proposta','Transforme a condição calculada em uma proposta comercial.','/proposta/'],
    'consulta-cnpj':['Avaliar oportunidade','Use os dados da empresa para iniciar a qualificação.','/ferramentas/qualificar-leads/'],
    'qualificar-leads':['Organizar próximo contato','Registre a próxima ação na agenda de oportunidades.','/ferramentas/follow-ups/'],
    'limpar-planilha':['Revisar pipeline','Se tiver uma exportação de oportunidades, revise o pipeline do CRM.','/ferramentas/pipeline-crm/'],
    'follow-ups':['Escrever mensagem','Prepare uma mensagem para o próximo contato.','/ferramentas/mensagens/'],
    'notas-de-reuniao':['Agendar próximo passo','Organize as ações da reunião na agenda.','/ferramentas/follow-ups/'],
    'mensagens':['Criar convite','Se o próximo passo for uma reunião, prepare um convite.','/ferramentas/demonstracoes/'],
    'metas':['Estimar comissão','Calcule a comissão com as regras da equipe.','/ferramentas/comissoes/'],
    'materiais':['Preparar proposta','Use o material encontrado como referência para uma proposta.','/proposta/'],
    'links-rastreaveis':['Escrever mensagem','Prepare uma mensagem para compartilhar o link.','/ferramentas/mensagens/'],
    'comissoes':['Acompanhar meta','Veja o ritmo de vendas do período.','/ferramentas/metas/'],
    'demonstracoes':['Preparar mensagem','Escreva uma mensagem para acompanhar o convite.','/ferramentas/mensagens/'],
    'pipeline-crm':['Organizar próximo contato','Registre o acompanhamento na agenda do Kit.','/ferramentas/follow-ups/'],
    'documentos':['Buscar no material','Encontre termos no texto de arquivos compatíveis.','/ferramentas/materiais/'],
    'auditoria-seo':['Preparar mensagem','Resuma as recomendações em uma mensagem comercial.','/ferramentas/mensagens/'],
    'duns':['Auditar publicação','Se estiver preparando um app Android, revise os requisitos do Google Play.','/ferramentas/google-play/'],
    'google-play':['Comparar planos','Veja as cotas disponíveis para continuar suas análises.','/planos/'],
  };
  const quotaKeys = {
    'precos-e-descontos':'pricing','consulta-cnpj':'cnpj','qualificar-leads':'leads',
    'limpar-planilha':'csv','follow-ups':'followups','notas-de-reuniao':'meetings',
    mensagens:'messages',metas:'goals',materiais:'materials','links-rastreaveis':'links',
    comissoes:'commission',demonstracoes:'calendar','pipeline-crm':'crm',duns:'duns','google-play':'play',
  };
  const embedded=document.getElementById('kit-pricing');
  let pricing=embedded ? Promise.resolve(JSON.parse(embedded.textContent)) : null;
  const getPricing = () => pricing ||= fetch('/api/pricing/catalog').then(response => {
    if (!response.ok) throw new Error();
    return response.json();
  }).catch(() => { pricing = null; return null; });
  window.kitOfferNext = anchor => {
    const slug = document.body.dataset.toolSlug;
    const suggestion = suggestions[slug];
    if (!anchor || !suggestion) return;
    const parent = anchor.parentElement;
    if (!parent) return;
    let card = parent.querySelector(':scope > .next-step-card');
    if (!card) {
      card = document.createElement('aside'); card.className = 'next-step-card';
      const copy = document.createElement('div');
      const title = document.createElement('strong'); title.textContent = 'Próximo passo sugerido';
      const description = document.createElement('p'); description.textContent = suggestion[1];
      copy.append(title, description);
      const link = document.createElement('a'); link.href = suggestion[2]; link.textContent = suggestion[0]; link.dataset.nextStep = 'true';
      card.append(copy, link); anchor.after(card);
      if (quotaKeys[slug]) void getPricing().then(data => {
        const quota = data?.tools?.[quotaKeys[slug]];
        if (!Number.isInteger(quota?.free) || !Number.isInteger(quota?.pro)) return;
        const note = document.createElement('p'); note.className = 'next-plan-note';
        note.textContent = `Pro oferece até ${quota.pro} usos por ciclo, com ${quota.free} no gratuito. `;
        const plans = document.createElement('a'); plans.href = '/planos/'; plans.textContent = 'Comparar planos';
        note.append(plans); copy.append(note);
      });
    }
    card.hidden = false;
  };
  document.addEventListener('input', event => {
    const panel = event.target.closest?.('.tool-content');
    panel?.querySelectorAll('.next-step-card').forEach(card => { card.hidden = true; });
  });
})();
