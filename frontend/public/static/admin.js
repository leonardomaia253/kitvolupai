const status = document.getElementById("admin-status");
    const controls = document.getElementById("admin-controls");
    const login = document.getElementById("admin-login");
    const token = document.getElementById("admin-token");
    const buttons = { sandbox: document.getElementById("mode-sandbox"), production: document.getElementById("mode-production") };
    const configured = { sandbox: false, production: false };
    let currentMode = "sandbox", productionAuthorized = false;
    function setMode(mode) {
      currentMode = mode;
      for (const [name, button] of Object.entries(buttons)) button.setAttribute("aria-pressed", String(name === mode));
    }
    async function load() {
      try {
        const response = await fetch("/api/admin/billing-mode", { credentials: "same-origin", cache: "no-store" });
        if (response.status === 401) { status.textContent = "Entre na conta Volup autorizada para abrir o painel."; login.hidden = false; return; }
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Não foi possível carregar o painel.");
        setMode(data.mode);
        controls.hidden = false;
        configured.sandbox = Boolean(data.sandboxConfigured);
        configured.production = Boolean(data.productionConfigured);
        productionAuthorized = Boolean(data.productionCheckoutEnabled);
        const readiness = document.getElementById("readiness-list");
        const funnel=document.getElementById('funnel-list');
        const labels={tool_open:'Ferramenta aberta',tool_action:'Ação iniciada',tool_saved:'Resultado salvo',next_step:'Próximo passo selecionado',plans_view:'Planos visitados',proposal_start:'Proposta iniciada',account_start:'Cadastro iniciado',signup_complete:'Cadastro enviado',pro_view:'IA Pro selecionada',checkout_start:'Checkout iniciado',subscription_confirmed:'Assinatura confirmada na interface'};
        funnel.replaceChildren(...(data.funnel?.length ? data.funnel.map(row=>{
          const item=document.createElement('li'),label=document.createElement('span'),value=document.createElement('span');
          label.textContent=(labels[row.event]||row.event)+(row.tool?' · '+row.tool:'');value.textContent=String(row.total);
          item.append(label,value);return item;
        }) : [Object.assign(document.createElement('li'),{textContent:'Ainda não há eventos registrados.'})]));
        const retention=document.getElementById('retention-list');
        if (retention) retention.replaceChildren(...(data.retention?.length ? data.retention.map(row=>{
          const item=document.createElement('li'),label=document.createElement('span'),value=document.createElement('span');
          label.textContent=row.month+' · '+row.organizations+' organizações';
          value.textContent=row.retained===null?'Mês seguinte em aberto':
            row.retained+' retornaram · '+(row.organizations?Math.round(100*row.retained/row.organizations):0)+'%';
          item.append(label,value);return item;
        }) : [Object.assign(document.createElement('li'),{textContent:'Ainda não há atividade de organizações.'})]));
        const ledger=document.getElementById('ledger-list');
        const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
        const observation=data.observability;
        const budgetList=document.getElementById('budget-list'),vitalsList=document.getElementById('vitals-list');
        const listRow=(name,detail)=>{
          const item=document.createElement('li'),label=document.createElement('span'),value=document.createElement('span');
          label.textContent=name; value.textContent=detail; item.append(label,value); return item;
        };
        const metrics=data.latency||[];
        document.getElementById('latency-list')?.replaceChildren(...(metrics.length?metrics.map(r=>listRow(r.route,
          r.n+' amostras · '+[r.p50,r.p95,r.p99].map(v=>v===-1?'>30000':v).join(' / ')+' · '+r.errors+' erros 5xx')):[listRow('Ainda sem amostras','')]));
        const support=data.support;
        if (support) document.getElementById('support-metrics')?.replaceChildren(
          listRow('Chamados em aberto ou em atendimento',String(support.pending)),
          listRow('Respondidos no sistema · chamados dos últimos 30 dias',support.answered+' de '+support.received),
          listRow('Primeira resposta média · últimos 30 dias',support.minutes===null?'Sem respostas':support.minutes+' min'),
          listRow('Notificações aguardando envio',String(support.notifications))
        );
        if (budgetList && observation) {
          const rows=observation.budget.services.map(row=>listRow(row.service==='ai'?'IA':'SEO',
            (row.service==='ai'?money.format(row.used/1000000)+' / '+money.format(row.budget/1000000):row.used+' / '+row.budget+' chamadas')+
            ' · '+Math.round(row.used/row.budget*100)+'%'));
          for (const alert of observation.alerts) rows.push(listRow('Alerta '+(alert.service==='ai'?'IA':'SEO')+' · '+alert.month_utc,
            alert.threshold+'%'+(alert.notified_at?' · e-mail enviado':'')));
          budgetList.replaceChildren(...rows);
        }
        if (vitalsList && observation) {
          const rows=observation.vitals.map(row=>listRow(row.route+' · '+row.metric,
            'p75 ≈ '+row.p75+(row.metric==='CLS'?'':' ms')+' · '+row.count+' amostras'));
          vitalsList.replaceChildren(...(rows.length?rows:[listRow('Aguardando amostras','')]));
        }
        ledger.replaceChildren(...(data.billingTransitions?.length ? data.billingTransitions.map(row=>{
          const item=document.createElement('li'),label=document.createElement('span'),value=document.createElement('span');
          const date=Number.isFinite(Date.parse(row.recorded_at))?new Date(row.recorded_at).toLocaleString('pt-BR'):'Data indisponível';
          const kinds={charge:'Cobrança',incident:'Ocorrência',refund_request:'Pedido de estorno'};
          const states={reserved:'Reservada',submitted:'Enviada',unknown:'A conciliar',approved:'Aprovada',rejected:'Recusada',disputed:'Em disputa',resolved:'Disputa resolvida',refunded:'Estornada',requested:'Solicitado',pending:'Pendente',succeeded:'Confirmado',failed:'Falhou'};
          label.textContent=[row.dev_mode?'Sandbox':'Produção',kinds[row.kind]||row.kind,states[row.status]||row.status,date,'Equipe '+row.organization_id,row.charge_id||row.operation_id].join(' · ');
          label.style.overflowWrap='anywhere';
          value.textContent=row.amount_delta_brl_cents===0?'Sem movimento':money.format(row.amount_delta_brl_cents/100);
          item.append(label,value);return item;
        }) : [Object.assign(document.createElement('li'),{textContent:'Ainda não há transições financeiras registradas.'})]));
        const rows = [
          ["AbacatePay sandbox", configured.sandbox ? "Configurado" : "Pendente"],
          ["AbacatePay produção", configured.production ? "Configurado" : "Pendente"],
          ["Novos pagamentos reais", data.productionCheckoutEnabled ? "Habilitados" : "Desabilitados"],
          ...(data.integrations || []).map(item => [item.name, item.configured ? "Configurado" : "Pendente"]),
        ];
        const scheduler = data.schedulerHealth;
        if (!scheduler?.completed_at) rows.push(['Reconciliação agendada', 'Aguardando execução']);
        else {
          const completed = Date.parse(scheduler.completed_at);
          const stale = !Number.isFinite(completed) || Date.now() - completed > 15 * 60000;
          const date = new Date(scheduler.completed_at).toLocaleString('pt-BR');
          rows.push(['Reconciliação agendada', `${stale ? 'Atrasada' : 'Executada'} · ${date}`]);
          rows.push(['Último lote', `${scheduler.processed} processados · ${scheduler.review_required} para revisão`]);
        }
        for (const mode of ['sandbox', 'production']) {
          const health = data.providerHealth?.[mode], label = mode === 'sandbox' ? 'sandbox' : 'produção';
          if (!health?.checkedAt) { rows.push([`Verificação ${label}`, 'Aguardando verificação']); continue; }
          const date = new Date(health.checkedAt).toLocaleString('pt-BR');
          const reasons = { ok: 'Validado', mismatch: 'Configuração divergente', missing: 'Não encontrado', duplicate: 'Duplicado', wrong_version: 'Versão incompatível', missing_events: 'Eventos ausentes', incomplete_list: 'Lista incompleta', not_configured: 'Não configurado', unavailable: 'Serviço indisponível', invalid_response: 'Resposta inválida' };
          const describe = value => reasons[value] || value || 'Indisponível';
          rows.push([`Produto ${label}`, `${describe(health.product)} · ${date}`]);
          rows.push([`Webhook ${label}`, `${describe(health.webhook)} · ${date}`]);
          if (health.missingEvents?.length) rows.push([`Eventos pendentes · ${label}`, health.missingEvents.join(', ')]);
        }
        readiness.replaceChildren(...rows.map(([name, state]) => {
          const item = document.createElement("li");
          const label = document.createElement("span"), value = document.createElement("span");
          label.textContent = name; value.textContent = state;
          item.append(label, value); return item;
        }));
        buttons.sandbox.disabled = !configured.sandbox;
        buttons.production.disabled = !configured.production;
        status.textContent = `Modo atual: ${data.mode === "sandbox" ? "sandbox" : "produção"}.`;
      } catch (error) { status.textContent = error.message; status.dataset.error = "true"; }
    }
    async function change(mode) {
      status.dataset.error = "false";
      if (mode === currentMode && (mode !== 'production' || productionAuthorized)) return;
      const expected = mode === "production" ? "production" : "sandbox";
      if (!confirm(`Alterar o modo global de cobrança para ${expected}?`)) return;
      status.textContent = "Salvando…";
      buttons.sandbox.disabled = true;
      buttons.production.disabled = true;
      try {
        const response = await fetch("/api/admin/billing-mode", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Platform-Admin-Token": token.value }, body: JSON.stringify({ mode }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Não foi possível alterar o modo.");
        setMode(data.mode);
        productionAuthorized = data.mode === 'production';
        token.value = "";
        status.textContent = `Modo global alterado para ${data.mode === "sandbox" ? "sandbox" : "produção"}.`;
      } catch (error) {
        status.textContent = error.message || "Não foi possível salvar a alteração. Verifique a conexão e tente novamente.";
        status.dataset.error = "true";
      } finally {
        buttons.sandbox.disabled = !configured.sandbox;
        buttons.production.disabled = !configured.production;
      }
    }
    buttons.sandbox.addEventListener("click", () => change("sandbox"));
    buttons.production.addEventListener("click", () => change("production"));
    document.getElementById("refund-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget, data = Object.fromEntries(new FormData(form));
      const output = document.getElementById("refund-status");
      if (!token.value) { output.textContent = "Informe a chave operacional."; return; }
      if (!confirm("Confirmar solicitação de estorno integral neste ambiente?")) return;
      output.textContent = "Consultando o provedor…";
      try {
        const response = await fetch("/api/admin/refunds", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Platform-Admin-Token": token.value }, body: JSON.stringify(data) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Falha na operação.");
        output.textContent = result.message || `Estado do estorno: ${result.status}.`;
      } catch (error) { output.textContent = error.message; }
      finally { token.value = ""; }
    });
    load();
