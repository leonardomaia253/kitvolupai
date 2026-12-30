const panel=document.createElement('section');panel.className='admin-card';
const title=document.createElement('h2');title.textContent='Denúncias de links';
const status=document.createElement('p');status.setAttribute('role','status');const list=document.createElement('ul');
panel.append(title,status,list);document.querySelector('main')?.append(panel);
async function load(){
 const r=await fetch('/api/admin/links',{cache:'no-store'});if(!r.ok){panel.hidden=true;return;}
 const d=await r.json();panel.hidden=false;list.replaceChildren();status.textContent=d.reports.length?'Revise os destinos denunciados.':'Nenhuma denúncia pendente.';
 for(const item of d.reports){
  const li=document.createElement('li');li.textContent=item.code+' · '+item.url+' · '+item.reports+' denúncia(s) ';
  for(const [action,label] of [['disable','Desativar'],['dismiss','Arquivar']]){
   const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=async()=>{
    if(!confirm(label+' este link?'))return;
    const response=await fetch('/api/admin/links',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:item.code,action,confirmation:action+' '+item.code})});
    if(!response.ok){status.textContent='Não foi possível concluir.';return;}await load();
   };li.append(b);
  }list.append(li);
 }
}
load().catch(()=>{panel.hidden=true;});
