const $=id=>document.getElementById(id);
async function load(){
 const r=await fetch('/api/partner-referral',{cache:'no-store'});
 if(r.status===401){$('ref-login').hidden=false;$('ref-status').textContent='Entre para confirmar a indicação.';return;}
 if(!r.ok){$('ref-status').textContent='Nenhuma indicação válida foi encontrada neste navegador.';return;}
 const d=await r.json(),select=$('ref-form').elements.organizationId;
 select.replaceChildren(...d.organizations.map(o=>{const option=document.createElement('option');option.value=o.id;option.textContent=o.name;return option;}));
 $('ref-status').textContent=d.organizations.length?'Escolha uma organização criada após acessar o link.':'Crie um novo espaço de trabalho na sua conta e volte a esta página para confirmar.';
 $('ref-form').hidden=!d.organizations.length;
 if(!d.organizations.length){$('ref-login').hidden=false;$('ref-login').textContent='Abrir minha conta para criar espaço';}
}
$('ref-form').onsubmit=async e=>{
 e.preventDefault();const f=new FormData(e.currentTarget),button=e.currentTarget.querySelector('button');button.disabled=true;
 try{const r=await fetch('/api/partner-referral',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({organizationId:f.get('organizationId'),consent:f.get('consent')==='on'})});
 const d=await r.json();if(!r.ok)throw Error(d.error);$('ref-form').hidden=true;$('ref-status').textContent='Indicação confirmada. Você pode continuar para as ferramentas.';}
 catch(error){$('ref-status').textContent=error.message||'Falha ao confirmar.';button.disabled=false;}
};
load().catch(()=>{$('ref-status').textContent='Não foi possível consultar a indicação.';});
