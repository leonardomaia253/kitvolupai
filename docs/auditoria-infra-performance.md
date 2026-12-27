# Auditoria de infraestrutura e performance

## Resumo executivo

A arquitetura Workers + assets estáticos + D1 é adequada ao volume observado. A prioridade é reduzir trabalho recorrente ocioso, requisições desnecessárias e o HTML carregado por ferramenta. O banco é pequeno e os índices principais já existem. Não há evidência suficiente para recomendar migração de banco ou aumento de plano.

## Evidências coletadas

Os valores de produção representam uma janela móvel de aproximadamente 24 horas, sujeita à amostragem do provedor. As consultas foram somente de leitura. O teste de navegador foi uma navegação Chromium headless por página, sem emulação de rede móvel.

| Indicador | Observado |
|---|---|
| Worker | 1.486 invocações, 1.432 cron e 54 fetch |
| Erros de execução do Worker | 0 registrados na consulta |
| CPU do Worker | p50 2,071 ms e p99 6,953 ms |
| D1 APP | 602.112 bytes, 4.598 leituras e 1.419 escritas em consultas em 24 h |
| Linhas D1 APP | 16.620 lidas e 1.528 escritas em 24 h |
| D1 LINKS | 53.248 bytes, sem consultas nas 24 h informadas |
| Região D1 | ENAM, replicação de leitura desativada |
| DNS | kit.volupai.com proxied na Cloudflare |
| Dados de negócio | Contagens consultadas de organizações, sessões, uso, registros comerciais e assinaturas iguais a zero |

As consultas de contagem refletem o banco APP vinculado nesta configuração. Isso não prova ausência de usuários em outros ambientes. Erros de execução não representam todos os HTTP 4xx/5xx ou falhas de negócio.

### Navegador

| Página | LCP | CLS | Recursos | Transferência de recursos | DOM |
|---|---:|---:|---:|---:|---:|
| /ferramentas/ | 1.024 ms | 0,028 | 19 | 95 KiB | 221 |
| /ferramentas/documentos/ | 1.464 ms | 0,210 | 35 | 170 KiB | 1.185 |
| /ferramentas/auditoria-seo/ | 960 ms | 0,196 | 31 | 166 KiB | 1.178 |

Transferência soma entradas de recursos, excluindo o documento principal. Uma execução não representa usuários reais. A página de conta não atingiu networkidle em 45 s neste teste. Investigar requisições pendentes antes de atribuir causa. Não foi identificado erro JavaScript nas três páginas concluídas.

## Prioridades

### P0 — Reduzir trabalho agendado com segurança

- Evidência em [worker.mjs](../worker.mjs), [billing-scheduler.mjs](../billing-scheduler.mjs) e [transparent-subscription-scheduler.mjs](../transparent-subscription-scheduler.mjs). O cron roda a cada minuto e executa buscas financeiras mesmo sem assinaturas.
- Insights mostram 1.441 execuções da busca urgente hosted, 1.390 da busca transparent e 1.404 escritas de saúde do scheduler. A soma desses três números não equivale a usuários nem a cobranças.
- Avaliar cadência por criticidade, fila de vencimentos e atualização de saúde com frequência menor. Preservar recuperação de pagamentos de resultado desconhecido, reembolsos e prazos de renovação. Validar latência máxima e concorrência antes de alterar o cron.
- Medir invocações cron, consultas/dia e atraso de reconciliação antes/depois. Manter rollback de configuração e alarmes de atraso.

### P1 — Evitar execução do Worker para arquivos públicos

- [wrangler.jsonc](../wrangler.jsonc) define run_worker_first=true. A Cloudflare permite roteamento seletivo ou asset-first. O Worker atualmente também aplica cabeçalhos de segurança e redirects.
- Preparar lista explícita de rotas de API, autenticação, webhooks, links e páginas com lógica dinâmica. Só retirar assets públicos do caminho do Worker após garantir cabeçalhos equivalentes via configuração de assets e testar redirects, 404 e proteção de conteúdo privado.
- HTML público hoje recebe no-store em [worker.mjs](../worker.mjs). Avaliar revalidação de HTML estritamente público e cache longo apenas para arquivos com hash. Preservar no-store em respostas privadas e financeiras.

### P1 — Reduzir HTML e JavaScript por ferramenta

- [ToolCatalog.astro](../frontend/src/components/ToolCatalog.astro) renderiza o conjunto de ferramentas dentro de uma grade oculta. As páginas medidas têm aproximadamente 1.180 elementos. [ToolRuntime.astro](../frontend/src/components/ToolRuntime.astro) carrega tools.js e outros scripts compartilhados.
- Separar renderização por slug e módulos de ação por ferramenta, preservando IDs e testes funcionais. O carregamento dinâmico de PDF/DOCX já existe e deve ser mantido.
- [tools.js](../frontend/public/static/tools.js) chama refreshLinks e agenda polling a cada 30 s, inclusive em páginas de outras ferramentas. Restringir à página de links e pausar em aba oculta. Avaliar atualização após ação ou intervalo maior.
- Investigar fontes e inserções de interface com atribuição de layout shift. Reservar espaço para conteúdo dinâmico. Meta proposta CLS p75 abaixo de 0,1 em dados reais.

### P1 — Banco e índices

- Os planos SQL de produção usam o índice usage_ledger_org_feature_mode_date_idx para quota por recurso e o índice primário de commercial_record para paginação.
- A consulta de resumo por organização usa somente o prefixo organization_id do índice atual. Se o volume crescer, testar índice (organization_id, dev_mode, created_at, feature) com EXPLAIN e comparar custo de escrita.
- A consulta do scheduler usa índice por status e B-tree temporária para ORDER BY COALESCE. Testar índice de expressão ou coluna de próxima execução somente após revisar o filtro e medir com dados representativos.
- [ai-cost.mjs](../ai-cost.mjs) soma reservas do mês para cada chamada. Considerar contador mensal transacional para evitar crescimento linear da soma; preservar atomicidade e trilha financeira.
- [documents.mjs](../documents.mjs) e ai-cost.mjs mantêm registros de uso sem rotina de retenção identificada. Definir retenção compatível com auditoria e privacidade, arquivar agregados e excluir em lotes quando permitido. Não apagar histórico financeiro ou dados necessários a idempotência.
- Não adicionar índices indiscriminadamente. Índices também aumentam escritas e armazenamento. Replicação de leitura exige avaliar consistência e sessões D1 antes de ativar.

### P2 — Observabilidade e operação

- Logs configurados com sampling 100% e traces 10%. Revisar necessidade e custo de retenção antes de reduzir, mantendo erros e eventos financeiros auditáveis.
- Instrumentar latência de API p50/p95/p99, D1 rows_read/rows_written, erros HTTP, tempo de espera em provedores e duração de reconciliação. Separar invocações fetch e cron.
- Configurar RUM para LCP, CLS e INP por dispositivo e rota. Repetir testes em rede móvel e com cache frio/quente.
- Verificar plano, alertas de orçamento, restauração D1 e procedimento de rollback em ambiente de teste. Esses itens não foram comprovados pela configuração local.

## Sequência de validação

1. Criar baseline de 7 dias e ambiente de teste com dados sintéticos.
2. Corrigir polling e renderização por slug, rodar testes e comparar métricas.
3. Ajustar agendamento com testes de renovação, falha e reconciliação e alarmes ativos.
4. Validar roteamento de assets e cabeçalhos em staging.
5. Aplicar índices ou agregados somente quando os planos e volume justificarem.

## Referências

- [Cloudflare Static Assets](https://developers.cloudflare.com/workers/static-assets/)
- [Índices D1](https://developers.cloudflare.com/d1/best-practices/use-indexes/)
- [Métricas D1](https://developers.cloudflare.com/d1/observability/metrics-analytics/)
- [Replicação D1](https://developers.cloudflare.com/d1/best-practices/read-replication/)

Nenhuma configuração, migração ou dado de produção foi alterado nesta auditoria.

## Correções posteriores publicadas

- Roteamento de assets e páginas públicas de ferramentas passou a priorizar os assets. Cabeçalhos de segurança foram preservados em `_headers`, com cache imutável para arquivos com hash e revalidação para páginas públicas.
- Cada página renderiza somente sua ferramenta. O polling de links passou a ocorrer apenas na página de links, a cada 60 segundos e com a aba visível.
- O cron financeiro passou de um para cinco minutos. A recuperação financeira continua agendada e pode levar até um intervalo adicional para ser detectada.
- A reserva de custo de IA usa um contador mensal atualizado por trigger na mesma transação. A migração 0033 também adicionou índices para resumos de uso e limpeza de cotas de visitantes.
- A limpeza de cotas de visitantes remove lotes de até mil registros antigos a cada 15 minutos. O histórico financeiro e as reservas de IA são preservados.
- Build concluído, 101 testes automatizados aprovados e 17 páginas verificadas no Chromium. A publicação foi confirmada por HTTP e pela presença dos índices e trigger no D1 remoto.

## Observabilidade e bundles publicados

- Os scripts das ferramentas são gerados por slug durante o build a partir de `tools.js`.
- Na medição local gzip, o script comum anterior tinha 40.845 bytes. Os bundles de documentos, preços e CRM ficaram em 11.884, 15.954 e 18.266 bytes.
- LCP, CLS e INP são coletados em uma amostra de 10% das visitas elegíveis. O servidor armazena histogramas agregados por dia e rota, com limpeza após 35 dias. O painel administrativo mostra p75 aproximado e quantidade de amostras.
- O painel mostra o consumo mensal de IA e SEO e registra alertas em 80% e 100% dos limites. A verificação ocorre a cada 15 minutos. O envio por e-mail é opcional e está desativado na configuração publicada.
- Build e 103 testes passaram. As 17 páginas passaram no teste de carregamento no Chromium. A migração 0034 foi aplicada no D1 remoto.

### Acompanhamento

Os percentis em campo precisam de amostras reais ao longo do tempo. Os testes de navegador cobrem carregamento e cálculo de preço, com APIs simuladas. A latência de renovação financeira deve continuar sendo acompanhada.
