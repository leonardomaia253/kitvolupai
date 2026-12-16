# OperaÃ§Ã£o comercial

## Cadastro

O Worker exige Turnstile validado no servidor para cadastrar contas. O Cloudflare Email Service envia confirmaÃ§Ã£o e recuperaÃ§Ã£o por `contato@volupai.com`. Os segredos `TURNSTILE_SITE_KEY` e `TURNSTILE_SECRET_KEY` devem existir no Worker. A variÃ¡vel `ACCOUNT_EMAIL_ENABLED` controla a disponibilidade do cadastro e a exigÃªncia de verificaÃ§Ã£o.

O script `node scripts/verify-tenant-isolation.mjs` usa D1 local isolado, sessÃµes reais e uma caixa de saÃ­da simulada para verificar confirmaÃ§Ã£o, recuperaÃ§Ã£o, uso Ãºnico do token e acesso cruzado entre organizaÃ§Ãµes. A entrega ao destinatÃ¡rio deve ser verificada separadamente no Cloudflare Email Service.

## CobranÃ§a

O administrador Volup escolhe o modo global em `/admin/`. A mudanÃ§a de modo requer a chave operacional `PLATFORM_ADMIN_TOKEN` e uma conta administrativa com e-mail confirmado.

AbacatePay usa `ABACATEPAY_API_KEY`, `ABACATEPAY_WEBHOOK_SECRET` e `ABACATEPAY_PRO_PRODUCT_ID`. O sandbox usa os mesmos nomes com sufixo `_SANDBOX`.

A operação atual usa exclusivamente AbacatePay. As rotas Stripe estão desativadas e os registros históricos são preservados.

O endpoint AbacatePay Ã© `/api/webhooks/abacatepay`. O segredo configurado no provedor precisa corresponder ao ambiente. A reconciliaÃ§Ã£o periÃ³dica roda a cada 15 minutos, alÃ©m dos webhooks e da consulta na conta. Verifique os logs do Worker para operaÃ§Ãµes sem confirmaÃ§Ã£o.

Novos checkouts reais ficam bloqueados por `BILLING_PRODUCTION_ENABLED=false`. SÃ³ altere apÃ³s validar os dois provedores em sandbox, incluindo renovaÃ§Ã£o, falha, cancelamento, webhook duplicado e estorno. A troca de modo global nÃ£o libera cobranÃ§a real por si sÃ³.

## Estornos

O painel administrativo solicita estorno integral com confirmaÃ§Ã£o explÃ­cita. A operaÃ§Ã£o verifica a organizaÃ§Ã£o no provedor e mantÃ©m um registro durÃ¡vel para evitar duplicaÃ§Ã£o. Repetir a solicitaÃ§Ã£o consulta o estado existente. Um resultado desconhecido exige revisÃ£o no provedor antes de qualquer nova tentativa.

Na AbacatePay, a API v2 recusou estornos de cobranÃ§as de assinatura no teste de sandbox. O Kit verifica o checkout de assinatura, orienta o estorno no painel do provedor e concilia o status ao consultar novamente. A identificaÃ§Ã£o de cada renovaÃ§Ã£o exige revisÃ£o no provedor. O estorno nÃ£o cancela automaticamente a assinatura.

## VerificaÃ§Ã£o operacional

Execute `pnpm test` e o script de isolamento antes de publicar. No ambiente de teste, confirme a entrega de cadastro e recuperaÃ§Ã£o, conclua uma compra na AbacatePay, valide os eventos e as permissÃµes Pro, simule falha e renovaÃ§Ã£o, cancele e concilie um estorno. Verifique o resultado no painel do provedor e no D1. NÃ£o habilite produÃ§Ã£o enquanto houver divergÃªncias.

O comando `node scripts/smoke-abacate-sandbox.mjs` cria um checkout de teste real usando D1 local isolado e verifica a reutilização do checkout. Requer `ABACATEPAY_API_KEY_SANDBOX` no ambiente. A simulação do pagamento do checkout ocorre no painel da AbacatePay. O teste gera um checkout pendente no sandbox.

Com `--wait`, o script mostra o link do checkout e aguarda ate dez minutos pela confirmacao. Apos conciliar no D1 local, solicita o cancelamento da assinatura de teste. Sem confirmacao, termina com erro.

Em 16/12/2026, a simulacao retornou erro nos checkouts `bill_BD1tMcja63YzQsH1a5gRy2ta` e `bill_cjcy46peMexDLDrmMSBXBYL0`. A API confirmou `PENDING` e `devMode=true`. O segundo usou cliente sandbox pre-cadastrado. A confirmacao e a conciliacao seguem sem validacao ponta a ponta. Use os identificadores para investigar com o suporte da AbacatePay.
