const $=id=>document.getElementById(id);
const money=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n/100);
const li=t=>Object.assign(document.createElement('li'),{textContent:t});
const status=$('finance-status'), token=$('admin-token');
async function load(){
 const r=await fetch('/api/admin/partner-finance',{cache:'no-store'});
 if(!r.ok){status.textContent='Financeiro indisponível para esta sessão.';return;}
 const d=await r.json(),c=d.current,last=d.history.at(-1);
 status.textContent=d.payoutEnabled?'Repasses automáticos habilitados para parceiros autorizados.':'Repasses externos desabilitados.';
 const metrics=[['MRR estimado',money(c.mrr)],['ARR estimado',money(c.arr)],['Receita no mês',money(last.revenue)],
 ['Crescimento mensal',last.growth===null?'Sem base anterior':last.growth.toFixed(1)+'%'],
 ['Em atraso',c.past_due+' de '+c.subscribers],['Estornos no mês',money(last.refunds)],
 ['Líquido parcial no mês',money(last.net)],['Projeção mensal sem crescimento',money(c.mrr)]];
 $('finance-metrics').replaceChildren(...metrics.map(([a,b])=>Object.assign(document.createElement('p'),{textContent:a+' · '+b})));
 function chart(){
 const key=$('finance-indicator').value,percent=['growth','churn'].includes(key);
 const max=Math.max(1,...d.history.map(x=>Math.abs(x[key]||0)));
 $('finance-chart').replaceChildren(...d.history.map(x=>{
  const row=document.createElement('div'),label=document.createElement('span'),bar=document.createElement('div');
  label.textContent=x.month+' · '+(x[key]===null?'Sem base conciliada':percent?x[key].toFixed(1)+'%':money(x[key]));
  bar.style.cssText='height:8px;background:'+(x[key]<0?'#ad4938':'#28735d')+';border-radius:4px;margin:4px 0 12px;width:'+Math.abs(100*(x[key]||0)/max)+'%';
  row.append(label,bar);return row;
 }));}
 $('finance-indicator').onchange=chart;chart();
 $('partner-list').replaceChildren(...(d.partners.length?d.partners.map(p=>li(p.name+' · '+p.id+' · '+(p.beneficiary_verified_at?'Titularidade verificada':'Titularidade pendente')+' · '+p.rate_bps/100+'% · comissão '+money(p.commission)+' · disponível '+money(p.available))):[li('Nenhum parceiro cadastrado.')]));
 $('finance-scenario').onsubmit=e=>{
  e.preventDefault();const f=new FormData(e.currentTarget),growth=Number(f.get('growth'))/100,churn=Number(f.get('churn'))/100;
  let mrr=c.mrr,total=0;for(let i=0;i<12;i++){mrr=Math.round(mrr*(1+growth-churn));total+=mrr;}
  $('scenario-result').textContent='Receita recorrente projetada em 12 meses · '+money(total)+' · MRR final '+money(mrr)+'. Cenário baseado nas premissas informadas.';
 };
 $('payout-list').replaceChildren(...(d.payouts.length?d.payouts.map(p=>li(p.id+' · '+p.day+' · '+money(p.cents)+' · '+p.status)): [li('Nenhum repasse registrado.')]));
 $('partner-payout').querySelector('button').disabled=!d.payoutEnabled;
}
async function submit(action,values){
 status.textContent='Processando…';
 try{
 const r=await fetch('/api/admin/partner-finance',{method:'POST',headers:{'Content-Type':'application/json','X-Platform-Admin-Token':token.value},body:JSON.stringify({action,...values})});
 const d=await r.json();if(!r.ok)throw Error(d.error||'Falha na operação.');
 await load();status.textContent=d.id?'Registro criado · '+d.id:'Operação concluída.';
 return true;
 }catch(e){status.textContent=e.message;return false;}
}
for(const [id,action,convert] of [
 ['partner-create','create',v=>({...v,rateBps:Math.round(Number(v.rate)*100)})],
 ['partner-contact','contact',v=>v],
 ['finance-cost','cost',v=>({...v,cents:Math.round(Number(v.amount)*100)})],
 ['partner-attribute','attribute',v=>v],
 ['partner-payout','payout',v=>({...v,cents:Math.round(Number(v.amount)*100)})],
 ['partner-reconcile','reconcile',v=>v]
]){
 $(id).addEventListener('submit',async e=>{
  e.preventDefault();const form=e.currentTarget,button=form.querySelector('button');button.disabled=true;
  const ok=await submit(action,convert(Object.fromEntries(new FormData(form))));
  if(ok)form.reset();button.disabled=false;
 });
}
load().catch(()=>{status.textContent='Não foi possível carregar o financeiro.';});
