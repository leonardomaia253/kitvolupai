# Prontidão de release

## Evidências disponíveis

- Build Astro e testes automatizados são executados no pipeline de produção.
- `node scripts/verify-recovery.mjs` ensaia backup e restauração de bancos SQLite locais com as migrações reais e dados sintéticos. O ensaio não substitui um exercício de restauração no D1.
- `scripts/capture-recovery-points.mjs` registra bookmarks dos dois bancos D1 antes das migrações no pipeline. O artefato fica disponível por 30 dias.
- `node scripts/smoke-workers-ai.mjs --live` usa inferência real, banco local isolado e verificações determinísticas de fatos. Consome recursos do Workers AI. Dois casos oferecem uma verificação básica, sem medir qualidade geral.
- `/api/ready` verifica as duas conexões D1 e tabelas necessárias. O workflow de disponibilidade verifica o endpoint e o catálogo a cada 15 minutos quando habilitado no branch padrão.
- O Worker separado `kitvolupai-availability` verifica o serviço a cada cinco minutos e envia alertas ao contato operacional em falhas e recuperações. Ele usa o mesmo provedor de infraestrutura do Kit. A entrega de e-mail precisa ser confirmada em exercício controlado.
- Em 27/12/2026, os jobs do GitHub Actions foram bloqueados pelo faturamento da conta. A verificação no Cloudflare funciona separadamente. Regularize a conta para reativar o pipeline do GitHub.
- `pnpm release:verify` executa as verificações locais de release. `pnpm release:deploy` repete os testes, registra pontos de recuperação, aplica migrações e publica os dois Workers. Exige credenciais Cloudflare com permissão de implantação.

## Antes de liberar pagamentos

1. Conferir produto, valor, ambiente e eventos do webhook no painel AbacatePay. O diagnóstico observado indicou eventos ausentes. Conferir os eventos exigidos em `BILLING_WEBHOOK_EVENTS`.
2. Planejar a troca do webhook com o responsável pelo provedor. A exclusão pode perder entregas pendentes. Confirmar a drenagem e preservar o segredo até validar a nova configuração.
3. Verificar assinatura, entrega, idempotência, cancelamento e renovação em sandbox. Confirmar saúde recente do produto e webhook no painel administrativo.
4. Autorizar produção explicitamente no painel somente após aprovação operacional. O checkout exige autorização e evidência recente de saúde.

## Recuperação e operação

Antes de migrações, guardar o artefato dos bookmarks e identificar a versão anterior do Worker. Em incidente, interromper novas alterações, avaliar impacto nas transações e confirmar o ponto de recuperação com o responsável. Restaurar D1 pode apagar gravações posteriores ao ponto escolhido. Ensaiar em ambiente isolado e reconciliar cobranças antes de qualquer restauração de produção. Reverter o Worker não reverte automaticamente as migrações.

Confirmar destinatários e entrega de alertas, plantão e atendimento de suporte. Configurar orçamento e testar a notificação por um canal controlado. Acompanhar métricas reais de latência, acessibilidade, retenção e conversão antes de atribuir notas definitivas.
