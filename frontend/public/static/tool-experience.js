(() => {
  const workspace = document.querySelector('.tool-workspace');
  if (!workspace) return;
  const buttons = [...workspace.querySelectorAll('.tool-nav-item')];
  const panels = [...workspace.querySelectorAll('.tool-panel')];
  const panelsById = new Map(panels.map((panel) => [panel.dataset.toolId, panel]));
  const oldGroups = [...workspace.querySelectorAll('.tool-nav-group')];
  if (!buttons.length || buttons.length !== panels.length) return;
  const entries = buttons.map((button,index) => {
    const copy=button.querySelector('.tool-nav-copy');
    const group=oldGroups.find((node)=>node.contains(button))?.dataset.toolGroup||'Ferramentas';
    const panel=panelsById.get(button.dataset.toolId);
    if(!panel)return null;
    return {id:button.dataset.toolId,slug:button.dataset.toolSlug,title:copy?.querySelector('b')?.textContent.trim()||('Ferramenta '+(index+1)),description:copy?.querySelector('small')?.textContent.trim()||'',group,content:panel.querySelector('.tool-content'),panel};
  });
  entries.splice(0,entries.length,...entries.filter(Boolean));
  workspace.querySelectorAll('.tool-result').forEach((result)=>{if(!result.hasAttribute('aria-live'))result.setAttribute('aria-live','polite');});
  const app=document.createElement('section'); app.className='tool-app';
  const directory=document.createElement('div'); directory.className='tool-launcher';
  const intro=document.createElement('header'); intro.className='launcher-heading';
  intro.innerHTML='<h2>O que você precisa resolver?</h2><p>Escolha uma tarefa para abrir o fluxo correspondente.</p>';
  const search=document.createElement('label'); search.className='launcher-search';
  search.innerHTML='<span aria-hidden="true">⌕</span><input type="search" placeholder="Encontre uma ferramenta" aria-label="Encontre uma ferramenta">';
  const emptySearch=document.createElement('p'); emptySearch.className='launcher-empty';emptySearch.setAttribute('role','status');emptySearch.setAttribute('aria-live','polite');emptySearch.textContent='Nenhuma ferramenta encontrada. Tente outro termo.';emptySearch.hidden=true;
  directory.append(intro,search,emptySearch);
  const sections=new Map();
  for(const group of ['Prospecção','Relacionamento','Receita','Operação','Marketing']){
    const section=document.createElement('section'); section.className='launcher-group';
    const heading=document.createElement('div'); heading.className='launcher-group-title'; heading.innerHTML='<h3>'+group+'</h3><span></span>';
    const list=document.createElement('div'); list.className='launcher-list'; section.append(heading,list); directory.append(section);
    sections.set(group,{section,count:heading.querySelector('span'),list});
  }
  entries.forEach((entry)=>{
    const link=document.createElement('a'); link.className='launcher-item'; link.href='/ferramentas/'+entry.slug+'/';
    link.dataset.search=(entry.title+' '+entry.description+' '+entry.group).toLocaleLowerCase('pt-BR');
    link.innerHTML='<span class="launcher-copy"><b>'+entry.title+'</b><small>'+entry.description+'</small></span>';
    entry.link=link; sections.get(entry.group)?.list.append(link);
  });
  for(const item of sections.values()) item.count.textContent=item.list.children.length+' ferramentas';
  search.querySelector('input').addEventListener('input',(event)=>{
    const query=event.currentTarget.value.trim().toLocaleLowerCase('pt-BR');
    for(const entry of entries) entry.link.hidden=query&&!entry.link.dataset.search.includes(query);
    for(const item of sections.values()) item.section.hidden=![...item.list.children].some((link)=>!link.hidden);
    emptySearch.hidden=entries.some((entry)=>!entry.link.hidden);
  });
  const focus=document.createElement('section'); focus.className='tool-focus'; focus.hidden=true;
  const flowCopy={
    'tool-discount':[['Condição que pretende oferecer','Informe preço, desconto e limite real da política comercial.'],['Custo e margem','Preencha o custo apenas se quiser avaliar margem bruta.'],['Contexto para a decisão','Inclua o motivo para facilitar a revisão da condição.']],
    'tool-cnpj':[['Identifique a empresa','Consulte o cadastro e confira os dados públicos antes de prospectar.']],
    'tool-lead':[['Contato e empresa','Registre quem é a pessoa e de qual empresa ela faz parte.'],['Origem e potencial','Use a origem real; valor estimado é opcional.'],['Problema e prazo','Avalie a aderência e o prazo com base no que o cliente disse.'],['Compra e orçamento','Registre apenas o que foi confirmado na conversa.']],
    'tool-csv':[['Escolha e revise o arquivo','Confira os registros separados antes de baixar os CSVs.']],
    'tool-followup':[['Oportunidade','Informe contato, empresa, etapa e valor estimado se conhecer.'],['Contato e retorno','A agenda sinaliza falta de retorno com base no último contato.'],['Próxima ação','Registre a ação combinada e quando ela deve acontecer.']],
    'tool-meeting':[['Notas da conversa','Use os rótulos de ação, decisão e risco para separar os pontos.']],
    'tool-messages':[['Canal, objetivo e destinatário','Escolha o canal e defina para quem a mensagem será escrita.'],['Contexto e próximo passo','Use o contexto real da conversa para criar uma mensagem útil.'],['Revisão do rascunho','Escolha o modelo local ou adapte com IA Pro; revise antes de enviar.']],
    'tool-goals':[['Meta e realizado','Informe os valores do mesmo time e período.'],['Pipeline e conversão','A projeção usa a taxa que você informar.'],['Período de análise','Defina as datas usadas para calcular o ritmo.']],
    'tool-search':[['Materiais e consulta','Selecione os arquivos e procure termos específicos.']],
    'tool-short':[['Destino e identificação','Informe o endereço e os marcadores da campanha.'],['Gerar e acompanhar','Revise o destino com UTM antes de criar o link.']],
    'tool-commission':[['Vendas e meta','Use valores do mesmo período e política.'],['Taxas da regra','Informe as taxas base e o acelerador aprovados pela empresa.']],
    'tool-calendar':[['Participantes','Defina cliente, contato e responsável.'],['Data e duração','Escolha o horário do convite e o tempo previsto.'],['Pauta e arquivo','Revise os detalhes que irão no convite.']],
    'tool-crm':[['Fonte dos negócios','Conecte um CRM ou carregue uma exportação de oportunidades. O CSV de contatos fica na ferramenta de limpeza.'],['Filtros e busca','Revise o pipeline pela etapa, responsável, prazo e valor.'],['Acompanhamento','Adicione negócios à agenda unificada do Kit; a conexão externa continua somente leitura.']],
    'tool-documents':[['Escolha a operação','Selecione o que quer fazer e informe os intervalos quando for separar páginas.'],['Adicione arquivos compatíveis','Confira os nomes e a ordem dos arquivos antes de processar. Os documentos ficam no seu dispositivo.']],
    'tool-seo':[['Página e dispositivo','Informe a URL pública e selecione a estratégia de análise.'],['Relatório e plano de ação','Compare a pontuação, os achados técnicos e os próximos ajustes.']],
  };
  const bar=document.createElement('div'); bar.className='flow-topbar';
  bar.innerHTML='<a class="flow-back" href="/ferramentas/"><span aria-hidden="true">←</span> Todas as ferramentas</a><span class="flow-brand"><i>v</i> KIT COMERCIAL · VOLUP AI</span>';
  const header=document.createElement('header'); header.className='focus-heading';
  const label=document.createElement('p'); label.className='section-label';
  const title=document.createElement('h1'); const desc=document.createElement('p'); header.append(label,title,desc);
  const stage=document.createElement('section'); stage.className='focus-stage'; stage.append(...panels);
  focus.append(bar,header,stage); app.append(directory,focus); workspace.replaceWith(app);
  function makeFlow(entry){
    const content=entry.content; if(!content||content.dataset.flowReady)return; content.dataset.flowReady='true';
    const anchor=content.querySelector(':scope > .tool-fields,:scope > label,:scope > .file-drop,:scope > .material-search');
    const fieldset=content.querySelector(':scope > .tool-fields');
    const sequence=[];
    for(const node of [...content.children]){
      if(node.matches('.tool-fields'))sequence.push(...[...node.children].filter((child)=>child.matches('label')));
      else if(node.matches('label,.file-drop,.material-search'))sequence.push(node);
    }
    const groups=[];let pending=[];
    const flush=()=>{if(pending.length){groups.push({labels:pending});pending=[];}};
    for(const node of sequence){
      if(node.matches('label')&&!node.classList.contains('file-drop')){
        if(node.classList.contains('flow-step-break-before'))flush();
        pending.push(node);if(pending.length===3)flush();
      }else{flush();groups.push({node});}
    }
    flush();
    if(!groups.length)groups.push({labels:[]});
    const wrap=document.createElement('div'); wrap.className='flow-steps';
    if(anchor)content.insertBefore(wrap,anchor);else content.prepend(wrap);
    const steps=groups.map((group,index)=>{
      const step=document.createElement('section'); step.className='flow-step'; step.hidden=index>0;step.setAttribute('role','group');step.setAttribute('aria-label',`Etapa ${index+1}`);
      const copy=flowCopy[entry.id]?.[index];
      const heading=document.createElement('header'); heading.className='flow-step-heading';
      const stepTitle=document.createElement('h2');stepTitle.id=`${entry.id}-step-${index+1}-title`;stepTitle.tabIndex=-1;stepTitle.textContent=copy?.[0]||`Etapa ${String(index+1).padStart(2,'0')}`;step.setAttribute('aria-labelledby',stepTitle.id);
      heading.append(stepTitle);
      if(copy?.[1]){const stepDescription=document.createElement('p');stepDescription.textContent=copy[1];heading.append(stepDescription);}
      step.append(heading);
      if(group.labels){const fields=document.createElement('div');fields.className='tool-fields';group.labels.forEach((item)=>fields.append(item));step.append(fields);}
      else if(group.node)step.append(group.node);
      wrap.append(step);return step;
    });
    fieldset?.remove();
    const nav=document.createElement('nav');nav.className='flow-controls';nav.setAttribute('aria-label','Etapas do fluxo');
    if(steps.length===1)nav.classList.add('is-single-step');
    const progress=document.createElement('div');progress.className='flow-progress';progress.setAttribute('role','status');progress.setAttribute('aria-live','polite');
    const counter=document.createElement('span');counter.className='flow-step-text';
    const tracks=document.createElement('div');tracks.className='flow-progress-tracks';tracks.setAttribute('aria-hidden','true');steps.forEach(()=>tracks.append(document.createElement('i')));
    progress.append(counter,tracks);
    const buttonsBox=document.createElement('div');buttonsBox.className='flow-step-buttons';
    const prev=document.createElement('button');prev.type='button';prev.className='flow-prev';prev.textContent='Voltar etapa';
    const next=document.createElement('button');next.type='button';next.className='flow-next';
    buttonsBox.append(prev,next);nav.append(progress,buttonsBox);wrap.after(nav);
    let active=0;
    const render=()=>{
      steps.forEach((step,index)=>{step.hidden=active!==index;tracks.children[index].classList.toggle('is-complete',index<=active);});
      counter.textContent='Etapa '+(active+1)+' de '+steps.length;
      prev.hidden=active===0;next.hidden=active===steps.length-1;
      next.textContent=active===steps.length-2?'Revisar informações →':'Próxima etapa →';
      content.classList.toggle('flow-not-ready',active!==steps.length-1);
    };
    const moveTo=(index)=>{active=index;render();steps[active].querySelector('h2')?.focus({preventScroll:true});wrap.scrollIntoView({behavior:'smooth',block:'start'});};
    prev.addEventListener('click',()=>{if(active>0)moveTo(active-1);});
    next.addEventListener('click',()=>{
      if(active>=steps.length-1)return;
      const invalid=[...steps[active].querySelectorAll('input,select,textarea')].find((field)=>!field.checkValidity());
      if(invalid){invalid.reportValidity();invalid.focus();return;}
      moveTo(active+1);
    });
    render();
  }
  entries.forEach(makeFlow);
  function showDirectory(push){
    document.body.classList.remove('focused-tool-page');directory.hidden=false;focus.hidden=true;
    entries.forEach((item)=>{item.panel.hidden=true;});
    if(push)history.pushState({kitDirectory:true},'','/ferramentas/');
    window.scrollTo({top:0,behavior:'smooth'});
  }
  function openTool(entry,push){
    if(!entry)return;
    document.body.classList.add('focused-tool-page');directory.hidden=true;focus.hidden=false;
    label.textContent=entry.group.toLocaleUpperCase('pt-BR')+' · KIT COMERCIAL';
    title.textContent=entry.title;desc.textContent=entry.description;stage.replaceChildren(entry.panel);
    entries.forEach((item)=>{item.panel.hidden=item!==entry;});
    if(push&&location.pathname!=='/ferramentas/'+entry.slug+'/')history.pushState({kitTool:entry.slug},'','/ferramentas/'+entry.slug+'/');
    window.scrollTo({top:0,behavior:'smooth'});
  }
  bar.querySelector('.flow-back').addEventListener('click',(event)=>{event.preventDefault();showDirectory(true);});
  app.addEventListener('click',(event)=>{
    const link=event.target.closest('.launcher-item');if(!link)return;
    const entry=entries.find((item)=>item.link===link);if(entry){event.preventDefault();openTool(entry,true);}
  });
  window.addEventListener('popstate',()=>{
    let path=decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)||'');
    if(path==='propostas-paradas')path='follow-ups';
    const entry=entries.find((item)=>item.slug===path);if(entry)openTool(entry,false);else showDirectory(false);
  });
  window.kitNavigateToTool=(id)=>openTool(entries.find((entry)=>entry.id===id||entry.slug===id),true);
  let path=decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)||'');
  const originalPath=path;
  if(path==='propostas-paradas')path='follow-ups';
  if(path!==originalPath)history.replaceState({kitTool:path},'','/ferramentas/'+path+'/');
  let legacy=location.hash.replace(/^#/,'');
  if(legacy==='tool-stale')legacy='tool-followup';
  const initial=entries.find((entry)=>entry.slug===path||entry.id===path||entry.id===legacy);
  if(initial)openTool(initial,false);else{history.replaceState({kitDirectory:true},'','/ferramentas/');showDirectory(false);}
})();
