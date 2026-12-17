const form = document.querySelector('#duns-form');
if (form) {
  const get = id => document.getElementById(id);
  const value = id => get(id).value.trim();
  form.addEventListener('submit', event => { event.preventDefault(); get('duns-prepare').click(); });
  form.addEventListener('input', () => { get('duns-result').hidden = true; });
  get('duns-prepare').addEventListener('click', () => {
    if (!form.reportValidity()) return;
    const fields = [
      ['Razão social', value('duns-name')], ['País', value('duns-country')],
      ['CNPJ', value('duns-cnpj')], ['Endereço', value('duns-address')],
      ['Telefone', value('duns-phone')], ['E-mail', value('duns-email')]
    ];
    get('duns-summary').textContent = fields.filter(([, v]) => v).map(([k, v]) => k + ': ' + v).join('\n');
    get('duns-status').textContent = 'Dados preparados neste dispositivo.';
    get('duns-result').hidden = false;
  });
  get('duns-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(get('duns-summary').textContent);
      get('duns-status').textContent = 'Dados copiados.';
    } catch {
      get('duns-status').textContent = 'Não foi possível copiar. Selecione o texto acima.';
    }
  });
  get('duns-number').addEventListener('input', () => {
    const number = value('duns-number');
    get('duns-number-status').textContent = !number ? 'O número informado será validado apenas quanto ao formato.'
      : /^\d{9}$/.test(number) ? 'Formato válido. Confirme a titularidade no portal da D&B.'
      : 'Informe exatamente 9 dígitos.';
  });
}
