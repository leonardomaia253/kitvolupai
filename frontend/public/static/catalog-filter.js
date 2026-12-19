(() => {
  const directory = document.querySelector('.tool-launcher');
  if (!directory) return;
  const area = directory.querySelector('.launcher-filter-select');
  const search = directory.querySelector('input[type=search]');
  const cards = [...directory.querySelectorAll('.gc-card')];
  const empty = directory.querySelector('.launcher-empty');
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
  function filter() {
    const query = normalize(search.value.trim());
    let visible = 0;
    for (const card of cards) {
      const matches = (area.value === 'Todas' || card.dataset.toolGroup === area.value) && (!query || normalize(card.textContent+' '+(card.dataset.search||'')).includes(query));
      card.hidden = !matches;
      if (matches) visible++;
    }
    empty.hidden = visible > 0;
  }
  area.addEventListener('change', filter);
  search.addEventListener('input', filter);
  filter();
})();
