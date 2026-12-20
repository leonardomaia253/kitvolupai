# Kit Volup AI — avaliação comparativa e plano por módulo

As notas estimam a maturidade da tarefa no Kit em relação ao padrão de referência indicado. Os links identificam produtos ou portais de referência para a tarefa. Não houve acesso à engenharia interna dos concorrentes, teste lado a lado com usuários ou medição de satisfação. D&B e Play Console são destinos oficiais. Chargebee serve como referência de operação de assinaturas. As notas técnicas estimam a prontidão do Kit com base no código e nos testes disponíveis.

A escala usa 0% para ausente, 25% para apoio parcial, 50% para caminho básico com trabalho manual, 75% para fluxo consistente com lacunas e 100% para cobertura equivalente demonstrada. Os intervalos de cinco pontos representam julgamento de revisão. Diferenças pequenas não sustentam decisões.

Técnica considera validação, persistência, recuperação e testes. Facilidade considera etapas, redigitação e clareza do próximo passo. Interface considera hierarquia, espaçamento, leitura e toque. Recursos considera cobertura, integração e exceções. Média simples dos 24 módulos, sem peso por tráfego, na mesma ordem — 65%, 59%, 55%, 48%.

## Ordem de execução

1. P0 — fechar risco financeiro e perda de dados antes de ampliar vendas. Reproduzir em sandbox aprovação, timeout, webhook duplicado ou fora de ordem, disputa ganha ou perdida, estorno e renovação em carência. Comparar extrato do provedor, lançamentos e acesso por organização. Manter divergências abertas até confirmação.
2. P1 — completar o percurso de cadastro, CNPJ, qualificação, agenda, CRM e proposta. Validar também teclado, toque, estados vazios e falhas de rede.
3. P2 — aprofundar as ferramentas especializadas. Priorizar por abandono e frequência após instrumentar início, conclusão e erro sem coletar conteúdo dos formulários.

## Plano por módulo

As metas são critérios de aceite futuros. A avaliação considera as lacunas encontradas durante a auditoria, inclusive as que receberam correções nesta rodada.

|Módulo|Prioridade|Técnica|Facilidade|UI|Recursos|Referência|Evidência ou limitação|Próxima entrega|Como aceitar|
|---|---|---:|---:|---:|---:|---|---|---|---|
|Catálogo|P1|70%|75%|65%|60%|[HubSpot](https://www.hubspot.com/products/sales)|Busca e filtro por área, sem atalhos recentes|Ordenar por tarefa e oferecer favoritos|Achar ferramenta em até 15 s|
|Conta e cadastro|P1|70%|55%|60%|60%|[Auth0](https://auth0.com/blog/multi-tenant-saas-apps-with-auth0-organizations-part-one/)|Cadastro guiado, criação de equipe separada|Retomar a tarefa após confirmação e mostrar equipe ativa|Criar conta e voltar sem ajuda|
|Equipe e backup|P0|55%|40%|45%|50%|[HubSpot](https://www.hubspot.com/products/sales)|Prévia compara campos e permite escolher a versão por registro. Testes cobrem cancelamento, rollback, alteração durante revisão e seleção em desktop/mobile.|Medir conclusão da revisão com usuários e validar sincronização entre dispositivos|Nenhuma perda após falha simulada e nenhum dado alterado ao cancelar|
|Propostas|P1|75%|70%|65%|55%|[PandaDoc](https://www.pandadoc.com)|Quatro etapas, revisão sem resumo completo|Mostrar itens, total e validade editáveis antes do PDF|Total da revisão igual ao PDF em todos os casos|
|Preço e desconto|P1|70%|65%|60%|50%|[PandaDoc](https://www.pandadoc.com)|Política por espaço e pedidos com motivo, autor e decisão de outro administrador. Testes cobrem isolamento, repetição e interface.|Vincular decisões à proposta emitida e medir uso com equipes|Desconto acima do teto sinalizado e pedido repetido sem duplicação|
|Consulta CNPJ|P1|70%|75%|65%|60%|[ReceitaWS](https://receitaws.com.br/account/api)|Cadastro público depende de terceiros e transferência falhou|Exibir fonte e data, permitir repetir e confirmar empresa no lead|Empresa correta em todos os testes de transferência|
|Qualificação|P1|60%|55%|55%|45%|[HubSpot](https://www.hubspot.com/products/sales)|Pesos por espaço validados em 100 pontos, contribuição por critério e pesos guardados na oportunidade. Testes passaram em desktop/mobile.|Medir tempo de avaliação e validar recomendações com vendedores|Vendedor identifica a próxima pergunta em 15 s|
|Agenda e paradas|P1|65%|60%|55%|50%|[HubSpot](https://www.hubspot.com/products/sales)|Tarefas persistentes, múltiplas origens|Unificar por negócio, destacar vencidos e permitir adiar|Reimportar negócio sem duplicar tarefa|
|Limpeza CSV|P2|75%|65%|60%|55%|[OpenRefine](https://openrefine.org/docs/manual/cellediting)|Deduplicação e exportação sem revisão por grupo|Mapear colunas e comparar duplicatas antes de baixar|Toda linha original contabilizada|
|Notas de reunião|P2|65%|65%|60%|45%|[Fireflies](https://fireflies.ai/product/real-time)|Extrai tarefas de texto fornecido|Vincular tarefa ao trecho original e revisar responsável e data|Repetir envio sem criar tarefa duplicada|
|Mensagens|P2|65%|70%|60%|50%|[HubSpot](https://www.hubspot.com/products/sales)|Modelo e IA exigem contexto digitado|Preencher pelo negócio e revisar canal e destinatário|Nenhum marcador vazio no texto copiado|
|Metas|P2|65%|55%|50%|45%|[HubSpot](https://www.hubspot.com/products/sales)|Cenários manuais com cálculo que pode ficar desatualizado|Comparar cenários e conectar vendas ao CRM|Editar valor invalida resultado até recalcular|
|Materiais|P2|60%|55%|55%|40%|[Highspot](https://www.highspot.com/product/sales-content-management-system/)|Busca local e biblioteca separadas|Mostrar origem, trecho e versão com filtros de acesso|Encontrar o material vigente em até 30 s|
|Links|P2|70%|65%|55%|45%|[Bitly](https://bitly.com/pages/products/analytics/)|Campanhas e contagens básicas|Separar cliques por período e origem, permitir desativar|Soma diária confere com total filtrado|
|Comissão|P2|65%|60%|55%|40%|[CaptivateIQ](https://www.captivateiq.com)|Simulação sem fechamento por vendedor|Versionar regras e detalhar estornos por venda|Conferir faixas e arredondamento ao centavo|
|Demonstração|P2|70%|60%|55%|40%|[Calendly](https://calendly.com/scheduling/availability)|Convite e calendário conectado têm efeitos diferentes|Consultar disponibilidade e distinguir baixar, reservar e enviar|Nenhuma reserva dupla no mesmo horário|
|Pipeline CRM|P1|65%|45%|50%|45%|[HubSpot](https://www.hubspot.com/products/sales)|CSV e conexão competem na entrada|Escolher fonte primeiro, mostrar última atualização e prévia das notas|Repetir sincronização sem duplicar nota|
|Documentos|P2|70%|60%|55%|50%|[Acrobat](https://www.adobe.com/acrobat/online/ocr-pdf.html)|Muitos formatos em uma lista, sem OCR|Escolher pela origem e mostrar páginas e perdas antes da conversão|Avisar sobre PDF digitalizado antes do consumo|
|SEO|P2|75%|70%|65%|55%|[Semrush](https://www.semrush.com/siteaudit/)|Diagnóstico traduzido de uma URL|Comparar execuções e mostrar evidência e ação por achado|Identificar principal correção em até 30 s|
|D-U-N-S|P2|55%|55%|50%|35%|[D&B](https://www.dnb.com/en-us/smb/duns/duns-lookup.html)|Prepara dados e encaminha ao portal externo|Separar consulta e solicitação, preservar checklist na volta|Usuário identifica quem emite o número|
|Google Play|P2|65%|60%|55%|50%|[Play Console](https://support.google.com/googleplay/android-developer/answer/10787469)|Varredura parcial e revisão extensa|Mostrar cobertura e ligar achado à pergunta do CSV|Toda sugestão tem arquivo e linha ou indicação manual|
|Assinatura e checkout|P0|55%|45%|50%|40%|[Chargebee](https://www.chargebee.com/docs/payments/2.0/kb/payments/how-to-enable-dunning-in-subscriptions)|Recusa 403 anterior sem conclusão confirmada|Mostrar estado pendente e recuperar tentativa pelo identificador|Uma cobrança por ciclo mesmo após timeout|
|Ledger e reembolsos|P0|55%|40%|40%|45%|[Chargebee](https://www.chargebee.com/docs/payments/2.0/kb/payments/how-to-enable-dunning-in-subscriptions)|Sem operações transparentes observadas no D1|Conciliar por cobrança, guardar transições e listar divergências|Aprovação e estorno integral somam zero sem duplicar|
|Administração|P0|60%|45%|45%|45%|[Chargebee](https://www.chargebee.com/docs/payments/2.0/kb/payments/how-to-enable-dunning-in-subscriptions)|Modo global afeta todas as equipes|Exibir ambiente e impacto antes de alterar, registrar operador|Toda mudança tem autor, ambiente e horário|

## Como substituir as estimativas por medições

Usar a mesma tarefa e dados fictícios nos dois produtos, alternando a ordem. Separar celular e computador e usuários novos e recorrentes. Registrar amostra, plano, versão, conclusão sem ajuda, tempo mediano, erros e desistências. Para recursos, dividir os critérios atendidos pelos aplicáveis. Para técnica, registrar evidências de recuperação e consistência em cada falha induzida em ambiente isolado. Manter resultados desconhecidos como pendentes.

O histórico financeiro da migração 0029 registra transições futuras de cobrança transparente, incidentes e pedidos de reembolso. Não reconstrói o passado nem cobre taxas, repasses ou estornos parciais. O pedido não movimenta saldo. O incidente confirmado reverte o valor aprovado. A consulta inicial ao D1 encontrou zero operações transparentes e a consulta após migração encontrou seis gatilhos e zero lançamentos. Isso não comprova liquidação real.
