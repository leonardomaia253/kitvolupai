const items = document.querySelector('#items');
document.querySelector('#add-item').addEventListener('click', () => {
  if (items.children.length >= 100) return;
  const row = document.createElement('div');
  row.className = 'item-row';
  row.innerHTML = '<label>Descrição<input name="item_description" required maxlength="180" placeholder="Serviço ou produto"></label><label class="quantity">Qtd.<input name="item_quantity" required type="number" min="1" step="1" value="1"></label><label class="price">Preço unitário<input name="item_price" required type="number" min="0" step="0.01" placeholder="0,00"></label><button class="remove-item" type="button" aria-label="Remover item" title="Remover item">×</button>';
  items.append(row);
  row.querySelector('input').focus();
});
items.addEventListener('click', (event) => {
  if (event.target.matches('.remove-item') && items.children.length > 1) event.target.closest('.item-row').remove();
});
const validUntil = document.querySelector('[name="valid_until"]');
const suggestedDate = new Date(); suggestedDate.setDate(suggestedDate.getDate() + 14);
validUntil.value = suggestedDate.toISOString().slice(0, 10);
