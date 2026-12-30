(() => {
  const directory = document.querySelector('.tool-launcher');
  if (!directory) return;
  const area = directory.querySelector('.launcher-filter-select');
  const search = directory.querySelector('input[type=search]');
  const cards = [...directory.querySelectorAll('.gc-card')];
  const empty = directory.querySelector('.launcher-empty');
  const key='kit:favorite-tools';
  let saved=[];
  try { const value=JSON.parse(localStorage.getItem(key)); if(Array.isArray(value)) saved=value; } catch {}
  const favorites=new Set(saved);
  const shortcuts=document.createElement('div');
  shortcuts.className='catalog-shortcuts';
  const only=document.createElement('button');
  only.type='button';
  only.setAttribute('aria-pressed','false');
  const edit=document.createElement('button');
  edit.type='button';
  edit.textContent='Editar favoritos';
  const dialog=document.createElement('dialog');
  dialog.className='favorites-dialog';
  dialog.setAttribute('aria-labelledby','favorites-title');
  const title=document.createElement('h2');
  title.id='favorites-title';title.textContent='Editar favoritos';
  const hint=document.createElement('p');
  hint.textContent='Marque as ferramentas que deseja encontrar rapidamente.';
  const list=document.createElement('div');
  list.className='favorites-list';
  const close=document.createElement('button');
  close.type='button';close.textContent='Concluir';
  dialog.append(title,hint,list,close);
  shortcuts.append(only,edit);
  directory.append(dialog);
  for (const card of cards) {
    const label=document.createElement('label');
    const check=document.createElement('input');
    check.type='checkbox';check.value=card.dataset.toolId;
    check.checked=favorites.has(check.value);
    label.append(check,document.createTextNode(card.querySelector('.gc-card-title').textContent));
    list.append(label);
  }
  edit.onclick=()=>dialog.showModal();
  close.onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{
    favorites.clear();
    for(const check of list.querySelectorAll('input:checked')) favorites.add(check.value);
    try { localStorage.setItem(key,JSON.stringify([...favorites])); } catch {}
    refresh();edit.focus();
  });
  directory.querySelector('.launcher-controls').after(shortcuts);
  function refresh(){
    only.textContent=only.getAttribute('aria-pressed')==='true'?'Mostrar todas':'Favoritos ('+cards.filter(c=>favorites.has(c.dataset.toolId)).length+')';
    filter();
  }
  only.onclick=()=>{only.setAttribute('aria-pressed',String(only.getAttribute('aria-pressed')!=='true'));refresh();};
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
  function filter() {
    const query = normalize(search.value.trim());
    let visible = 0;
    for (const card of cards) {
      const matches = (area.value === 'Todas' || card.dataset.toolGroup === area.value) && (!query || normalize(card.textContent+' '+(card.dataset.search||'')).includes(query));
      card.hidden = !matches || (only.getAttribute('aria-pressed')==='true' && !favorites.has(card.dataset.toolId));
      if (!card.hidden) visible++;
    }
    empty.hidden = visible > 0;
    empty.textContent=only.getAttribute('aria-pressed')==='true'?'Nenhum favorito encontrado. Use Editar favoritos ou ajuste os filtros.':'Nenhuma tarefa encontrada. Tente outro termo.';
  }
  area.addEventListener('change', filter);
  search.addEventListener('input', filter);
  refresh();
})();
