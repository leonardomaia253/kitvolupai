# Operação comercial

## Cadastro

O Worker exige Turnstile validado no servidor para cadastrar contas. O Cloudflare Email Service envia confirmação e recuperação por `contato@volupai.com`. Os segredos `TURNSTILE_SITE_KEY` e `TURNSTILE_SECRET_KEY` devem existir no Worker. A variável `ACCOUNT_EMAIL_ENABLED` controla a disponibilidade do cadastro e a exigência de verificação.

O script `node scripts/verify-tenant-isolation.mjs` usa D1 local isolado, sessões reais e uma caixa de saída simulada para verificar confirmação, recuperação, uso único do token e acesso cruzado entre organizações. A entrega ao destinatário deve ser verificada separadamente no Cloudflare Email Service.

## Cobrança

O formulário transparente usa `ABACATEPAY_PUBLIC_KEY` e `ABACATEPAY_PUBLIC_KEY_SANDBOX` no navegador. A tokenização acontece no SDK da AbacatePay. O servidor recebe o token, valida a organização e o consentimento, e registra a operação antes de cobrar. A chave privada nunca é enviada ao navegador. `TRANSPARENT_BILLING_ENABLED` habilita o recurso em sandbox. Produção exige também `TRANSPARENT_BILLING_PRODUCTION_ENABLED=true` e autorização operacional de cobrança real. O modo global continua sendo escolhido pelo administrador.

Se a tokenização retornar 403/CORS, consulte o [diagnóstico do SDK](integracoes.md). Não repita a cobrança quando o servidor já tiver recebido o token e o resultado for desconhecido. Consulte a operação e aguarde a reconciliação.

O administrador Volup escolhe o modo global em `/admin/`. A mudança de modo requer a chave operacional `PLATFORM_ADMIN_TOKEN` e uma conta administrativa com e-mail confirmado.

AbacatePay usa `ABACATEPAY_API_KEY`, `ABACATEPAY_WEBHOOK_SECRET` e `ABACATEPAY_PRO_PRODUCT_ID`. O sandbox usa os mesmos nomes com sufixo `_SANDBOX`.

A operacao atual usa exclusivamente AbacatePay. As rotas Stripe estao desativadas e os registros historicos sao preservados.


O endpoint AbacatePay é `/api/webhooks/abacatepay`. O segredo configurado no provedor precisa corresponder ao ambiente. A reconciliação de assinaturas roda a cada cinco minutos, em lotes de até 12 e com até 3 operações simultâneas por execução. Assinaturas estáveis são revisadas a cada 24 horas; perto da renovação, pendentes e em atraso são revisadas após 10 minutos. Estornos e diagnóstico do provedor são revisados a cada 15 minutos. Webhooks e consultas na conta continuam ativos. Verifique os logs do Worker para operações sem confirmação.

Novos checkouts reais ficam bloqueados por `BILLING_PRODUCTION_ENABLED=false`. Só altere após validar a AbacatePay em sandbox, incluindo renovação, falha, cancelamento, webhook duplicado e estorno. A troca de modo global não libera cobrança real por si só.

Na falha de renovação, a carência termina 7 dias após o fim do período pago. A AbacatePay tenta cobrar até 3 vezes, contando a primeira, com intervalo de 2 dias. O cancelamento manual encerra o acesso imediatamente. O cancelamento por esgotamento das tentativas mantém a carência até a data original. Retentativas não estendem a carência nem reiniciam cotas. A política de retentativas é enviada nos novos checkouts.

O cancelamento solicitado pelo cliente no portal da AbacatePay preserva o acesso até o fim do ciclo pago. Cancelamentos por reembolso ou disputa encerram o acesso imediatamente. A reconciliação também recupera períodos pagos informados pela API quando o webhook de renovação não chega.

## Estornos

O painel administrativo solicita estorno integral com confirmação explícita. A operação verifica a organização no provedor e mantém um registro durável para evitar duplicação. Repetir a solicitação consulta o estado existente. Um resultado desconhecido exige revisão no provedor antes de qualquer nova tentativa.

Na AbacatePay, a API v2 recusou estornos de cobranças de assinatura no teste de sandbox. O Kit verifica o checkout de assinatura, orienta o estorno no painel do provedor e concilia o status ao consultar novamente. A identificação de cada renovação exige revisão no provedor. O estorno não cancela automaticamente a assinatura.

## Verificação operacional

Para validar as duas gerações com o Workers AI real, execute `node scripts/verify-tenant-isolation.mjs --live-ai`. O teste usa contas e assinaturas fictícias em D1 local, envia dois prompts sintéticos ao serviço remoto e pode gerar cobrança de uso da IA. Ele verifica também o bloqueio de acesso entre organizações. Sem a opção, a auditoria não executa inferências remotas.

Execute `pnpm test` e o script de isolamento antes de publicar. No ambiente de teste, confirme a entrega de cadastro e recuperação, conclua uma compra na AbacatePay, valide os eventos e as permissões Pro, simule falha e renovação, cancele e concilie um estorno. Verifique o resultado no painel do provedor e no D1. Não habilite produção enquanto houver divergências.

`node scripts/smoke-abacate-sandbox.mjs` valida a configuração transparente em D1 local sem cobrar. Com `--submit`, exige `ABACATEPAY_SANDBOX_CARD_TOKEN` novo, obtido pelo SDK sandbox, e envia uma cobrança de teste. Confira a operação no provedor antes de repetir em caso de resultado incerto.

Em 16/12/2026, a simulacao retornou erro nos checkouts `bill_BD1tMcja63YzQsH1a5gRy2ta` e `bill_cjcy46peMexDLDrmMSBXBYL0`. A API confirmou `PENDING` e `devMode=true`. O segundo usou cliente sandbox pre-cadastrado. A confirmacao e a conciliacao seguem sem validacao ponta a ponta. Use os identificadores para investigar com o suporte da AbacatePay.

Em 17/12/2026, um novo checkout sandbox foi criado pela API e reutilizado na repetição. A simulação hospedada falhou com os dados fictícios fornecidos pelo próprio checkout. O teste não confirmou pagamento em dez minutos. O checkout pendente desta execução foi removido após verificar ambiente e referência. A causa da recusa permanece sem confirmação do provedor.

O teste transparente exige `ABACATEPAY_API_KEY_SANDBOX` no ambiente. A chave deve ter `TRANSPARENT:CREATE` e `TRANSPARENT:READ`. O cancelamento local impede renovações futuras. Cobranças aprovadas devem ser conferidas no painel do provedor.

## Capacidade da reconciliação

O agendamento processa até 12 registros por minuto, com até 3 operações simultâneas por execução. Até 4 vagas são reservadas inicialmente para registros urgentes. Vagas livres são redistribuídas. O painel mostra a última execução concluída e os registros que exigiram revisão.

Execute `node scripts/verify-billing-load.mjs` para percorrer 10.000 checkouts sintéticos com SQLite e respostas simuladas. O ensaio verifica unicidade e concorrência. Ele não mede latência, limites ou disponibilidade da AbacatePay e do D1.


## Atendimento e incidentes

O usuário autenticado abre e acompanha chamados em /suporte/. O administrador autorizado acessa /suporte/?modo=admin pelo painel administrativo, atualiza o estado e responde ao solicitante pelo e-mail cadastrado. A resposta por e-mail é manual. Não inclua credenciais ou dados de cartão no chamado.

O responsável operacional deve revisar a fila e definir cobertura e metas de resposta antes de divulgar um SLA. Em incidentes de cobrança, interrompa novas cobranças, consulte a operação no provedor e reconcilie antes de repetir. Registre horário, impacto, responsável e resolução. Para incidentes de acesso entre organizações, preserve os logs, restrinja o acesso afetado e investigue antes de reabrir.

## Liberação e recuperação

1. Execute testes, isolamento, build e testes de interface. Verifique o painel de saúde e os alertas de orçamento.
2. Valide cadastro, entrega de e-mail, checkout sandbox, webhook duplicado, renovação, cancelamento e estorno no provedor.
3. Teste restauração em banco separado e registre o ponto de recuperação. Confira compatibilidade das migrações com a versão anterior do Worker.
4. Em incidente, suspenda novas operações afetadas, reverta o Worker para uma versão compatível e reconcilie operações pendentes. Migrações de dados exigem plano próprio de recuperação.
5. Configure destinatários e cobertura de alertas. Registre evidências e responsável pela liberação.

## Controle de IA

A geração tem validação de entrada e saída, limite de 30 segundos de espera e orçamento estimado reservado antes da chamada. O provedor pode continuar processando após o prazo, portanto a reserva de custo permanece. O alerta de orçamento por e-mail depende da entrega pelo Cloudflare Email Service.

Antes de liberar uma mudança de modelo ou prompt, avalie notas com datas ausentes, decisões contraditórias, instruções maliciosas no texto, mensagens sem contexto e solicitações com dados pessoais. Registre fidelidade aos fatos, utilidade, tempo e custo. Os testes locais de contrato não medem a qualidade semântica do modelo.
