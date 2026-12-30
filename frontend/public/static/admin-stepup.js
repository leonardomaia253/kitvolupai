if(!location.pathname.startsWith('/suporte')||new URLSearchParams(location.search).get('modo')==='admin'){
const panel=document.createElement('section');panel.className='admin-card';
const title=document.createElement('h2');title.textContent='Verificação administrativa';
const status=document.createElement('p');status.setAttribute('role','status');
const token=document.createElement('input');token.type='password';token.autocomplete='current-password';token.placeholder='Chave operacional';
const code=document.createElement('input');code.inputMode='numeric';code.autocomplete='one-time-code';code.maxLength=6;code.placeholder='Código de 6 dígitos';
const enroll=document.createElement('button'),verify=document.createElement('button'),secret=document.createElement('p');
enroll.type=verify.type='button';enroll.textContent='Cadastrar autenticador';verify.textContent='Validar código';
panel.append(title,status,token,enroll,secret,code,verify);
document.querySelector('main')?.prepend(panel);
async function post(body){const r=await fetch('/api/admin/stepup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(d.error);return d;}
enroll.onclick=async()=>{try{const d=await post({action:'enroll',token:token.value});token.value='';secret.textContent='Adicione esta chave ao seu aplicativo autenticador e guarde-a com segurança: '+d.secret;status.textContent='Depois, informe o código gerado.';}catch(e){status.textContent=e.message;}};
verify.onclick=async()=>{try{await post({action:'verify',code:code.value});secret.textContent='';location.reload();}catch(e){status.textContent=e.message;}};
fetch('/api/admin/stepup',{cache:'no-store'}).then(async r=>{if(!r.ok){panel.hidden=true;return;}const d=await r.json();if(d.verified)panel.hidden=true;else status.textContent='Valide seu autenticador para acessar os controles. No primeiro acesso, cadastre-o com a chave operacional.';}).catch(()=>{status.textContent='Verificação indisponível.';});
}
