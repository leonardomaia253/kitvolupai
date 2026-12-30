const $=id=>document.getElementById(id),status=$('finance-role');
async function load(){
 const r=await fetch('/api/admin/partner-finance',{cache:'no-store'});
 if(!r.ok){status.textContent='Entre com a conta financeira autorizada.';return;}
 const d=await r.json(),approver=d.financeRole==='approver'||d.financeRole==='admin';
 status.textContent='Administrador financeiro. Repasses elegíveis são automáticos.';
 $('verify-beneficiary').hidden=!approver;$('approve-payout').hidden=!approver;
 $('beneficiary-inspect').hidden=!approver;
 $('beneficiary-list').replaceChildren(...(d.beneficiaries?.length?d.beneficiaries.map(p=>{
  const li=document.createElement('li');li.textContent=p.name+' · '+p.id;return li;
 }):[Object.assign(document.createElement('li'),{textContent:'Nenhum beneficiário pendente.'})]));
 $('blocked-list').replaceChildren(...(d.blocked?.length?d.blocked.map(p=>Object.assign(document.createElement('li'),{textContent:p.name+' · '+p.id})):[Object.assign(document.createElement('li'),{textContent:'Nenhuma automação bloqueada.'})]));
 $('resume-automatic').hidden=d.financeRole!=='admin';
 $('fee-list').replaceChildren(...(d.discrepancies?.length?d.discrepancies.map(x=>Object.assign(document.createElement('li'),{textContent:x.payout_id+' · taxa '+x.observed_fee+' centavos · valor '+x.observed_amount+' centavos · '+x.observed_status})):[Object.assign(document.createElement('li'),{textContent:'Nenhuma divergência registrada.'})]));
 $('risk-list').replaceChildren(...(d.riskReviews?.length?d.riskReviews.map(x=>Object.assign(document.createElement('li'),{textContent:x.partner_id+' · '+x.reason})):[Object.assign(document.createElement('li'),{textContent:'Nenhuma revisão pendente.'})]));
 $('email-review').hidden=d.financeRole==='approver';
 $('email-review-list').replaceChildren(...(d.emailReviews?.length?d.emailReviews.map(x=>{
  const li=document.createElement('li');li.textContent=x.event_id+' · '+x.delivery_state;return li;
 }):[Object.assign(document.createElement('li'),{textContent:'Nenhuma entrega em revisão.'})]));
 $('approval-list').replaceChildren(...(d.approvals?.length?d.approvals.map(a=>{
  const li=document.createElement('li');li.textContent=a.id+' · parceiro '+a.partner_id+' · R$ '+(a.cents/100).toFixed(2)+' · '+a.day;return li;
 }):[Object.assign(document.createElement('li'),{textContent:'Nenhum repasse pendente.'})]));
}
for(const [id,action] of [['verify-beneficiary','verify_beneficiary'],['approve-payout','approve_payout'],['reconcile-payout','reconcile'],['resolve-email','resolve_email'],['resume-automatic','resume_automatic'],['resolve-risk','resolve_partner_risk']]){
 $(id).addEventListener('submit',async e=>{
  e.preventDefault();const form=e.currentTarget,button=form.querySelector('button');button.disabled=true;
  try{
   const r=await fetch('/api/admin/partner-finance',{method:'POST',headers:{'Content-Type':'application/json','X-Platform-Admin-Token':$('finance-token').value},body:JSON.stringify({action,...Object.fromEntries(new FormData(form))})});
   const d=await r.json();if(!r.ok)throw Error(d.error);
   form.reset();$('finance-token').value='';await load();status.textContent='Operação registrada. Consulte o estado do repasse.';
  }catch(error){status.textContent=error.message||'Falha na operação.';}finally{button.disabled=false;}
 });
}
$('inspect-form').onsubmit=async e=>{
 e.preventDefault();const f=new FormData(e.currentTarget);
 try{
 const r=await fetch('/api/admin/partner-finance',{method:'POST',headers:{'Content-Type':'application/json','X-Platform-Admin-Token':$('finance-token').value},body:JSON.stringify({action:'inspect_beneficiary',partnerId:f.get('partnerId')})});
 const d=await r.json();if(!r.ok)throw Error(d.error);
 $('beneficiary-detail').textContent=d.name+' · '+d.type+' · '+d.key;
 }catch(error){$('beneficiary-detail').textContent=error.message;}
};
load().catch(()=>{status.textContent='Financeiro indisponível.';});
