(() => {
  const root = document.querySelector('#plan-comparison-data');
  if (!root) return;
  const names = {pricing:'Preço e desconto',cnpj:'Consulta CNPJ',leads:'Qualificação de leads',csv:'Limpeza CSV',
    followups:'Follow-ups',meetings:'Notas de reunião',messages:'Mensagens',goals:'Metas',materials:'Materiais',
    links:'Links rastreáveis',commission:'Comissões',calendar:'Demonstrações',crm:'CRM',duns:'D-U-N-S',
    proposal:'Propostas',play:'Auditoria Google Play'};
  const cell = (tag, text) => { const el=document.createElement(tag); el.textContent=text; return el; };
  const usageRoot=document.querySelector('#plan-usage-data'), select=document.querySelector('#organization-select');
  let generation=0;
  async function loadUsage() {
    const current=++generation, org=select?.value;
    if (!org) { usageRoot.textContent='Selecione um espaço para consultar o consumo.'; return; }
    usageRoot.textContent='Consultando consumo…';
    try {
      const response=await fetch('/api/pricing/usage?'+new URLSearchParams({organizationId:org}),{cache:'no-store'});
      if (!response.ok) throw new Error();
      const data=await response.json();
      if (current!==generation) return;
      const table=document.createElement('table'), body=document.createElement('tbody');
      for (const item of data.items) {
        const row=document.createElement('tr'), label=cell('th',names[item.key] || ({documents:'Documentos',ai:'IA',seo_hour:'SEO por hora',seo_day:'SEO por dia'})[item.key] || item.key);
        const renewal=item.renewsAt?new Date(item.renewsAt).toLocaleString('pt-BR'): 'Sem uso na janela';
        label.scope='row'; row.append(label,cell('td',`${item.used} / ${item.limit}`),cell('td',String(item.remaining)),cell('td',renewal)); body.append(row);
      }
      const head=document.createElement('thead'), header=document.createElement('tr');
      for(const title of ['Recurso','Usado / limite','Restante','Próxima renovação']) { const th=cell('th',title); th.scope='col'; header.append(th); }
      head.append(header); table.append(head,body);
      const cost=(data.estimatedAiCostMicroBrl/1000000).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
      usageRoot.replaceChildren(cell('p',`${data.tier==='pro'?'Pro':'Gratuito'} · desde ${new Date(data.periodStart).toLocaleDateString('pt-BR',{timeZone:'UTC'})}`),table,cell('p',`Custo estimado de IA no período: ${cost}. SEO usa janelas móveis.`));
    } catch { if (current===generation) usageRoot.textContent='Não foi possível consultar o consumo. Tente atualizar.'; }
  }
  window.addEventListener('kit:organization-changed',()=>void loadUsage());
  if (select) new MutationObserver(()=>void loadUsage()).observe(select,{childList:true});
  select?.addEventListener('change',()=>void loadUsage());
  document.querySelector('#plan-usage-refresh')?.addEventListener('click',()=>void loadUsage());
  void (async () => {
    try {
      const embedded=document.getElementById('kit-pricing');
    const catalog=embedded ? JSON.parse(embedded.textContent) : await fetch('/api/pricing/catalog',{cache:'no-store'}).then(response=>{
      if (!response.ok) throw new Error();
      return response.json();
    });
      document.querySelector('#plan-price').textContent=(catalog.proPriceCents/100).toLocaleString('pt-BR',{style:'currency',currency:catalog.currency});
      document.querySelector('#plan-ai-limit').textContent=catalog.aiPerCycle;
      const table=document.createElement('table'), head=document.createElement('thead'), header=document.createElement('tr');
      for(const title of ['Recurso','Gratuito','Pro']) { const th=cell('th',title); th.scope='col'; header.append(th); }
      head.append(header); const body=document.createElement('tbody');
      const rows=Object.entries(catalog.tools).map(([key,limit])=>[names[key] || key,limit.free,limit.pro]);
      rows.push(['Documentos (unidades)',catalog.documents.free,catalog.documents.pro],
        ['IA (gerações)',0,catalog.aiPerCycle],['SEO / hora',catalog.seo.free.hour,catalog.seo.pro.hour],
        ['SEO / dia',catalog.seo.free.day,catalog.seo.pro.day]);
      for(const [name,free,pro] of rows) {
        const row=document.createElement('tr'), label=cell('th',name); label.scope='row';
        row.append(label,cell('td',String(free)),cell('td',String(pro))); body.append(row);
      }
      table.append(head,body); root.replaceChildren(table);
    } catch { root.textContent='Não foi possível carregar as cotas. Recarregue a página para comparar.'; }
  })();
})();
