let sdkPromise;

function loadSdk() {
  if (window.AbacatePay) return Promise.resolve(window.AbacatePay);
  if (!sdkPromise) sdkPromise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://abacatepay.com/abacatepay.js'; script.async=true;
    script.onload=()=>window.AbacatePay?resolve(window.AbacatePay):reject(new Error('SDK indisponível.'));
    script.onerror=()=>reject(new Error('SDK indisponível.'));
    document.head.append(script);
  }).catch(error=>{ sdkPromise=null; throw error; });
  return sdkPromise;
}

// Mount only after the server has authorized the organization and returned its
// price and public key. onSubmit must send the token immediately to that server.
export async function mountTransparentCheckout(root, config, onSubmit) {
  if (!root || typeof onSubmit!=='function' || !/^pk_[A-Za-z0-9]+$/.test(config?.publicKey || '') ||
    !Number.isSafeInteger(config.amount) || config.amount<100 || !['sandbox','production'].includes(config.mode)) throw new Error('Configuração de checkout inválida.');
  const sdk=await loadSdk();
  const form=document.createElement('form'), fields=document.createElement('div'), card=document.createElement('div');
  const status=document.createElement('p'), button=document.createElement('button');
  status.setAttribute('role','status'); button.type='submit'; button.className='tool-button'; button.disabled=true;
  const price=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(config.amount/100);
  button.textContent=config.mode==='sandbox'?'Simular assinatura':`Assinar por ${price}/mês`;
  fields.className='tool-fields';
  const inputs={};
  for(const [key,label,type,max] of [['name','Nome do titular','text',150],['email','E-mail','email',150],['taxId','CPF ou CNPJ','text',18],['cellphone','Celular','tel',20]]) {
    const wrap=document.createElement('label'), input=document.createElement('input');
    wrap.textContent=label; input.type=type; input.required=true; input.maxLength=max; input.name=key;
    wrap.append(input); fields.append(wrap); inputs[key]=input;
  }
  const consentLabel=document.createElement('label'), consent=document.createElement('input');
  consent.type='checkbox'; consent.required=true;
  consentLabel.append(consent,document.createTextNode(` Autorizo a cobrança recorrente de ${price} por mês até o cancelamento.`));
  form.append(fields,card,consentLabel,button,status); root.replaceChildren(form);
  let valid=false, busy=false, uncertain=false, destroyed=false;
  const update=()=>{button.disabled=!valid || !consent.checked || busy || uncertain || destroyed;};
  consent.addEventListener('change',update);
  const checkout=sdk.create({publicKey:config.publicKey,amount:config.amount,locale:'pt',icons:true,
    onCardChange:state=>{valid=state.canTokenize===true;update();}});
  try { await checkout.mount(card); } catch(error) { checkout.destroy(); root.replaceChildren(); throw error; }
  form.addEventListener('submit',async event=>{
    event.preventDefault(); if(!valid || !consent.checked || busy || uncertain || destroyed) return;
    busy=true; update(); status.textContent='Autenticando cartão…';
    let sent=false;
    try {
      const customer=Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value.trim()]));
      const {token}=await checkout.tokenize(customer);
      if(!/^ctok_[A-Za-z0-9_-]+$/.test(token || '')) throw new Error('Token inválido.');
      sent=true;
      const result=await onSubmit({token,customer,acceptRecurring:true});
      if(result.status==='approved') { uncertain=true; status.textContent='Assinatura confirmada.'; }
      else if(result.status==='rejected') status.textContent='Pagamento recusado. Confira os dados e tente novamente.';
      else { uncertain=true; status.textContent='Pagamento em confirmação. Não tente pagar novamente.'; }
    } catch(error) {
      uncertain=sent;
      if(sent) status.textContent='Não foi possível confirmar o pagamento. Consulte o status antes de tentar novamente.';
      else if(['NETWORK','PROVIDER_LOAD'].includes(error?.code)) status.textContent='O serviço de cartão da AbacatePay não respondeu. Verifique sua conexão ou tente mais tarde. Se persistir, o operador deve verificar a habilitação do checkout transparente com a AbacatePay.';
      else if(error?.code==='THREE_DS_FAILED') status.textContent='A autenticação do banco não foi concluída. Tente novamente ou use outro cartão.';
      else status.textContent='Não foi possível autenticar o cartão. Confira os dados e tente novamente.';
    } finally {busy=false;update();}
  });
  return ()=>{destroyed=true; checkout.destroy(); root.replaceChildren();};
}
