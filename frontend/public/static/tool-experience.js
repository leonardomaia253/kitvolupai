function initializeToolExperience() {
  const scrollBehavior=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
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
  const directory=document.querySelector('.tool-launcher');
  if(!directory)return;
  function setPageMetadata(entry){
    if(entry && entry.slug===document.body.dataset.toolSlug) return;
    document.title=entry?`${entry.title} · Kit Volup AI`:'Ferramentas Comerciais — Kit Volup AI';
    const canonical=document.querySelector('link[rel="canonical"]');
    if(canonical)canonical.href='https://kit.volupai.com/ferramentas/'+(entry?entry.slug+'/':'');
    const description=document.querySelector('meta[name="description"]');
    if(description)description.content=entry?entry.description:'Ferramentas para organizar oportunidades, preparar propostas e acompanhar o trabalho comercial da sua equipe.';
  }
  const areaSelect=directory.querySelector('.launcher-filter-select');
  const search=directory.querySelector('.launcher-search');
  const emptySearch=directory.querySelector('.launcher-empty');
  const grid=directory.querySelector('.gc-grid');
  let activeGroup='Todas';
  let visibleEntries=[...entries];
  const cards=[];
  const searchInput=search.querySelector('input');
  function filterEntries(){const query=searchInput.value.trim().toLocaleLowerCase('pt-BR');visibleEntries=entries.filter((entry)=>(activeGroup==='Todas'||entry.group===activeGroup)&&(!query||(entry.title+' '+entry.description+' '+entry.group).toLocaleLowerCase('pt-BR').includes(query)));cards.forEach(({entry,card})=>{card.hidden=!visibleEntries.includes(entry);});emptySearch.hidden=visibleEntries.length>0;}
  entries.forEach((entry)=>{
    const card=[...grid.querySelectorAll('.gc-card')].find(node=>node.dataset.toolId===entry.id);
    if(!card)return;
    card.addEventListener('click',(event)=>{
      if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      event.preventDefault();openTool(entry,true);
    });
    cards.push({entry,card});
  });
  searchInput.addEventListener('input',filterEntries);
  areaSelect.addEventListener('change',()=>{activeGroup=areaSelect.value;filterEntries();});
  filterEntries();  const focus=document.createElement('section'); focus.className='tool-focus'; focus.hidden=true;
  const bar=document.createElement('div'); bar.className='flow-topbar';
  bar.innerHTML='<a class="flow-back" href="/ferramentas/">Todas as ferramentas</a>';
  const header=document.createElement('header'); header.className='focus-heading';
  const title=document.createElement('h1'); title.tabIndex=-1; const desc=document.createElement('p'); header.append(title,desc);
  const stage=document.createElement('section'); stage.className='focus-stage'; stage.append(...panels);
  focus.append(bar,header,stage); app.append(directory,focus); workspace.replaceWith(app);
  function showDirectory(push,moveFocus=false){
    setPageMetadata(null);
    document.body.classList.remove('focused-tool-page');directory.hidden=false;focus.hidden=true;
    entries.forEach((item)=>{item.panel.hidden=true;});
    if(push)history.pushState({kitDirectory:true},'','/ferramentas/');
    if(moveFocus)searchInput?.focus({preventScroll:true});
    window.scrollTo({top:0,behavior:scrollBehavior()});
  }
  function openTool(entry,push){
    if(!entry)return;
    if(push && document.body.dataset.toolSlug && entry.slug!==document.body.dataset.toolSlug) {
      location.assign('/ferramentas/'+entry.slug+'/');return;
    }
    setPageMetadata(entry);
    document.body.classList.add('focused-tool-page');directory.hidden=true;focus.hidden=false;
    entry.panel.open=true;
    const serverHeading=document.querySelector('.server-tool-heading');
    title.textContent=entry.slug===document.body.dataset.toolSlug && serverHeading?.dataset.seoTitle || entry.title;desc.textContent=entry.description;
    entries.forEach((item)=>{item.panel.hidden=item!==entry;});
    title.focus({preventScroll:true});
    if(push&&location.pathname!=='/ferramentas/'+entry.slug+'/')history.pushState({kitTool:entry.slug},'','/ferramentas/'+entry.slug+'/');
    window.scrollTo({top:0,behavior:scrollBehavior()});
  }
  // Use the canonical directory URL for a full document navigation.
  window.addEventListener('popstate',()=>{
    let path=decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)||'');
    if(path==='propostas-paradas')path='follow-ups';
    const entry=entries.find((item)=>item.slug===path);if(entry)openTool(entry,false);else showDirectory(false,true);
  });
  const routes=JSON.parse(document.body.dataset.toolRoutes || '{}');
  window.kitNavigateToTool=(id)=>{
    const entry=entries.find((item)=>item.id===id||item.slug===id);
    if(entry) return openTool(entry,true);
    if(Object.hasOwn(routes,id)) location.assign('/ferramentas/'+routes[id]+'/');
  };
  let path=decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)||'');
  const originalPath=path;
  if(path==='propostas-paradas')path='follow-ups';
  if(path!==originalPath)history.replaceState({kitTool:path},'','/ferramentas/'+path+'/');
  let legacy=location.hash.replace(/^#/,'');
  if(legacy==='tool-stale')legacy='tool-followup';
  const initial=entries.find((entry)=>entry.slug===path||entry.id===path||entry.id===legacy);
  document.body.classList.add('js-tools-ready');
  if(initial)openTool(initial,false);else{history.replaceState({kitDirectory:true},'','/ferramentas/');showDirectory(false);}
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initializeToolExperience, { once: true });
else initializeToolExperience();
