# Auditoria de clareza e consistência da interface

Revisão das 25 rotas Astro da plataforma em 18 de dezembro de 2026. O objetivo foi verificar se cada tela explica a tarefa, os efeitos dos comandos, onde os dados ficam e como os limites de uso são aplicados.

## Telas e ajustes

| Tela | O que a pessoa precisa entender | Correção ou ponto verificado |
| --- | --- | --- |
| Home `/` | O kit reúne tarefas comerciais e cada ferramenta tem uma cota própria. | Explicita o acesso sem conta e as cotas gratuitas; remove setas decorativas e melhora a legibilidade do texto de uso. |
| Catálogo `/ferramentas/` | Buscar por tarefa, filtrar por área ou abrir uma ferramenta. | Verificado como catálogo; ícones e links estão presentes sem JavaScript. |
| Preço e desconto | Comparar preço, margem e limite de aprovação informado pela própria empresa. | Campos opcionais e entradas de cálculo identificam base e período. O kit não inventa a política da empresa. |
| Consulta CNPJ | Consultar cadastro público e decidir se deseja usar a empresa ao qualificar um contato. | A empresa não é tratada como pessoa; o envio ao qualificador mantém clara essa distinção. |
| Qualificação | Registrar fatos confirmados para escolher a próxima pergunta. | “Inbound/Outbound” virou “Site ou campanha/Prospecção da equipe”; a pontuação não promete prever fechamento. |
| Limpeza de CSV | Preparar e revisar contatos, sem importá-los no CRM. | Mantém explícito o processamento local e a diferença entre contatos e oportunidades exportadas. |
| Agenda de oportunidades | Centralizar próxima ação, data, falta de retorno e conclusão. | Confirmado como fonte comum para follow-ups, oportunidades paradas e tarefas originadas em outras telas. |
| Notas de reunião | Organizar localmente ou enviar notas à IA Pro; escolher ações antes de criar tarefas. | Separa modelo local de análise com IA, explica envio ao Cloudflare e indica revisão humana. |
| Mensagens | Criar e revisar um rascunho sem envio automático. | Distingue modelo local e IA Pro e esclarece onde o texto é processado. |
| Metas | Comparar vendido, pipeline ponderado e meta no mesmo período. | Só permite salvar após cálculo; oculta exportação sem cenários; identifica se os cenários ficam no navegador ou no espaço da equipe. |
| Materiais | Pesquisar arquivos locais ou a biblioteca compartilhada. | Diferencia a busca local do envio explícito à biblioteca e avisa onde os arquivos serão compartilhados. |
| Links com métricas | Gerar link de destino e identificar origem, canal e campanha. | Explica em linguagem comum como os campos alteram a URL e o compartilhamento na equipe. |
| Comissão | Estimar pagamento com base na regra real da empresa. | “Acelerador” foi substituído por adicional sobre o valor acima da meta; fórmula e limitações continuam descritas. |
| Convites de demonstração | Baixar um arquivo, abrir um rascunho no Google ou criar evento no calendário conectado. | Diferencia incluir o e-mail no `.ics` de enviar um convite; criação conectada agora também passa pelo controle de cota. |
| Pipeline do CRM | Ler oportunidades do CRM ou de um CSV de oportunidades e registrar próximos passos. | Confirma conexão somente leitura para consulta e separa o fluxo do importador de contatos. |
| Documentos | Selecionar operação, arquivos compatíveis, intervalo quando necessário e baixar o resultado. | Define unidades de uso, limites de arquivo, processamento no dispositivo e perda possível de layout/OCR. |
| Auditoria SEO | Analisar uma URL pública no Lighthouse e interpretar limites por IP. | Explica que a URL vai ao Google e que a cota por IP pode ser compartilhada na rede; resultados são apresentados em português. |
| D-U-N-S | Preparar dados ou conferir o formato de um número recebido. | Número existente foi agrupado sob “Já tem um número D-U-N-S?”; deixa claro que o Kit não emite nem confirma o registro. |
| Google Play | Ler um repositório, confirmar práticas reais e gerar rascunhos para revisão. | Cotas de análise aparecem em português e distinguem mensalidade da ferramenta dos limites por IP. Token privado exige login. |
| Proposta `/proposta/` | Informar partes, itens, condições e então gerar o documento. | Um formulário extenso virou quatro etapas com progresso, validação por etapa e aviso de que o Kit não envia a proposta. Salvar no histórico da equipe é opcional. |
| Conta `/conta/` | Entrar/criar conta, preparar espaço, conectar provedores e escolher Pro. | O cadastro existente já usa três passos; conferidos textos do workspace, plano, conexões e ações de conta. |
| Administração `/admin/` | Operador autorizado troca o modo global da cobrança e confere configurações. | Operação restrita; sandbox e produção têm efeito global identificado. |
| Privacidade `/privacidade/` | Saber como os dados são processados, sincronizados e excluídos. | Conferidos os avisos de ferramentas locais, IA, arquivos, integrações e Google Play. |
| Termos `/termos/` | Entender uso, assinatura e limites de cada serviço. | Conferidos preço Pro, carência de cobrança e revisão de conteúdo gerado. |
| Sistema de design `/design-system/` | Referência para componentes e regras visuais, não fluxo de usuário final. | Incluída na conferência de rotas geradas; página não aparece na navegação pública. |

## Critérios transversais

- Removido o rótulo de categoria repetido acima do título de uma ferramenta e o indicador de progresso sem função nos fluxos de uma etapa.
- Textos das cotas estão em português e informam janela e escopo. Recursos sujeitos a cota mostram a ação para ver o Pro quando o servidor informa `upgradeRequired`.
- Ações que não têm resultado ainda ficam ocultas, incluindo salvar cenário de meta e exportar quando a lista está vazia.
- Confirmado que a agenda unificada é o destino dos próximos passos, sem fluxos separados para “follow-up”, oportunidade parada e qualificação.
- Confirmada a distinção entre limpar contatos, consultar oportunidades e conectar um CRM.
- Confirmado que atividades locais, biblioteca da equipe, conta, IA e calendário conectado têm efeitos diferentes e devem ser escolhidos conscientemente.

## Validação

- `pnpm run build`: passou, 25 rotas geradas.
- `pnpm test`: 94 testes passaram.
- `node --check` nos scripts JavaScript alterados e `git diff --check`: passaram.
- Auditorias prévias na versão publicada cobriram 44 páginas/dispositivos com axe sem violações e 92 verificações responsivas sem falhas. Elas foram executadas antes deste conjunto de alterações; precisam ser repetidas na nova versão publicada.
- `pnpm exec playwright test e2e/proposal.spec.mjs --project=desktop --workers=1`: dois testes passaram, cobrindo geração e salvamento opcional no histórico. A migração D1 local levou cerca de dois minutos.

## Limite da revisão

Esta revisão cobre estrutura, cópias, ações e consistência observável no código e nas rotas. Não comprova disponibilidade de provedores externos, qualidade de resultados de cada conta, comportamento de leitores de tela específicos, nem todos os dados fornecidos por usuários. Mudanças funcionais futuras devem atualizar esta matriz e os testes de navegação correspondentes.
