const $=id=>document.getElementById(id);
let apps=[];
async function load(){
 const r=await fetch('/api/admin/partner-applications',{cache:'no-store'});
 if(!r.ok)return;
 apps=(await r.json()).applications;
 $('application-select').replaceChildren(Object.assign(document.createElement('option'),{value:'',textContent:'Selecione'}),...apps.map(a=>Object.assign(document.createElement('option'),{value:a.id,textContent:a.name})));
 $('application-admin-status').textContent=apps.length?'Candidaturas aguardando análise.':'Nenhuma candidatura pendente.';
 $('application-detail').textContent='';
}
$('application-select').onchange=()=>{
 const a=apps.find(x=>x.id===$('application-select').value);
 $('application-detail').textContent=a?a.email+' · '+a.channel+' · '+a.consent_at:'';
};
$('application-review').onsubmit=async e=>{
 e.preventDefault();const form=e.currentTarget,f=new FormData(form),id=$('application-select').value,action=e.submitter?.value;
 if(!id||!action){$('application-admin-status').textContent='Selecione uma candidatura.';return;}
 const body={id,action,confirmation:f.get('confirmation'),reason:f.get('reason'),rateBps:f.get('rate')===''?null:Math.round(Number(f.get('rate'))*100)};
 try{
  const r=await fetch('/api/admin/partner-applications',{method:'POST',headers:{'Content-Type':'application/json','X-Platform-Admin-Token':$('admin-token').value},body:JSON.stringify(body)});
  const d=await r.json();if(!r.ok)throw Error(d.error||'Falha na revisão.');
  form.reset();await load();$('application-admin-status').textContent='Candidatura atualizada.';
 }catch(err){$('application-admin-status').textContent=err.message;}
};
load().catch(()=>{});
