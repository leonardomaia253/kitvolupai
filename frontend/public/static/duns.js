const form = document.querySelector('#duns-form');
if (form) {
  const get = id => document.getElementById(id);
  const value = id => get(id).value.trim();
  form.addEventListener('submit', event => { event.preventDefault(); get('duns-prepare').click(); });
  form.addEventListener('input', () => { get('duns-result').hidden = true; });
  get('duns-lookup-cnpj').addEventListener('duns-invalid', () => { get('duns-lookup-status').textContent = 'Informe um CNPJ com 14 caracteres.'; });
  get('duns-lookup-cnpj').addEventListener('click', async () => {
    const cnpj = value('duns-cnpj').toUpperCase().replace(/[^0-9A-Z]/g, '');
    const status = get('duns-lookup-status'), button = get('duns-lookup-cnpj');
    if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj)) { status.textContent = 'Informe um CNPJ com 14 caracteres.'; return; }
    button.disabled = true; status.textContent = 'Consultando cadastro…';
    try {
      const response = await fetch('/api/cnpj/' + encodeURIComponent(cnpj) + '?purpose=duns');
      const data = await response.json();
      if (!response.ok || !data.razao_social) throw new Error(data.error || 'Cadastro indisponível. Preencha manualmente.');
      if (value('duns-cnpj').toUpperCase().replace(/[^0-9A-Z]/g, '') !== cnpj) { status.textContent = 'O CNPJ mudou. Consulte novamente.'; return; }
      get('duns-name').value = data.razao_social.slice(0, 160);
      get('duns-country').value = 'Brasil';
      const address = [data.logradouro, data.numero, data.complemento, data.bairro, data.municipio, data.uf, data.cep].filter(Boolean).join(', ');
      get('duns-address').value = address.slice(0, 240);
      get('duns-email').value = String(data.email || '').slice(0, 254);
      get('duns-result').hidden = true;
      status.textContent = 'Cadastro preenchido. Revise os dados e informe o telefone comercial.';
    } catch (error) { status.textContent = error.message || 'Consulta indisponível. Preencha manualmente.'; }
    finally { button.disabled = false; }
  });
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
    window.kitOfferNext?.(get('duns-result'));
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
