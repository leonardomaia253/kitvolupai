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
  intro.innerHTML='<h2>O que precisa resolver hoje?</h2><p>Encontre o próximo passo para o seu trabalho.</p>';
  const controls=document.createElement('div'); controls.className='launcher-controls';
  const areaLabel=document.createElement('label');areaLabel.className='launcher-area-filter';
  const areaSelect=document.createElement('select');areaSelect.className='launcher-filter-select';areaSelect.setAttribute('aria-label','Filtrar por área');areaLabel.append(areaSelect);
  const search=document.createElement('label'); search.className='launcher-search';
  search.innerHTML='<input type="search" placeholder="Buscar ferramenta" aria-label="Buscar ferramenta">';
  controls.append(areaLabel,search);
  const emptySearch=document.createElement('p'); emptySearch.className='launcher-empty';emptySearch.setAttribute('role','status');emptySearch.setAttribute('aria-live','polite');emptySearch.textContent='Nenhuma tarefa encontrada. Tente outro termo.';emptySearch.hidden=true;
  const carousel=document.createElement('section');carousel.className='gc-shell';carousel.setAttribute('aria-label','Ferramentas do Kit Comercial');carousel.setAttribute('aria-roledescription','carrossel');
  const carouselStage=document.createElement('div');carouselStage.className='gc-stage';carouselStage.tabIndex=0;carouselStage.setAttribute('aria-label','Prévia das ferramentas');carouselStage.setAttribute('aria-roledescription','área do carrossel');
  const floor=document.createElement('div');floor.className='gc-floor';floor.setAttribute('aria-hidden','true');carouselStage.append(floor);
  const bottom=document.createElement('div');bottom.className='gc-bottom';
  const activeInfo=document.createElement('div');activeInfo.className='gc-active-info';
  const activeTitle=document.createElement('a');activeTitle.className='gc-active-title';activeInfo.append(activeTitle);
  const announcement=document.createElement('p');announcement.className='gc-sr-only';announcement.setAttribute('aria-live','polite');announcement.setAttribute('aria-atomic','true');
  bottom.append(activeInfo,announcement);carousel.append(carouselStage,bottom);
  directory.append(intro,controls,emptySearch,carousel);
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
  let visibleEntries=[...entries],activeIndex=Math.min(2,entries.length-1),cardWidth=300,step=250,drag=0,dragging=false;
  let gesture=null,suppressClickUntil=0;
  const cards=[];
  const searchInput=search.querySelector('input');
  function wrap(index){return (index%visibleEntries.length+visibleEntries.length)%visibleEntries.length;}
  function measure(){const width=carouselStage.clientWidth||window.innerWidth;cardWidth=Math.min(310,Math.max(205,width*(width<=600?.58:.25)));step=Math.min(cardWidth*.86,Math.max(172,width*.28));renderCards();}
  function renderCards(){
    if(!visibleEntries.length)return;
    const selected=visibleEntries[wrap(activeIndex)];activeTitle.textContent=selected.title;activeTitle.href='/ferramentas/'+selected.slug+'/';
    cards.forEach((card,slot)=>{
      const entry=entries[slot],visibleIndex=visibleEntries.indexOf(entry);
      if(visibleIndex<0){card.hidden=true;card.tabIndex=-1;return;}
      const distance=visibleIndex-activeIndex;let relative=distance;
      if(distance>visibleEntries.length/2)relative-=visibleEntries.length;
      if(distance< -visibleEntries.length/2)relative+=visibleEntries.length;
      const offset=relative+drag,abs=Math.abs(offset),shown=Math.abs(relative)<=2;
      card.hidden=!shown;card.tabIndex=visibleIndex===wrap(activeIndex)?0:-1;card.setAttribute('aria-current',visibleIndex===wrap(activeIndex)?'true':'false');
      card.setAttribute('aria-label',visibleIndex===wrap(activeIndex)?`Abrir ${entry.title}`:`Selecionar ${entry.title}`);
      card.style.setProperty('--gc-x',`${offset*step}px`);card.style.setProperty('--gc-z',`${-Math.min(abs,3)*54}px`);card.style.setProperty('--gc-turn',`${-Math.max(-24,Math.min(24,offset*17))}deg`);card.style.setProperty('--gc-scale',String(1-Math.min(abs,3)*.075));card.style.setProperty('--gc-opacity',shown?String(1-Math.min(abs,2)*.12):'0');card.style.zIndex=String(10-Math.round(abs));
      card.toggleAttribute('data-active',visibleIndex===wrap(activeIndex));
    });
    announcement.textContent=selected.title;
  }
  function select(index,moveFocus=false){if(!visibleEntries.length)return;activeIndex=wrap(index);drag=0;renderCards();if(moveFocus)cards[entries.indexOf(visibleEntries[activeIndex])]?.focus({preventScroll:true});}
  function filterEntries(){const query=searchInput.value.trim().toLocaleLowerCase('pt-BR');visibleEntries=entries.filter((entry)=>(activeGroup==='Todas'||entry.group===activeGroup)&&(!query||(entry.title+' '+entry.description+' '+entry.group).toLocaleLowerCase('pt-BR').includes(query)));activeIndex=0;cards.forEach((card)=>{card.hidden=true;});emptySearch.hidden=visibleEntries.length>0;carousel.hidden=visibleEntries.length===0;renderCards();}
  entries.forEach((entry)=>{
    const card=document.createElement('button');card.type='button';card.className='gc-card';card.setAttribute('aria-roledescription','slide');
    const poster=document.createElement('span');poster.className='gc-poster';const photo=document.createElement('img');photo.className='gc-photo';photo.src='/static/tool-covers/'+photoFiles[entry.id];photo.alt='';photo.loading='lazy';photo.decoding='async';photo.draggable=false;photo.addEventListener('error',()=>{poster.classList.add('photo-unavailable');},{once:true});entry.image=photo.src;poster.append(photo);const overlay=document.createElement('span');overlay.className='gc-photo-overlay';overlay.textContent=entry.title;overlay.setAttribute('aria-hidden','true');poster.append(overlay);card.append(poster);
    card.addEventListener('click',()=>{if(performance.now()<suppressClickUntil)return;const index=visibleEntries.indexOf(entry);if(index<0)return;if(index===activeIndex)openTool(entry,true);else select(index);});
    cards.push(card);carouselStage.append(card);
  });
  searchInput.addEventListener('input',filterEntries);areaSelect.addEventListener('change',()=>{activeGroup=areaSelect.value;filterEntries();});
  activeTitle.addEventListener('click',(event)=>{event.preventDefault();const entry=visibleEntries[wrap(activeIndex)];if(entry)openTool(entry,true);});
  carousel.addEventListener('keydown',(event)=>{if(event.altKey||event.ctrlKey||event.metaKey)return;if(event.key==='ArrowRight'){event.preventDefault();select(activeIndex+1,event.target.closest('.gc-card')!==null);}else if(event.key==='ArrowLeft'){event.preventDefault();select(activeIndex-1,event.target.closest('.gc-card')!==null);}else if(event.key==='Home'){event.preventDefault();select(0,event.target.closest('.gc-card')!==null);}else if(event.key==='End'){event.preventDefault();select(visibleEntries.length-1,event.target.closest('.gc-card')!==null);}});
  carouselStage.addEventListener('pointerdown',(event)=>{if(!event.isPrimary||(event.pointerType==='mouse'&&event.button!==0))return;gesture={x:event.clientX,y:event.clientY,time:performance.now(),horizontal:false};});
  carouselStage.addEventListener('pointermove',(event)=>{if(!gesture)return;const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;if(!gesture.horizontal&&Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)){gesture=null;return;}if(!gesture.horizontal&&Math.abs(dx)>8){gesture.horizontal=true;carouselStage.setPointerCapture(event.pointerId);dragging=true;carouselStage.dataset.dragging='true';}if(gesture.horizontal)drag=Math.max(-1.15,Math.min(1.15,dx/step));renderCards();});
  function finishGesture(event,cancel=false){if(!gesture)return;const start=gesture;gesture=null;if(start.horizontal){const dx=event.clientX-start.x,velocity=Math.abs(dx)/Math.max(1,performance.now()-start.time);if(!cancel&&(Math.abs(dx)>Math.min(55,cardWidth*.18)||(Math.abs(dx)>14&&velocity>.35)))select(activeIndex+(dx<0?1:-1));suppressClickUntil=performance.now()+300;}drag=0;dragging=false;delete carouselStage.dataset.dragging;renderCards();if(carouselStage.hasPointerCapture?.(event.pointerId))carouselStage.releasePointerCapture(event.pointerId);}
  carouselStage.addEventListener('pointerup',(event)=>finishGesture(event));carouselStage.addEventListener('pointercancel',(event)=>finishGesture(event,true));
  window.addEventListener('resize',measure,{passive:true});
  const resizeObserver=new ResizeObserver(measure);resizeObserver.observe(carouselStage);
  measure();filterEntries();activeIndex=Math.min(2,visibleEntries.length-1);renderCards();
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
  bar.innerHTML='<a class="flow-back" href="/ferramentas/"><span aria-hidden="true">←</span> Todas as ferramentas</a>';
  const header=document.createElement('header'); header.className='focus-heading';
  const label=document.createElement('p'); label.className='focus-category';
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
      const stepTitle=document.createElement('h2');stepTitle.id=`${entry.id}-step-${index+1}-title`;stepTitle.tabIndex=-1;stepTitle.textContent=copy?.[0]||'Configure sua tarefa';step.setAttribute('aria-labelledby',stepTitle.id);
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
    entry.panel.open=true;
    label.textContent=entry.group.toLocaleUpperCase('pt-BR');
    title.textContent=entry.title;desc.textContent=entry.description;stage.replaceChildren(entry.panel);
    entries.forEach((item)=>{item.panel.hidden=item!==entry;});
    if(push&&location.pathname!=='/ferramentas/'+entry.slug+'/')history.pushState({kitTool:entry.slug},'','/ferramentas/'+entry.slug+'/');
    window.scrollTo({top:0,behavior:'smooth'});
  }
  bar.querySelector('.flow-back').addEventListener('click',(event)=>{event.preventDefault();showDirectory(true);});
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
