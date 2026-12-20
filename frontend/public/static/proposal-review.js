(() => {
  const form = document.querySelector('#proposal-form');
  const step = form?.querySelector('[data-proposal-step="3"]');
  if (!step) return;
  const review = document.createElement('section');
  review.className = 'proposal-review';
  review.setAttribute('aria-label', 'Resumo da proposta');
  step.querySelector('.section-title').after(review);
  const value = name => String(form.elements.namedItem(name)?.value || '').trim();
  const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const element = (tag, content) => {
    const node = document.createElement(tag);
    node.textContent = content;
    return node;
  };
  function render() {
    const currency = value('currency') || 'BRL';
    const money = n => new Intl.NumberFormat('pt-BR', {style:'currency', currency}).format(n);
    const values = name => [...form.querySelectorAll(`[name="${name}"]`)].map(input => input.value);
    const descriptions = values('item_description'), quantities = values('item_quantity'), prices = values('item_price');
    const list = document.createElement('dl');
    for (const [label, content] of [
      ['Proponente', value('seller')], ['Cliente', value('client')],
      ['Título', value('title')], ['Validade', value('valid_until').split('-').reverse().join('/')],
    ]) list.append(element('dt', label), element('dd', content));
    const items = document.createElement('ul');
    let subtotal = 0;
    descriptions.forEach((description, i) => {
      const total = round(Number(quantities[i]) * Number(prices[i]));
      subtotal += total;
      items.append(element('li', `${description} · ${quantities[i]} × ${money(Number(prices[i]))} = ${money(total)}`));
    });
    subtotal = round(subtotal);
    const discount = Number(value('discount')), tax = Number(value('tax'));
    const totals = document.createElement('dl');
    for (const [label, content] of [
      ['Subtotal', money(subtotal)], ['Desconto', `${discount}%`], ['Impostos', `${tax}%`],
      ['Total', money(round(subtotal * (1 - discount / 100) * (1 + tax / 100)))],
    ]) totals.append(element('dt', label), element('dd', content));
    review.replaceChildren(list, element('h3', 'Itens'), items, totals);
    for (const [label, name] of [['Resumo', 'summary'], ['Condições comerciais', 'terms']]) {
      if (value(name)) review.append(element('h3', label), element('p', value(name)));
    }
  }
  form.addEventListener('click', event => {
    if (event.target.closest('[data-proposal-step="2"] [data-proposal-next]')) render();
  });
})();
