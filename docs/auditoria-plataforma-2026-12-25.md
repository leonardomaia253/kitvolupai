# Auditoria da plataforma — 25/12/2026

## Resultado

Nota geral **5,4/10** (média simples das dez dimensões). A plataforma tem uma base técnica funcional, mas a prontidão comercial e operacional ainda depende de evidências de operação real. As notas são julgamento técnico, não certificação.

| Dimensão | Nota | Evidência e limite |
|---|---:|---|
| Infraestrutura | 7,5 | Workers e D1 operacionais na amostra de 24 h, sem erros de execução observados. Alertas externos e recuperação ainda precisam de comprovação. |
| Suporte | 4,5 | Há documentação operacional e canais de contato. Não foi comprovado SLA, fila de atendimento ou escala de plantão. |
| Prontidão operacional | 4,5 | Testes unitários passaram, mas o teste completo de isolamento falhou. Não foi comprovado pagamento real ponta a ponta nem restauração ensaiada. |
| Capacidade técnica | 7,0 | Autenticação, autorização, idempotência, metering e integrações têm implementação. A validação integrada segue incompleta. |
| Moats | 3,5 | Ferramentas e fluxos integrados oferecem conveniência. Não há evidência suficiente de retenção, dados exclusivos ou vantagem sustentada. |
| Ausência de mocks | 4,0 | Há caminhos reais de provedores, mas testes de navegador e integrações usam substitutos. Não é possível atestar operação sem mocks de ponta a ponta. |
| Completude das funcionalidades | 5,5 | Ferramentas principais respondem, com limites reais em verificações externas e fluxos que dependem de configuração. |
| UI/UX responsiva | 6,0 | Amostras em 390 e 1440 px sem transbordamento horizontal, porém com deslocamento visual significativo em várias ferramentas. |
| Harness de IA | 5,5 | Há chamadas reais ao Workers AI, validação e limites de entrada/custo. Faltam evidências de avaliações de qualidade e custo real em produção. |
| Facilidade de uso | 6,0 | Fluxos básicos carregam e há orientação, mas não houve teste com usuários e mudanças de layout podem prejudicar a interação. |

## Evidências

- `pnpm test`: 103 testes aprovados. `node scripts/smoke-tool-pages.cjs`: 17 páginas aprovadas com APIs simuladas. Isso cobre carregamento e uma operação de cálculo, não todos os fluxos.
- Navegador Chromium em produção: amostras de home, catálogo, preços, documentos, SEO, Google Play, CRM, conta, planos, proposta e administração retornaram HTTP 200, sem erros de página ou overflow horizontal observado. APIs protegidas responderam 401 sem autenticação.
- CLS sintético móvel aproximado: preços 0,392, documentos 0,343, SEO 0,312, Google Play 0,275, CRM 0,330. O rodapé e o painel de histórico mudam de posição após a pintura inicial. Google Play teve cerca de 2.402 nós DOM na amostra. Medições pontuais, sem representatividade de campo.
- Axe encontrou zero violações nas seis páginas amostradas em estado inicial. Isso não cobre todos os estados, teclado e tecnologias assistivas.
- Cloudflare em 24 h: 1.245 execuções cron e 206 fetch bem-sucedidos, 2 desconexões de cliente, zero erros de execução observados. CPU p50 fetch ~1,3 ms e p99 ~49,9 ms. São dados agregados e amostrais.
- D1 APP: aproximadamente 639 KB, 4.475 consultas de leitura e 1.231 de escrita em 24 h. A consulta ao ambiente inspecionado encontrou zero organizações, assinaturas, lançamentos de uso e reservas de custo de IA. Isso limita inferências sobre tração e não descreve outros ambientes.
- O teste `scripts/verify-tenant-isolation.mjs` falhou na expectativa de 403 para um formulário que envia `organization_id`. O Worker usa `pricing_organization_id` e `save_organization_id` para operações protegidas. Uma prévia pública 200 não demonstra acesso a dados de outra organização. A falha continua bloqueando a validação integrada até que contrato e teste sejam reconciliados.
- O pipeline em `.github/workflows/production.yml` inclui testes, build e implantação. A configuração observada usa cron de cinco minutos e alertas de orçamento sem envio de e-mail habilitado. O histórico em `docs/operacao-comercial.md` registra pendências de comprovação do pagamento.

## Funcionalidades e riscos

| Área | Situação observada |
|---|---|
| Catálogo e navegação | Carregamento verificado nas amostras; consistência visual requer validação após estabilização do layout. |
| Preços e propostas | Cálculo básico verificado. Salvamento e política dependem de organização autenticada e dos testes integrados. |
| Documentos | Ferramentas locais e formatos suportados têm limitações próprias. Testar arquivos reais, grandes e inválidos. |
| SEO | Depende de serviço externo e cotas. Disponibilidade e resultado real precisam de monitoramento. |
| Google Play | Auditoria baseada em sinais estáticos. Práticas reais exigem confirmação humana. |
| CRM e materiais | Persistência depende de conta, permissões e D1. Validar fluxos completos com duas organizações. |
| Conta e cobrança | Implementações e controles existem. Comprovar checkout, webhook, renovação e cancelamento em sandbox antes de liberar produção. |
| IA | Integração com modelo e controles de consumo existem. Falta demonstrar qualidade consistente, latência e custo por resultado. |
| DUNS | Orientação preparatória depende do processo externo. |

## Prioridades

1. **P0** Reconciliar o teste de isolamento com os campos atuais e executar toda a suíte integrada. Verificar leitura e escrita entre organizações antes de nova publicação.
2. **P0** Demonstrar cobrança em sandbox com webhook, idempotência, renovação e cancelamento. Ensaiar restauração e rollback e configurar alertas com destinatário responsável.
3. **P1** Reservar espaço para histórico e rodapé antes da pintura; medir CLS por dispositivo e acompanhar percentis de usuários reais.
4. **P1** Criar conjunto de avaliação de IA com casos representativos, qualidade, segurança, latência e custo efetivo.
5. **P1** Testar fluxos com teclado, leitores de tela e usuários reais. Registrar abandono, sucesso e tempo por tarefa.
6. **P2** Medir retenção, ativação e receita antes de atribuir valor defensável à vantagem competitiva. Formalizar suporte e acompanhar incidentes.

## Escopo

Auditoria de código, configuração, testes locais, amostras públicas e métricas disponíveis. Não houve alteração de produção, compra real, teste de carga agressivo ou certificação de segurança. As notas devem ser revistas após validação dos fluxos autenticados e dos serviços externos.

## Build
O build de produção local concluiu com 26 páginas. Vite emitiu aviso de chunks acima de 500 KB após minificação, um ponto adicional para análise de carregamento por rota.


## Verificação adicional do contrato
Uma execução diagnóstica local, omitindo as asserções da prévia pública com campo antigo, confirmou as asserções de salvamento, leitura entre organizações e idempotência de propostas. A execução posteriormente falhou na expectativa de habilitar cobrança de produção com respostas simuladas do provedor (HTTP 409 em vez de 200). A validação integrada completa permanece pendente. O diagnóstico não alterou o teste original.
