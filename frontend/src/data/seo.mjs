// Search intent and practical guidance for each public tool page.
export const toolSeo = {
  'precos-e-descontos': ['Calculadora de preço e desconto comercial', 'Calcule o preço com desconto, confira a margem bruta e identifique quando a condição exige aprovação comercial.', 'Compare o desconto solicitado com a política da sua empresa. Ao informar o custo, você também pode avaliar a margem da oferta.'],
  'consulta-cnpj': ['Consulta de CNPJ e cadastro de empresas', 'Consulte dados públicos de um CNPJ e confira o cadastro da empresa antes de iniciar uma prospecção.', 'Informe o CNPJ para consultar os dados públicos disponíveis e aproveitar o cadastro na qualificação de uma oportunidade.'],
  'qualificar-leads': ['Qualificador de leads e oportunidades', 'Avalie leads por aderência, urgência, acesso ao decisor e orçamento para priorizar a próxima conversa comercial.', 'Registre o que foi confirmado na conversa e use os critérios de qualificação para decidir a próxima ação.'],
  'limpar-planilha': ['Limpar e deduplicar planilha de contatos CSV', 'Prepare uma lista de contatos CSV para o CRM, revise duplicatas e exporte os registros limpos.', 'Carregue uma lista de contatos, revise os campos reconhecidos e exporte o arquivo preparado para importar no seu CRM.'],
  'follow-ups': ['Agenda de follow-up e oportunidades comerciais', 'Organize próximos contatos, responsáveis e prazos de follow-up para identificar oportunidades sem retorno.', 'Registre a próxima ação de cada oportunidade e acompanhe os contatos que precisam de retorno.'],
  'notas-de-reuniao': ['Organizador de notas de reunião comercial', 'Transforme notas de reunião em decisões e ações com responsáveis e prazos. Use o modo local ou a IA Pro.', 'Cole suas notas e revise as decisões e ações extraídas antes de compartilhar com a equipe.'],
  'mensagens': ['Gerador de mensagens comerciais para e-mail e WhatsApp', 'Crie rascunhos de follow-up, envio de proposta ou convite para demonstração por e-mail e WhatsApp.', 'Escolha o canal e o objetivo, acrescente o contexto da conversa e revise o rascunho antes de enviar.'],
  'metas': ['Calculadora de meta de vendas e pipeline', 'Compare vendas realizadas, meta comercial e pipeline ponderado para acompanhar a projeção do período.', 'Use valores do mesmo período para estimar o ritmo necessário e comparar cenários de vendas.'],
  'materiais': ['Busca em materiais comerciais', 'Encontre palavras e trechos em arquivos comerciais locais ou na biblioteca da sua organização.', 'Selecione os arquivos ou a biblioteca da equipe e pesquise termos para localizar informações nos materiais.'],
  'links-rastreaveis': ['Criador de links rastreáveis com UTM', 'Crie links comerciais com parâmetros UTM e acompanhe cliques para comparar campanhas e materiais enviados.', 'Informe o destino e identifique a campanha para acompanhar os cliques no link criado.'],
  'comissoes': ['Simulador de comissão de vendas', 'Estime comissões sobre vendas elegíveis com taxas, meta e acelerador definidos pela sua política comercial.', 'Informe vendas, devoluções e as taxas do plano para estimar a comissão do período.'],
  'demonstracoes': ['Agendador de demonstração comercial', 'Prepare convites de demonstração em formato de calendário ou crie eventos em um calendário conectado.', 'Informe participantes, horário e pauta para gerar um convite ou consultar a disponibilidade de um calendário conectado.'],
  'pipeline-crm': ['Análise de pipeline de CRM comercial', 'Filtre oportunidades de um CSV ou CRM conectado e registre próximos passos na agenda do Kit.', 'Consulte negócios por etapa ou responsável e envie o acompanhamento escolhido à agenda de oportunidades.'],
  'documentos': ['Conversor de PDF e documentos online', 'Una e separe PDFs e converta documentos Word, texto e imagens no navegador. Confira os formatos disponíveis.', 'Escolha a operação e os arquivos compatíveis. A conversão ocorre no dispositivo e a fidelidade depende do formato.'],
  'auditoria-seo': ['Análise de SEO e desempenho de páginas', 'Analise uma URL com o Google PageSpeed Insights e veja pontuações, problemas técnicos e recomendações em português.', 'Informe a URL pública e escolha celular ou computador para revisar os achados do Lighthouse e priorizar melhorias.'],
  'duns': ['Consulta e solicitação de número D-U-N-S', 'Prepare os dados para consultar ou solicitar um D-U-N-S na Dun & Bradstreet. A emissão ocorre no portal oficial.', 'Confira os dados da empresa e siga para o portal oficial, onde a titularidade é verificada.'],
  'google-play': ['Auditoria de requisitos do Google Play', 'Revise requisitos de publicação no Google Play com uma varredura do repositório e prepare a declaração de dados.', 'Autorize a leitura do repositório e revise os achados e os modelos de declaração antes de publicar.'],
};

export function getToolSeo(slug) {
  const entry=toolSeo[slug];
  if(!entry) throw new Error('Missing SEO content for '+slug);
  return {title:entry[0],description:entry[1],guidance:entry[2]};
}

export const relatedTools = {
  'precos-e-descontos':['comissoes','metas','mensagens'],
  'consulta-cnpj':['qualificar-leads','follow-ups','duns'],
  'qualificar-leads':['consulta-cnpj','follow-ups','pipeline-crm'],
  'limpar-planilha':['pipeline-crm','qualificar-leads','consulta-cnpj'],
  'follow-ups':['qualificar-leads','notas-de-reuniao','pipeline-crm'],
  'notas-de-reuniao':['follow-ups','mensagens','demonstracoes'],
  'mensagens':['notas-de-reuniao','follow-ups','demonstracoes'],
  'metas':['comissoes','pipeline-crm','precos-e-descontos'],
  'materiais':['mensagens','documentos','follow-ups'],
  'links-rastreaveis':['auditoria-seo','materiais','mensagens'],
  'comissoes':['metas','precos-e-descontos','pipeline-crm'],
  'demonstracoes':['follow-ups','notas-de-reuniao','mensagens'],
  'pipeline-crm':['qualificar-leads','follow-ups','limpar-planilha'],
  'documentos':['materiais','google-play','mensagens'],
  'auditoria-seo':['links-rastreaveis','google-play','materiais'],
  'duns':['consulta-cnpj','google-play','qualificar-leads'],
  'google-play':['duns','auditoria-seo','documentos'],
};
