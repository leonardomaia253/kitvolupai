import { validatePlayTemplate, fillPlayCsv } from './play-csv.js?v=2';

const el = id => document.getElementById('play-' + id);
if (el('scan-form') && location.pathname.replace(/\/$/,'').endsWith('/google-play')) initialize();

function initialize() {
  const names = {
    NAME:'Nome', EMAIL:'Endereço de e-mail', USER_ACCOUNT:'Identificadores pessoais', ADDRESS:'Endereço', PHONE:'Telefone',
    RACE_ETHNICITY:'Raça e etnia', POLITICAL_RELIGIOUS:'Crenças políticas ou religiosas', SEXUAL_ORIENTATION_GENDER_IDENTITY:'Orientação sexual ou identidade de gênero',
    OTHER_PERSONAL:'Outras informações pessoais', PURCHASE_HISTORY:'Histórico de compras', CREDIT_SCORE:'Informações de crédito',
    CREDIT_DEBIT_BANK_ACCOUNT_NUMBER:'Dados de cartão ou conta bancária', OTHER:'Outras informações financeiras',
    APPROX_LOCATION:'Localização aproximada', PRECISE_LOCATION:'Localização precisa', WEB_BROWSING_HISTORY:'Histórico de navegação',
    EMAILS:'E-mails e mensagens', SMS_CALL_LOG:'SMS e registros de chamadas', OTHER_MESSAGES:'Outras mensagens',
    PHOTOS:'Fotos', VIDEOS:'Vídeos', AUDIO:'Gravações de voz', MUSIC:'Arquivos de música', OTHER_AUDIO:'Outros áudios',
    HEALTH:'Saúde', FITNESS:'Fitness', CONTACTS:'Contatos', CALENDAR:'Calendário', CRASH_LOGS:'Registros de falhas',
    PERFORMANCE_DIAGNOSTICS:'Diagnóstico de desempenho', OTHER_PERFORMANCE:'Outros dados de desempenho',
    FILES_AND_DOCS:'Arquivos e documentos', USER_INTERACTION:'Interações no app', IN_APP_SEARCH_HISTORY:'Pesquisas no app',
    APPS_ON_DEVICE:'Apps instalados', USER_GENERATED_CONTENT:'Conteúdo criado pelo usuário',
    OTHER_APP_ACTIVITY:'Outras atividades no app', DEVICE_ID:'Identificadores de dispositivo'
  };
  const purposes = { PSL_APP_FUNCTIONALITY:'Funcionalidade do app', PSL_ANALYTICS:'Análise', PSL_DEVELOPER_COMMUNICATIONS:'Comunicação do desenvolvedor',
    PSL_FRAUD_PREVENTION_SECURITY:'Segurança e prevenção de fraude', PSL_ADVERTISING:'Publicidade', PSL_PERSONALIZATION:'Personalização', PSL_ACCOUNT_MANAGEMENT:'Gerenciamento de conta' };
  const node = (tag, text) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; return n; };
  const select = (label, options) => {
    const wrap = node('label', label), input = node('select'); input.required = true;
    for (const [value, name] of [['','Selecione'], ...options]) { const o=node('option',name); o.value=value; input.append(o); }
    wrap.append(input); return [wrap,input];
  };
  let template = '', types = [], report = null, generated = null;
  const actions = {
    location:'Verificar se a localização é necessária, se é precisa ou aproximada e se ocorre em segundo plano. Conferir consentimento e declaração.',
    camera:'Verificar a finalidade da câmera e se fotos ou vídeos saem do dispositivo. Preferir o seletor de fotos quando aplicável.',
    microphone:'Confirmar quando o microfone é ativado, a finalidade e o destino das gravações.',
    contacts:'Justificar acesso a contatos e verificar se a agenda é enviada ao servidor ou a terceiros.',
    identifiers:'Identificar quais identificadores são transmitidos e se são usados para publicidade.',
    analytics:'Revisar a documentação de segurança do SDK de análise e declarar eventos e identificadores enviados.',
    crash:'Revisar os relatórios de falha, dados anexados e retenção no provedor.',
    ads:'Revisar SDK de anúncios, identificadores e declarações de publicidade no Play Console.',
    account:'Confirmar quais dados são usados na autenticação e testar a exclusão da conta.',
    network:'Inventariar endpoints, dados enviados, criptografia e terceiros.',
    payments:'Verificar o fluxo de compras e se o app recebe ou armazena histórico de transações.'
  };
  const status = (id, msg) => { const target = el(id); target.textContent = msg; target.hidden = !msg; };
  const quotaText = quota => {
    if (!quota) return;
    const mode = quota.tier === 'pro' ? 'Plano Pro' : 'Plano gratuito';
    const period = quota.tier === 'pro' ? 'neste ciclo' : 'neste mês';
    const scope = quota.tier === 'pro' || sessionStorage.getItem('kit:active-organization') ? 'para a organização' : 'por endereço IP';
    document.getElementById('play-quota-status').textContent = `${mode}: ${quota.remaining} de ${quota.limit} análises restantes ${period}, ${scope}.`;
  };
  const upgradeLink = () => {
    const link = node('a', 'Ver plano Pro, R$ 99,90 por mês.'); link.href = '/conta/';
    el('status').hidden = false;
    el('status').append(document.createTextNode(' '), link);
  };
  const invalidate = () => { generated=null; el('output').hidden=true; };
  el('review').addEventListener('input', invalidate);
  el('collect').addEventListener('change', () => {
    const yes=el('collect').value==='yes'; el('data-review').hidden=!yes;
    el('types').querySelectorAll('input,select').forEach(n => { n.disabled=!yes; });
    if (yes) refreshTypes();
  });
  function refreshTypes() {
    el('types').querySelectorAll('.play-type').forEach(box => {
      const enabled=el('collect').value==='yes';
      const checked=box.querySelector('input[type=checkbox]').checked;
      box.querySelectorAll('select,fieldset,input:not([type=checkbox])').forEach(n => { n.disabled=!enabled || !checked; });
      box.querySelectorAll('fieldset input').forEach(n => { n.disabled=!enabled || !checked || n.closest('fieldset').disabled; });
    });
  }
  function purposeGroup(title) {
    const field=node('fieldset'); field.append(node('legend',title));
    for (const [id,label] of Object.entries(purposes)) {
      const l=node('label'), c=node('input'); c.type='checkbox'; c.value=id; l.append(c,document.createTextNode(' '+label)); field.append(l);
    }
    return field;
  }
  function renderTypes() {
    const root=el('types'); root.replaceChildren();
    const signals=new Set((report?.findings || []).map(f=>f.dataType).filter(Boolean));
    for (const [question,id,label] of types) {
      const box=node('section'); box.className='play-type'; box.dataset.type=id; box.dataset.question=question;
      const l=node('label'), check=node('input'); check.type='checkbox';
      l.append(check,document.createTextNode(' '+label+(signals.has(id)?' · sinal no código':''))); box.append(l);
      const details=node('div'); details.hidden=true;
      const [modeLabel,mode]=select('Uso dos dados',[['collected','Coletados'],['shared','Compartilhados'],['both','Coletados e compartilhados']]);
      mode.dataset.field='mode';
      const [epLabel,ep]=select('Processados de forma temporária, sem retenção?',[['yes','Sim'],['no','Não']]); ep.dataset.field='ephemeral';
      const [controlLabel,control]=select('Coleta opcional para o usuário?',[['optional','Opcional'],['required','Obrigatória']]); control.dataset.field='control';
      const collection=purposeGroup('Finalidades da coleta'); collection.dataset.field='collection';
      const sharing=purposeGroup('Finalidades do compartilhamento'); sharing.dataset.field='sharing';
      const recipientLabel=node('label','Destinatários ou categorias de terceiros'); const recipient=node('input'); recipient.maxLength=300; recipient.dataset.field='recipient'; recipientLabel.append(recipient);
      details.append(modeLabel,epLabel,controlLabel,collection,sharing,recipientLabel); box.append(details); root.append(box);
      function update() {
        details.hidden=!check.checked;
        collection.hidden=mode.value==='shared'; sharing.hidden=mode.value==='collected'; recipientLabel.hidden=mode.value==='collected';
        collection.disabled=collection.hidden || !check.checked || el('collect').value!=='yes';
        sharing.disabled=sharing.hidden || !check.checked || el('collect').value!=='yes';
        recipient.required=check.checked && !recipientLabel.hidden && Boolean(mode.value);
        refreshTypes();
        collection.disabled=collection.hidden || !check.checked || el('collect').value!=='yes';
        sharing.disabled=sharing.hidden || !check.checked || el('collect').value!=='yes';
        for (const group of [collection,sharing]) group.querySelectorAll('input').forEach(n=>{ n.disabled=group.disabled; });
        recipient.disabled=recipientLabel.hidden || !check.checked || el('collect').value!=='yes';
      }
      check.addEventListener('change',update); mode.addEventListener('change',update);
      box.updatePlay=update; update();
    }
    refreshTypes();
  }
  el('collect').addEventListener('change',()=>el('types').querySelectorAll('.play-type').forEach(b=>b.updatePlay?.()));
  let bundled='', templateVersion=0;
  function useTemplate(t) {
    const rows=validatePlayTemplate(t);
    template=t; types=rows.filter(r=>r[0].startsWith('PSL_DATA_TYPES_') && r[1]).map(r=>[r[0],r[1],names[r[1].slice(4)] || r[4].split('\n').at(-1)]);
    invalidate(); renderTypes(); el('confirm').checked=false;
  }
  const loaded=fetch('/static/play-data-safety-template.csv').then(r=>{if(!r.ok) throw new Error(); return r.text();}).then(t=>{
    validatePlayTemplate(t); bundled=t; if(!templateVersion) useTemplate(t);
  }).catch(()=>status('template-status','Modelo incluído indisponível. Envie o CSV do Play Console.'));
  el('template-file').addEventListener('change',async()=>{
    const file=el('template-file').files[0]; if(!file) return;
    const version=++templateVersion;
    try {
      if(file.size>2*1024*1024) throw new Error('O CSV deve ter até 2 MB.');
      const t=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      if(version!==templateVersion) return;
      useTemplate(t); status('template-status','Modelo enviado carregado. Respostas anteriores foram descartadas.');
      el('template-reset').hidden=!bundled;
    } catch(error) {
      if(version!==templateVersion) return;
      el('template-file').value=''; status('template-status',error.message || 'CSV inválido.');
    }
  });
  el('template-reset').addEventListener('click',()=>{
    if(!bundled) return;
    ++templateVersion; useTemplate(bundled); el('template-file').value=''; el('template-reset').hidden=true;
    status('template-status','Modelo incluído. Respostas anteriores foram descartadas.');
  });
  el('scan-form').addEventListener('submit',async event=>{
    event.preventDefault(); const button=el('scan'); button.disabled=true; invalidate(); el('review').hidden=true; el('findings').hidden=true;
    status('status','Lendo arquivos do repositório…');
    try {
      const repository=el('repo').value.trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/,'');
      const response=await fetch('/api/play/audit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({repository,token:(el('token').closest('details').open ? el('token').value.trim() : ''),organizationId:sessionStorage.getItem('kit:active-organization') || undefined})});
      const data=await response.json(); if(!response.ok) { status('status',data.error || 'Falha na análise.'); if(data.upgradeRequired) upgradeLink(); throw new Error('__status_already_shown__'); }
      report=data; quotaText(data.quota); await loaded; renderTypes(); renderReport(); el('review').hidden=!template || Boolean(report.nextCursor);
      status('status',report.nextCursor?'Primeiro lote concluído. Continue para analisar os demais arquivos.':'Análise concluída. Revise os indícios e confirme as práticas reais.'); quotaText(report.quota);
    } catch(error) { if(error.message !== '__status_already_shown__') status('status',error.message || 'Falha na análise.'); }
    finally { el('token').value=''; button.disabled=false; }
  });
  function renderReport() {
    const root=el('findings'); root.replaceChildren(node('h2','Resultado da varredura'));
    root.append(node('p',report.repository+' · commit '+report.commit.slice(0,12)+' · '+report.scanned+' de '+(report.total ?? report.selected ?? report.scanned)+' arquivos lidos; '+report.failed+' falhas.'));
    if(report.coverageLimited || report.failed) root.append(node('p','Cobertura parcial: '+(report.skippedLarge?report.skippedLarge+' arquivos excedem 64 KB. ':'')+'A árvore pode estar truncada, há arquivos fora do limite de 2.000 ou houve falhas. Revise os demais arquivos e serviços externos.'));
    const list=node('ul');
    for(const f of report.findings.slice(0,300)) list.append(node('li',f.label+(f.value?' '+f.value:'')+' — '+f.path+':'+f.line+(actions[f.id]?'. '+actions[f.id]:'')));
    if(!report.findings.length) root.append(node('p','Nenhum sinal encontrado nos arquivos selecionados. Isso não comprova ausência de coleta.'));
    if(report.findings.length>300) root.append(node('p','Exibindo os primeiros 300 sinais. Baixe o relatório para consultar todos.'));
    root.append(list,node('p','Permissões e SDKs são indícios. Confirme o comportamento real, inclusive no servidor.')); root.hidden=false;
    if(report.nextCursor) {
      const next=node('button','Continuar varredura'); next.type='button'; next.className='tool-button';
      next.addEventListener('click',async()=>{
        next.disabled=true; el('scan').disabled=true; invalidate(); el('review').hidden=true;
        let token=(el('token').closest('details').open ? el('token').value.trim() : ''), stop=false;
        el('token').value='';
        const pause=node('button','Pausar após este lote'); pause.type='button'; pause.className='tool-button secondary';
        pause.addEventListener('click',()=>{stop=true; pause.disabled=true;}); next.after(pause);
        try {
          while(report.nextCursor && !stop) {
            status('status','Analisando arquivos: '+report.scanned+' de '+report.total+'…');
            const response=await fetch('/api/play/audit',{method:'POST',headers:{'Content-Type':'application/json'},
              body:JSON.stringify({repository:report.repository,token,cursor:report.nextCursor})});
            const data=await response.json(); if(!response.ok) throw new Error(data.error || 'Falha na continuação.');
            if(data.commit!==report.commit) throw new Error('O commit da continuação não confere.');
            quotaText(data.quota); report={...report,...data,scanned:report.scanned+data.scanned,failed:report.failed+data.failed,
              manifestsScanned:report.manifestsScanned+data.manifestsScanned,
              coverageLimited:report.coverageLimited||data.coverageLimited,findings:[...report.findings,...data.findings]};
          }
          status('status',report.nextCursor?'Varredura pausada. Continue quando desejar.':'Varredura concluída. Revise os indícios.');
        } catch(error) { status('status',error.message || 'Falha na continuação.'); }
        finally {
          token=''; el('scan').disabled=false; renderTypes(); renderReport(); el('review').hidden=!template || Boolean(report.nextCursor);
        }
      });
      root.append(next,node('p','Para repositórios privados, informe novamente o token de leitura antes de continuar.'));
    } else {
      const exportButton=node('button','Baixar relatório técnico'); exportButton.type='button'; exportButton.className='tool-button secondary';
      exportButton.addEventListener('click',()=>download('auditoria-google-play.json',JSON.stringify(report,null,2),'application/json'));
      root.append(exportButton);
    }
  }
  const download=(name,content,type)=>{
    const url=URL.createObjectURL(new Blob([content],{type})); const a=node('a'); a.href=url; a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  el('review').addEventListener('submit',event=>{
    event.preventDefault(); invalidate();
    const val=id=>el(id).value.trim();
    const yes=val('collect')==='yes', answers={};
    const set=(q,r,v)=>{ answers[q+'|'+(r||'')]=v; };
    set('PSL_DATA_COLLECTION_COLLECTS_PERSONAL_DATA','',yes);
    if(yes && (!val('encryption') || !val('delete'))) { status('review-status','Informe criptografia e exclusão.'); return; }
    if(yes) {
      set('PSL_DATA_COLLECTION_ENCRYPTED_IN_TRANSIT','',val('encryption')==='yes');
      set('PSL_DATA_COLLECTION_USER_REQUEST_DELETE','',val('delete')==='yes');
    }
    const selected=[...el('types').querySelectorAll('.play-type')].filter(b=>b.querySelector('input').checked);
    if(yes && !selected.length) { status('review-status','Selecione ao menos um tipo de dado.'); return; }
    const descriptions=[];
    if(yes) for(const box of selected) {
      const id=box.dataset.type, field=n=>box.querySelector('[data-field="'+n+'"]'), mode=field('mode').value;
      const base='PSL_DATA_USAGE_RESPONSES:'+id+':';
      const checked=n=>[...field(n).querySelectorAll('input:checked')].map(c=>c.value);
      const collection=checked('collection'), sharing=checked('sharing');
      if((mode!=='shared'&&!collection.length)||(mode!=='collected'&&!sharing.length)) { status('review-status','Selecione as finalidades de cada tipo marcado.'); box.scrollIntoView({block:'center'}); return; }
      set(box.dataset.question,id,true);
      set(base+'PSL_DATA_USAGE_COLLECTION_AND_SHARING','PSL_DATA_USAGE_ONLY_COLLECTED',mode!=='shared');
      set(base+'PSL_DATA_USAGE_COLLECTION_AND_SHARING','PSL_DATA_USAGE_ONLY_SHARED',mode!=='collected');
      if(mode!=='shared') set(base+'PSL_DATA_USAGE_EPHEMERAL','',field('ephemeral').value==='yes');
      set(base+'DATA_USAGE_USER_CONTROL','PSL_DATA_USAGE_USER_CONTROL_OPTIONAL',field('control').value==='optional');
      set(base+'DATA_USAGE_USER_CONTROL','PSL_DATA_USAGE_USER_CONTROL_REQUIRED',field('control').value==='required');
      for(const p of collection) if(mode!=='shared') set(base+'DATA_USAGE_COLLECTION_PURPOSE',p,true);
      for(const p of sharing) if(mode!=='collected') set(base+'DATA_USAGE_SHARING_PURPOSE',p,true);
      descriptions.push((names[id.slice(4)]||id)+' — '+(mode==='both'?'coletados e compartilhados':mode==='shared'?'compartilhados':'coletados')+
        '. Finalidades: '+[...new Set([...collection,...sharing])].map(p=>purposes[p]).join(', ')+
        (mode!=='collected'?'. Destinatários: '+field('recipient').value:'')+'.');
    }
    try {
      const policy=['Política de privacidade — '+val('app'),'Rascunho para revisão · '+new Date().toLocaleDateString('pt-BR'),
        'Sobre o aplicativo\n'+val('function'),
        'Responsável: '+val('developer')+'. Contato: '+val('contact')+'.','Dados e finalidades',...(yes?descriptions:['O responsável informou que o aplicativo não coleta nem compartilha dados de usuários.']),
        'Segurança','Criptografia em trânsito para todos os dados: '+(val('encryption')==='yes'?'sim':val('encryption')==='no'?'não':'a confirmar')+'.',
        'Retenção',val('retention'),'Exclusão e solicitações',val('deletion'),'Solicitação de exclusão: '+(val('delete')==='yes'?'disponível':val('delete')==='no'?'indisponível':'a confirmar')+'.',
        'Contato para dúvidas e direitos de privacidade: '+val('contact')+'.', 'URL publicada: '+(val('policy-url')||'pendente')].join('\n\n');
      const gaps=[];
      const existing=val('existing-policy').toLocaleLowerCase('pt-BR');
      if(existing) {
        for(const [label,value] of [['nome do app',val('app')],['responsável',val('developer')],['contato',val('contact')]]) {
          if(!existing.includes(value.toLocaleLowerCase('pt-BR'))) gaps.push('Política fornecida: verificar se identifica '+label+' ('+value+').');
        }
        if(!/reten[çc]|armazen|prazo|retention|retain/i.test(existing)) gaps.push('Política fornecida: revisar retenção e armazenamento.');
        if(!/exclu|apaga|delet|remov/i.test(existing)) gaps.push('Política fornecida: revisar exclusão e solicitações.');
        for(const box of selected) {
          const name=names[box.dataset.type.slice(4)];
          if(name && !existing.includes(name.toLocaleLowerCase('pt-BR'))) gaps.push('Política fornecida: confirmar divulgação de '+name+' e suas finalidades. A busca textual pode não reconhecer sinônimos.');
        }
      }
      const detected=new Set();
      for(const f of report.findings) if(actions[f.id]&&!detected.has(f.id)) {
        detected.add(f.id); gaps.push(f.path+':'+f.line+' — '+actions[f.id]);
      }
      if(!val('policy-url')) gaps.push('Publicar a política em URL pública acessível e informar no Play Console.');
      else if(!/^https:\/\//i.test(val('policy-url'))) gaps.push('Verificar URL HTTPS pública da política.');
      if(!report.manifestsScanned) gaps.push('Manifesto Android não localizado na amostra. Verificar o projeto Android e permissões.');
      const sdk=report.findings.filter(f=>f.id==='target-sdk').map(f=>f.value);
      const minimum=({phone:36,wear:35,auto:35,tv:34,xr:34})[val('platform')];
      if(!sdk.length) gaps.push('Confirmar targetSdk no artefato de release.');
      else if(Math.min(...sdk)<minimum) gaps.push('Target SDK detectado: '+Math.min(...sdk)+'. Para a distribuição selecionada, conferir atualização para API '+minimum+' ou exceção aplicável.');
      if(report.findings.some(f=>f.dataType) && !yes) gaps.push('Há sinais no código apesar da declaração sem coleta. Investigar cada sinal.');
      if(report.coverageLimited||report.failed) gaps.push('Concluir a revisão dos arquivos não analisados.');
      if(val('account')==='yes') gaps.push('Disponibilizar exclusão de conta no app e por URL externa, e informar a URL no Play Console.');
      gaps.push('Validar tráfego real, SDKs e backend contra a declaração e a política.','Revisar permissões sensíveis e declarações específicas no Play Console.','Preencher classificação indicativa, público-alvo, anúncios e acesso de revisão.','Conferir requisitos de testes, identidade, assinatura e formato AAB aplicáveis à conta.');
      const checklist='Checklist de publicação — '+val('app')+'\nRepositório: '+report.repository+'\nCommit: '+report.commit+'\n\n'+gaps.map(g=>'[ ] '+g).join('\n')+
        '\n\nReferências oficiais\nhttps://developer.android.com/google/play/requirements/target-sdk\nhttps://support.google.com/googleplay/android-developer/answer/10787469';
      generated={csv:fillPlayCsv(template,answers),policy,checklist}; el('preview').textContent=policy; el('output').hidden=false;
      status('review-status','Rascunhos gerados. Revise antes de publicar.');
    } catch { status('review-status','Não foi possível gerar o CSV oficial.'); }
  });
  for(const [id,key,filename,mime] of [['download-csv','csv','data-safety.csv','text/csv;charset=utf-8'],['download-policy','policy','politica-privacidade.txt','text/plain;charset=utf-8'],['download-checklist','checklist','checklist-google-play.txt','text/plain;charset=utf-8']]) {
    el(id).addEventListener('click',()=>{if(generated) download(filename,generated[key],mime);});
  }
}

