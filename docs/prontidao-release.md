# Prontidão de release

## Evidências disponíveis

- Build Astro e testes automatizados são executados localmente por `pnpm release:verify` e `pnpm release:deploy`. O projeto não depende de GitHub Actions.
- `node scripts/verify-recovery.mjs` ensaia backup e restauração de bancos SQLite locais com as migrações reais e dados sintéticos. O ensaio não substitui um exercício de restauração no D1.
- `scripts/capture-recovery-points.mjs` registra bookmarks dos dois bancos D1 antes das migrações em `release-evidence/d1-recovery-points.json`. Guarde uma cópia em armazenamento restrito antes de operações de recuperação.
- `node scripts/smoke-workers-ai.mjs --live` usa inferência real, banco local isolado e verificações determinísticas de fatos. Consome recursos do Workers AI. Há seis casos sintéticos, incluindo instruções maliciosas e incerteza. Use `--case=0` para executar um caso específico. A avaliação lexical exige revisão humana para qualidade semântica.
- Em 27/12/2026, 220 testes de navegador passaram na versão com conversas de suporte e correções de cota. Os testes de backend passaram nessa versão. Alterações posteriores possuem testes direcionados e verificação pública de prontidão.
- Chamados e respostas de clientes geram eventos persistentes de notificação. O cron tenta entregar ao administrador a cada cinco minutos, com nova tentativa após uma hora em caso de falha. Confirme o recebimento na caixa de entrada em exercício controlado.
- A retenção no painel considera organizações com uso contabilizado e meses seguintes completos. A exclusão de reservas liberadas atualiza o indicador. Sem uso real suficiente, o indicador não demonstra vantagem competitiva.
- `/api/ready` verifica as duas conexões D1 e tabelas necessárias. O Worker de disponibilidade verifica o endpoint e o catálogo a cada cinco minutos.
- O Worker separado `kitvolupai-availability` verifica o serviço a cada cinco minutos e envia alertas ao contato operacional em falhas e recuperações. Ele usa o mesmo provedor de infraestrutura do Kit. A entrega de e-mail precisa ser confirmada em exercício controlado.
- A publicação local exige credenciais Cloudflare e acesso às ferramentas instaladas. Nenhuma etapa exige faturamento do GitHub Actions.
- `pnpm release:verify` executa as verificações locais de release. `pnpm release:deploy` repete os testes, registra pontos de recuperação, aplica migrações e publica os dois Workers. Exige credenciais Cloudflare com permissão de implantação.

## Antes de liberar pagamentos

1. Conferir produto, valor, ambiente e eventos dos webhooks no painel AbacatePay. Webhooks complementares transparentes foram registrados sem excluir os anteriores. O diagnóstico verifica a configuração dos eventos exigidos em `BILLING_WEBHOOK_EVENTS`.
2. Preservar os webhooks existentes e seus segredos enquanto houver entregas pendentes. Qualquer troca exige coordenação com o responsável pelo provedor.
3. Verificar assinatura, entrega, idempotência, cancelamento e renovação em sandbox. Confirmar saúde recente do produto e webhook no painel administrativo.
4. Autorizar produção explicitamente no painel somente após aprovação operacional. O checkout exige autorização e evidência recente de saúde.

## Recuperação e operação

Antes de migrações, guardar o artefato dos bookmarks e identificar a versão anterior do Worker. Em incidente, interromper novas alterações, avaliar impacto nas transações e confirmar o ponto de recuperação com o responsável. Restaurar D1 pode apagar gravações posteriores ao ponto escolhido. Ensaiar em ambiente isolado e reconciliar cobranças antes de qualquer restauração de produção. Reverter o Worker não reverte automaticamente as migrações.

Confirmar destinatários e entrega de alertas, plantão e atendimento de suporte. Configurar orçamento e testar a notificação por um canal controlado. Acompanhar métricas reais de latência, acessibilidade, retenção e conversão antes de atribuir notas definitivas.
