const $=id=>document.getElementById(id);
const money=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n/100);
const date=s=>s?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo'}).format(new Date(s)):'';
const labels={earn:'Comissão registrada',reverse:'Comissão estornada',reserved:'Aguardando aprovação',submitted:'Em processamento',unknown:'Em conciliação',complete:'Concluído',failed:'Não concluído'};
let data=null;
function stat(label,value){const el=document.createElement('div');el.className='partner-stat';const a=document.createElement('span'),b=document.createElement('strong');a.textContent=label;b.textContent=value;el.append(a,b);return el;}
function row(label,detail,value){const el=document.createElement('div'),left=document.createElement('span'),small=document.createElement('small'),right=document.createElement('strong');left.textContent=label;small.textContent=detail;left.append(document.createElement('br'),small);right.textContent=value;el.append(left,right);return el;}
function show(id,on){$(id).hidden=!on;}
function notice(t){$('partner-status').textContent=t;}
async function load(){
 const r=await fetch('/api/partners',{cache:'no-store'});
 for(const id of ['partner-login','partner-existing','partner-application','partner-review','partner-dashboard'])show(id,false);
 if(r.status===401){notice('Entre para acessar sua área de parceiro.');show('partner-login',true);return;}
 if(!r.ok)throw Error('Não foi possível carregar sua área. Tente novamente.');
 data=await r.json();
 if(!data.partner){
  if(data.existing){notice('Seu cadastro pode ser vinculado a esta conta.');show('partner-existing',true);return;}
  if(data.application){notice('Acompanhe o estado da candidatura.');show('partner-review',true);
   $('application-state').textContent=data.application.status==='pending'?'Em análise pela equipe. Você receberá uma atualização por e-mail.':data.application.status==='rejected'?'Recusada. '+(data.application.review_reason||''):'Cadastro aprovado. Entre em contato com o suporte se o painel não aparecer.';
   show('reapply',data.application.status==='rejected');return;}
  notice('Preencha a candidatura para análise.');show('partner-application',true);return;
 }
 const p=data.partner;show('partner-dashboard',true);
 show('partner-terms',p.verified&&!p.termsAccepted);
 $('terms-rate').textContent='Taxa de comissão proposta · '+(p.rateBps/100).toLocaleString('pt-BR')+'%';
 notice(p.verified?'Cadastro verificado. Seus resultados estão disponíveis abaixo.':'Cadastro aprovado. A titularidade Pix ainda está em verificação.');
 $('partner-name').textContent=p.name;
 $('partner-verification').textContent=p.verified?'Verificado':'Verificação pendente';
 $('balance-cards').replaceChildren(stat('Disponível',money(data.balance.available)),stat('Em retenção',money(data.balance.pending)),stat('Comissão acumulada',money(data.balance.total)),stat('Taxa de comissão',(p.rateBps/100).toLocaleString('pt-BR')+'%'));
 const link=location.origin+'/parceiros/indicar/'+p.code;
 $('referral-link').value=p.verified&&p.termsAccepted?link:'Disponível após verificação e aceite';
 $('copy-link').disabled=!p.verified||!p.termsAccepted;
 $('referral-metrics').replaceChildren(stat('Visitas',String(data.visits)),stat('Organizações vinculadas',String(data.referrals)),stat('Organizações convertidas',String(data.converted)));
 const enabled=p.verified&&p.termsAccepted&&(data.payoutEnabled||p.automatic)&&(!p.automaticBlocked||p.automatic);
 $('payout-form').querySelector('button').disabled=!enabled;
 $('payout-form').querySelector('button').textContent=p.automatic?'Desativar repasses automáticos':'Ativar repasses automáticos';
 $('payout-confirm').textContent=p.automatic?'Confirmo a desativação de futuros repasses automáticos.':'Autorizo repasses automáticos para a chave Pix cadastrada.';
 $('payout-help').textContent='Mínimo de R$ 100, após cinco dias de retenção. Limite global de um repasse por dia e até '+money(data.automaticCap)+' por repasse. '+(p.automaticBlocked?'Repasse em revisão. Entre em contato com o suporte.':p.automatic?'Automação ativa.':enabled?'Ative para receber automaticamente.':'Disponível após verificação, aceite e habilitação operacional.');
 $('entry-list').replaceChildren(...(data.entries.length?data.entries.map(e=>row(labels[e.kind]||e.kind,'Registro '+date(e.created_at)+(e.kind==='earn'?' · liberação prevista '+date(e.available_at):''),money(e.cents))):[row('Nenhum lançamento','','')]));
 $('payout-list').replaceChildren(...(data.payouts.length?data.payouts.map(e=>row(labels[e.status]||e.status,e.day+' · '+e.id,money(e.cents))):[row('Nenhum repasse','','')]));
}
async function post(body){
 notice('Processando…');
 const r=await fetch('/api/partners',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const result=await r.json();if(!r.ok)throw Error(result.error||'Não foi possível concluir. Confira os dados ou contate o suporte.');
 await load();return result;
}
function bindForm(id,fn){$(id).addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget,b=f.querySelector('button');b.disabled=true;try{await fn(Object.fromEntries(new FormData(f)));f.reset();}catch(err){notice(err.message);}finally{if(id!=='payout-form')b.disabled=false;}});}
bindForm('apply-form',v=>post({...v,action:'apply',consent:v.consent==='on'}));
bindForm('terms-form',v=>post({action:'accept_terms',version:'partners-v1',consent:v.consent==='on'}));
bindForm('payout-form',v=>post({action:'automatic_payout',enabled:!data.partner.automatic,confirmation:v.confirm==='on'?'CONFIRMAR':''}));
$('claim-existing').onclick=async()=>{try{await post({action:'claim_existing'});}catch(e){notice(e.message);}};
$('reapply').onclick=()=>{show('partner-review',false);show('partner-application',true);notice('Revise os dados e envie uma nova candidatura.');};
$('copy-link').onclick=async()=>{try{await navigator.clipboard.writeText($('referral-link').value);notice('Link copiado.');}catch{ $('referral-link').select();notice('Selecione e copie o link.');}};
$('export-statement').onclick=()=>{
 if(!data?.entries?.length){notice('Não há lançamentos para exportar.');return;}
 const rows=['tipo;centavos;registro;liberacao',...data.entries.map(e=>[e.kind,e.cents,e.created_at,e.available_at].join(';'))];
 const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.join('\n')],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='extrato-parceiro.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
load().catch(e=>notice(e.message));
