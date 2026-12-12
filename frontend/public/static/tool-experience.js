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
  const app=document.createElement('section'); app.className='tool-app';
  const directory=document.createElement('div'); directory.className='tool-launcher';
  const intro=document.createElement('header'); intro.className='launcher-heading';
  intro.innerHTML='<span class="section-label">VOLUP AI · KIT COMERCIAL ABERTO</span><h2>Qual é o próximo<br>passo de hoje?</h2><p>Escolha um fluxo. Você vai trabalhar em uma ferramenta por vez, com as próximas etapas sempre à mão.</p>';
  const search=document.createElement('label'); search.className='launcher-search';
  search.innerHTML='<span aria-hidden="true">⌕</span><input type="search" placeholder="Encontre uma ferramenta" aria-label="Encontre uma ferramenta">';
  directory.append(intro,search);
  const sections=new Map();
  for(const group of ['Prospecção','Relacionamento','Receita','Operação']){
    const section=document.createElement('section'); section.className='launcher-group';
    const heading=document.createElement('div'); heading.className='launcher-group-title'; heading.innerHTML='<h3>'+group+'</h3><span></span>';
    const list=document.createElement('div'); list.className='launcher-list'; section.append(heading,list); directory.append(section);
    sections.set(group,{section,count:heading.querySelector('span'),list});
  }
  entries.forEach((entry,index)=>{
    const link=document.createElement('a'); link.className='launcher-item'; link.href='/ferramentas/'+entry.slug+'/';
    link.dataset.search=(entry.title+' '+entry.description+' '+entry.group).toLocaleLowerCase('pt-BR');
    link.innerHTML='<span class="launcher-index">'+String(index+1).padStart(2,'0')+'</span><span class="launcher-copy"><b>'+entry.title+'</b><small>'+entry.description+'</small></span><span class="launcher-arrow" aria-hidden="true">↗</span>';
    entry.link=link; sections.get(entry.group)?.list.append(link);
  });
  for(const item of sections.values()) item.count.textContent=String(item.list.children.length).padStart(2,'0')+' FLUXOS';
  search.querySelector('input').addEventListener('input',(event)=>{
    const query=event.currentTarget.value.trim().toLocaleLowerCase('pt-BR');
    for(const entry of entries) entry.link.hidden=query&&!entry.link.dataset.search.includes(query);
    for(const item of sections.values()) item.section.hidden=![...item.list.children].some((link)=>!link.hidden);
  });
  const focus=document.createElement('section'); focus.className='tool-focus'; focus.hidden=true;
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
        pending.push(node);if(pending.length===3)flush();
      }else{flush();groups.push({node});}
    }
    flush();
    if(!groups.length)groups.push({labels:[]});
    const wrap=document.createElement('div'); wrap.className='flow-steps';
    if(anchor)content.insertBefore(wrap,anchor);else content.prepend(wrap);
    const steps=groups.map((group,index)=>{
      const step=document.createElement('section'); step.className='flow-step'; step.hidden=index>0;
      if(group.labels){const fields=document.createElement('div');fields.className='tool-fields';group.labels.forEach((item)=>fields.append(item));step.append(fields);}
      else if(group.node)step.append(group.node);
      wrap.append(step);return step;
    });
    fieldset?.remove();
    const nav=document.createElement('nav');nav.className='flow-controls';nav.setAttribute('aria-label','Etapas do fluxo');
    if(steps.length===1)nav.classList.add('is-single-step');
    const progress=document.createElement('div');progress.className='flow-progress';
    const counter=document.createElement('span');counter.className='flow-step-text';
    const tracks=document.createElement('div');tracks.className='flow-progress-tracks';steps.forEach(()=>tracks.append(document.createElement('i')));
    progress.append(counter,tracks);
    const buttonsBox=document.createElement('div');buttonsBox.className='flow-step-buttons';
    const prev=document.createElement('button');prev.type='button';prev.className='flow-prev';prev.textContent='Voltar etapa';
    const next=document.createElement('button');next.type='button';next.className='flow-next';
    buttonsBox.append(prev,next);nav.append(progress,buttonsBox);wrap.after(nav);
    let active=0;
    const render=()=>{
      steps.forEach((step,index)=>{step.hidden=active!==index;tracks.children[index].classList.toggle('is-complete',index<=active);});
      counter.textContent='ETAPA '+String(active+1).padStart(2,'0')+' DE '+String(steps.length).padStart(2,'0');
      prev.hidden=active===0;next.hidden=active===steps.length-1;
      next.textContent=active===steps.length-2?'Revisar informações →':'Próxima etapa →';
      content.classList.toggle('flow-not-ready',active!==steps.length-1);
    };
    prev.addEventListener('click',()=>{if(active>0){active--;render();wrap.scrollIntoView({behavior:'smooth',block:'start'});}});
    next.addEventListener('click',()=>{if(active<steps.length-1){active++;render();wrap.scrollIntoView({behavior:'smooth',block:'start'});}});
    render();
  }
  entries.forEach(makeFlow);
  function showDirectory(push){
    document.body.classList.remove('focused-tool-page');directory.hidden=false;focus.hidden=true;
    entries.forEach((item)=>{item.panel.hidden=true;});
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
    const path=decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)||'');
    const entry=entries.find((item)=>item.slug===path);if(entry)openTool(entry,false);else showDirectory(false);
  });
  window.kitNavigateToTool=(id)=>openTool(entries.find((entry)=>entry.id===id||entry.slug===id),true);
  const path=decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)||'');
  const legacy=location.hash.replace(/^#/,'');
  const initial=entries.find((entry)=>entry.slug===path||entry.id===path||entry.id===legacy);
  if(initial)openTool(initial,false);else{history.replaceState({kitDirectory:true},'','/ferramentas/');showDirectory(false);}
})();
