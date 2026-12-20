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
  const picker=document.createElement('select');
  picker.setAttribute('aria-label','Adicionar ou remover favorito');
  shortcuts.append(only,picker);
  directory.querySelector('.launcher-controls').after(shortcuts);
  function refresh(){
    only.textContent=only.getAttribute('aria-pressed')==='true'?'Mostrar todas':'Favoritos ('+cards.filter(c=>favorites.has(c.dataset.toolId)).length+')';
    picker.replaceChildren(new Option('Editar favoritos',''));
    for(const card of cards) picker.add(new Option((favorites.has(card.dataset.toolId)?'Remover · ':'Adicionar · ')+card.querySelector('.gc-card-title').textContent,card.dataset.toolId));
    filter();
  }
  only.onclick=()=>{only.setAttribute('aria-pressed',String(only.getAttribute('aria-pressed')!=='true'));refresh();};
  picker.onchange=()=>{
    const id=picker.value;
    if(!id)return;
    if(favorites.has(id)) favorites.delete(id); else favorites.add(id);
    try { localStorage.setItem(key,JSON.stringify([...favorites])); } catch {picker.title='Disponível apenas nesta página';}
    refresh();
  };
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
