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
  const controls=document.createElement('div'); controls.className='launcher-controls';
  const areaLabel=document.createElement('label');areaLabel.className='launcher-area-filter';
  const areaSelect=document.createElement('select');areaSelect.className='launcher-filter-select';areaSelect.setAttribute('aria-label','Filtrar por área');areaLabel.append(areaSelect);
  const search=document.createElement('label'); search.className='launcher-search';
  search.innerHTML='<input type="search" placeholder="Buscar ferramenta" aria-label="Buscar ferramenta">';
  controls.append(areaLabel,search);
  const emptySearch=document.createElement('p'); emptySearch.className='launcher-empty';emptySearch.setAttribute('role','status');emptySearch.setAttribute('aria-live','polite');emptySearch.textContent='Nenhuma tarefa encontrada. Tente outro termo.';emptySearch.hidden=true;
  const grid=document.createElement('div');grid.className='gc-grid';grid.setAttribute('aria-label','Ferramentas comerciais');
  directory.append(controls,emptySearch,grid);
  let activeGroup='Todas';
  const groups=['Todas',...new Set(entries.map((entry)=>entry.group))];
  for(const group of groups){const option=document.createElement('option');option.value=group;option.textContent=group==='Todas'?'Todas as áreas':group;areaSelect.append(option);}
  const photoFiles={
    'tool-discount':'discount.jpg','tool-cnpj':'cnpj.jpg','tool-lead':'lead.jpg',
    'tool-csv':'csv.jpg','tool-followup':'followup.jpg','tool-meeting':'meeting.jpg',
    'tool-messages':'messages.jpg','tool-goals':'goals.jpg','tool-search':'materials.jpg',
    'tool-short':'links.jpg','tool-commission':'commission.jpg','tool-calendar':'calendar.jpg',
    'tool-crm':'crm.jpg','tool-documents':'documents.jpg','tool-seo':'seo.jpg'
  };
  let visibleEntries=[...entries];
  const cards=[];
  const searchInput=search.querySelector('input');
  function filterEntries(){const query=searchInput.value.trim().toLocaleLowerCase('pt-BR');visibleEntries=entries.filter((entry)=>(activeGroup==='Todas'||entry.group===activeGroup)&&(!query||(entry.title+' '+entry.description+' '+entry.group).toLocaleLowerCase('pt-BR').includes(query)));cards.forEach(({entry,card})=>{card.hidden=!visibleEntries.includes(entry);});emptySearch.hidden=visibleEntries.length>0;}
  entries.forEach((entry)=>{
    const card=document.createElement('button');card.type='button';card.className='gc-card';card.setAttribute('aria-label',`Abrir ferramenta: ${entry.title}`);
    const poster=document.createElement('span');poster.className='gc-poster';
    const photo=document.createElement('img');photo.className='gc-photo';photo.src='/static/tool-covers/'+photoFiles[entry.id];photo.alt='';photo.loading='lazy';photo.decoding='async';photo.draggable=false;
    photo.addEventListener('error',()=>{poster.classList.add('photo-unavailable');},{once:true});entry.image=photo.src;poster.append(photo);
    const copy=document.createElement('span');copy.className='gc-card-copy';
    const category=document.createElement('span');category.className='gc-card-category';category.textContent=entry.group;
    const title=document.createElement('strong');title.className='gc-card-title';title.textContent=entry.title;
    const description=document.createElement('span');description.className='gc-card-description';description.textContent=entry.description;
    copy.append(category,title,description);card.append(poster,copy);
    card.addEventListener('click',()=>openTool(entry,true));
    cards.push({entry,card});grid.append(card);
  });
  searchInput.addEventListener('input',filterEntries);
  areaSelect.addEventListener('change',()=>{activeGroup=areaSelect.value;filterEntries();});
  filterEntries();  const focus=document.createElement('section'); focus.className='tool-focus'; focus.hidden=true;
  const flowCopy={
    'tool-discount':[['Condição que pretende oferecer','Informe preço, desconto e limite real da política comercial.'],['Custo e margem','Preencha o custo apenas se quiser avaliar margem bruta.'],['Contexto para a decisão','Inclua o motivo para facilitar a revisão da condição.']],
    'tool-cnpj':[['Identifique a empresa','Consulte o cadastro e confira os dados públicos antes de prospectar.']],
    'tool-lead':[['Contato e empresa','Registre quem é a pessoa e de qual empresa ela faz parte.'],['Origem e potencial','Use a origem real; valor estimado é opcional.'],['Problema e prazo','Avalie a aderência e o prazo com base no que o cliente disse.'],['Compra e orçamento','Registre apenas o que foi confirmado na conversa.']],
    'tool-csv':[['Escolha e revise o arquivo','Confira os registros separados antes de baixar os CSVs.']],
    'tool-followup':[['Oportunidade','Informe contato, empresa, etapa e valor estimado se conhecer.'],['Contato e retorno','A agenda sinaliza falta de retorno com base no último contato.'],['Próxima ação','Registre a ação combinada e quando ela deve acontecer.']],
    'tool-meeting':[['Notas da conversa','Use os rótulos de ação, decisão e risco para separar os pontos.']],
    'tool-messages':[['Canal, objetivo e destinatário','Escolha o canal e defina para quem a mensagem será escrita.'],['Contexto e próximo passo','Use o contexto real da conversa para criar uma mensagem útil. Revise o rascunho antes de enviar.']],
    'tool-goals':[['Meta e realizado','Informe os valores do mesmo time e período.'],['Pipeline e conversão','A projeção usa a taxa que você informar.'],['Período de análise','Defina as datas usadas para calcular o ritmo.']],
    'tool-search':[['Arquivos para consulta','Selecione arquivos locais ou use a biblioteca da organização.'],['Pesquisar nos materiais','Digite palavras ou frases para localizar conteúdo nos arquivos selecionados.']],
    'tool-short':[['Destino e identificação','Informe o endereço e os marcadores da campanha.'],['Gerar e acompanhar','Revise o destino com UTM antes de criar o link.']],
    'tool-commission':[['Vendas e meta','Use valores do mesmo período e política.'],['Taxas da regra','Informe as taxas base e o acelerador aprovados pela empresa.']],
    'tool-calendar':[['Participantes','Defina cliente, contato e responsável.'],['Data e duração','Escolha o horário do convite e o tempo previsto.'],['Pauta e arquivo','Revise os detalhes que irão no convite.']],
    'tool-crm':[['Conexão do CRM','Escolha o CRM conectado. A conexão é somente leitura.'],['Exportação de oportunidades','Ou carregue um CSV exportado do CRM. O CSV de contatos fica na ferramenta de limpeza.'],['Filtros do pipeline','Escolha quais negócios revisar, por responsável e etapa.'],['Buscar e registrar próximo passo','Encontre um negócio e adicione o acompanhamento à agenda unificada do Kit.']],
    'tool-documents':[['Escolha a operação','Selecione o que quer fazer e informe os intervalos quando for separar páginas.'],['Adicione arquivos compatíveis','Confira os nomes e a ordem dos arquivos antes de processar. Os documentos ficam no seu dispositivo.']],
    'tool-seo':[['Página e dispositivo','Informe a URL pública e selecione a estratégia de análise.'],['Relatório e plano de ação','Compare a pontuação, os achados técnicos e os próximos ajustes.']],
  };
  const bar=document.createElement('div'); bar.className='flow-topbar';
  bar.innerHTML='<a class="flow-back" href="/ferramentas/">Todas as ferramentas</a>';
  const header=document.createElement('header'); header.className='focus-heading';
  const label=document.createElement('p'); label.className='focus-category';
  const title=document.createElement('h1'); title.tabIndex=-1; const desc=document.createElement('p'); header.append(label,title,desc);
  const stage=document.createElement('section'); stage.className='focus-stage'; stage.append(...panels);
  focus.append(bar,header,stage); app.append(directory,focus); workspace.replaceWith(app);
  function makeFlow(entry){
    const content=entry.content; if(!content||content.dataset.flowReady)return; content.dataset.flowReady='true';
    const anchor=content.querySelector(':scope > .crm-provider-actions,:scope > .tool-fields,:scope > label,:scope > .file-drop,:scope > .material-search,:scope > .cnpj-search-form');
    const fieldset=content.querySelector(':scope > .tool-fields');
    const sequence=[];
    for(const node of [...content.children]){
      if(node.matches('.tool-fields'))sequence.push(...[...node.children].filter((child)=>child.matches('label')));
      else if(node.matches('.crm-provider-actions,label,.file-drop,.material-search,.cnpj-search-form'))sequence.push(node);
    }
    const groups=[];let pending=[];
    const flush=()=>{if(pending.length){groups.push({labels:pending});pending=[];}};
    for(const node of sequence){
      if(node.matches('.crm-provider-actions')){flush();groups.push({node});}
      else if(node.matches('label')&&!node.classList.contains('file-drop')){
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
      const stepTitle=document.createElement('h2');stepTitle.id=`${entry.id}-step-${index+1}-title`;stepTitle.tabIndex=-1;stepTitle.textContent=copy?.[0]||'Configure sua tarefa';step.setAttribute('aria-labelledby',stepTitle.id);
      heading.append(stepTitle);
      if(copy?.[1]){const stepDescription=document.createElement('p');stepDescription.textContent=copy[1];heading.append(stepDescription);}
      step.append(heading);
      if(group.labels){const fields=document.createElement('div');fields.className='tool-fields';group.labels.forEach((item)=>fields.append(item));step.append(fields);}
      else if(group.node)step.append(group.node);
      wrap.append(step);return step;
    });
    // Preserve result controls and nested content left inside the field group.
    if (fieldset) fieldset.replaceWith(...fieldset.childNodes);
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
      next.textContent=active===steps.length-2?'Revisar informações':'Próxima etapa';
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
  function showDirectory(push,moveFocus=false){
    document.body.classList.remove('focused-tool-page');directory.hidden=false;focus.hidden=true;
    entries.forEach((item)=>{item.panel.hidden=true;});
    if(push)history.pushState({kitDirectory:true},'','/ferramentas/');
    if(moveFocus)searchInput?.focus({preventScroll:true});
    window.scrollTo({top:0,behavior:'smooth'});
  }
  function openTool(entry,push){
    if(!entry)return;
    document.body.classList.add('focused-tool-page');directory.hidden=true;focus.hidden=false;
    entry.panel.open=true;
    label.textContent=entry.group;
    title.textContent=entry.title;desc.textContent=entry.description;
    entries.forEach((item)=>{item.panel.hidden=item!==entry;});
    title.focus({preventScroll:true});
    if(push&&location.pathname!=='/ferramentas/'+entry.slug+'/')history.pushState({kitTool:entry.slug},'','/ferramentas/'+entry.slug+'/');
    window.scrollTo({top:0,behavior:'smooth'});
  }
  bar.querySelector('.flow-back').addEventListener('click',(event)=>{event.preventDefault();showDirectory(true,true);});
  window.addEventListener('popstate',()=>{
    let path=decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)||'');
    if(path==='propostas-paradas')path='follow-ups';
    const entry=entries.find((item)=>item.slug===path);if(entry)openTool(entry,false);else showDirectory(false,true);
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
