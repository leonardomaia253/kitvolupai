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

## Operação sem Actions

O comando `pnpm release:deploy` verifica dependências de produção, simula a reconciliação de 10 mil assinaturas e testa uma disputa por dez unidades de cota entre dois membros em D1 local. O relatório de latência desse ensaio inclui o emulador. O script de recuperação guarda também arquivos datados em `release-evidence`. Limite o acesso à pasta pelo sistema operacional e mantenha uma cópia externa protegida. Os bookmarks dependem da janela de recuperação do provedor.

A tarefa do Windows `Volup Kit - Disponibilidade externa` executa `node scripts/probe-external.mjs` a cada cinco minutos com sessão interativa e privilégios limitados. O histórico mensal em `release-evidence/availability-AAAA-MM.jsonl` registra estado e tempo até receber cabeçalhos. Código de saída 1 indica falha. Confira o horário da última execução e trate intervalos sem amostra como desconhecidos. O computador precisa estar ligado e conectado. A tarefa depende do caminho local deste projeto. Para interromper, use `Disable-ScheduledTask -TaskName 'Volup Kit - Disponibilidade externa'`.

## Procedimento de incidente

1. Quem conduz a publicação registra o horário UTC, a versão anterior dos dois Workers e os pontos de recuperação. Em caso de falha, interrompe novas publicações e identifica rotas, organizações e eventos financeiros afetados.
2. Se a versão anterior for compatível com o esquema atual, reverta o Worker afetado no histórico de versões da Cloudflare. Confira prontidão, catálogo, autenticação, cota e conciliação. Preserve as gravações posteriores à implantação.
3. Se houver divergências no banco, preserve as evidências e ensaie a recuperação em ambiente isolado antes de decidir sobre restauração. Confira provedor e livro financeiro antes de repetir qualquer operação de resultado incerto.
4. Registre duração, impacto, causa, correção e teste de regressão. Confira a fila de suporte, os alertas de recuperação e o próximo ciclo do agendador.

Como metas internas iniciais para validação, proponha disponibilidade mensal de 99,9% nas sondagens válidas e revisão de incidentes críticos em até 30 minutos. Essas metas exigem medição, responsável e cobertura de plantão antes de qualquer compromisso público.
