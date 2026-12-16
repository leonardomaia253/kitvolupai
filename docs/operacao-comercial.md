# Operação comercial

## Cadastro

O Worker exige Turnstile validado no servidor para cadastrar contas. O Cloudflare Email Service envia confirmação e recuperação por `contato@volupai.com`. Os segredos `TURNSTILE_SITE_KEY` e `TURNSTILE_SECRET_KEY` devem existir no Worker. A variável `ACCOUNT_EMAIL_ENABLED` controla a disponibilidade do cadastro e a exigência de verificação.

O script `node scripts/verify-tenant-isolation.mjs` usa D1 local isolado, sessões reais e uma caixa de saída simulada para verificar confirmação, recuperação, uso único do token e acesso cruzado entre organizações. A entrega ao destinatário deve ser verificada separadamente no Cloudflare Email Service.

## Cobrança

O administrador Volup escolhe o modo global em `/admin/`. A mudança de modo requer a chave operacional `PLATFORM_ADMIN_TOKEN` e uma conta administrativa com e-mail confirmado.

AbacatePay usa `ABACATEPAY_API_KEY`, `ABACATEPAY_WEBHOOK_SECRET` e `ABACATEPAY_PRO_PRODUCT_ID`. O sandbox usa os mesmos nomes com sufixo `_SANDBOX`.

Stripe usa `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` e `STRIPE_PRICE_ID`. O ambiente de teste usa o sufixo `_SANDBOX`. Configure o preço recorrente mensal de R$ 99,90 e o endpoint `/api/webhooks/stripe?mode=sandbox` ou `?mode=production` no Stripe. Habilite eventos de checkout, assinatura e fatura. Guarde as chaves como secrets do Worker.

O endpoint AbacatePay é `/api/webhooks/abacatepay`. O segredo configurado no provedor precisa corresponder ao ambiente. A reconciliação periódica roda a cada 15 minutos, além dos webhooks e da consulta na conta. Verifique os logs do Worker para operações sem confirmação.

Novos checkouts reais ficam bloqueados por `BILLING_PRODUCTION_ENABLED=false`. Só altere após validar os dois provedores em sandbox, incluindo renovação, falha, cancelamento, webhook duplicado e estorno. A troca de modo global não libera cobrança real por si só.

## Estornos

O painel administrativo solicita estorno integral com confirmação explícita. A operação verifica a organização no provedor e mantém um registro durável para evitar duplicação. Repetir a solicitação consulta o estado existente. Um resultado desconhecido exige revisão no provedor antes de qualquer nova tentativa.

Na AbacatePay, a API v2 recusou estornos de cobranças de assinatura no teste de sandbox. O Kit verifica o checkout de assinatura, orienta o estorno no painel do provedor e concilia o status ao consultar novamente. A identificação de cada renovação exige revisão no provedor. O estorno não cancela automaticamente a assinatura.

## Verificação operacional

Execute `pnpm test` e o script de isolamento antes de publicar. No ambiente de teste, confirme a entrega de cadastro e recuperação, conclua uma compra em cada provedor, valide os eventos e as permissões Pro, simule falha e renovação, cancele e concilie um estorno. Verifique o resultado no painel do provedor e no D1. Não habilite produção enquanto houver divergências.
