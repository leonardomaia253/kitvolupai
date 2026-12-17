const $ = (id) => document.getElementById(id);
const runButton = $('seo-run');
if (runButton) {
  const urlInput = $('seo-url');
  const strategyInput = $('seo-strategy');
  const status = $('seo-status');
  const report = $('seo-report');
  const clearButton = $('seo-clear');

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle('is-error', isError);
  }

  function showFreeLimit(data) {
    status.replaceChildren(document.createTextNode(data.error || 'Você atingiu a cota gratuita.'));
    status.classList.add('is-error');
    if (data.upgradeRequired) {
      const link = document.createElement('a');
      link.href = data.planUrl === '/conta/' ? '/conta/' : '/conta/';
      link.className = 'seo-upgrade-link';
      link.textContent = 'Ver plano Pro';
      status.append(document.createTextNode(' '), link);
    }
  }

  function publicUrl(value) {
    let url;
    try { url = new URL(value.trim()); } catch { throw new Error('Informe um endereço completo, como https://exemplo.com/pagina.'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port || url.hostname.includes(':')) throw new Error('Use uma URL pública HTTP ou HTTPS sem login embutido nem porta personalizada.');
    if (!url.hostname.includes('.') || /^[\d.]+$/.test(url.hostname) || /\.(?:localhost|local|internal|test|invalid|example)$/i.test(url.hostname)) throw new Error('Informe o endereço público de uma página que possa ser acessada pelo Google.');
    url.hash = '';
    return url;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function scoreGrade(score) {
    if (score >= 90) return 'good';
    if (score >= 50) return 'mid';
    return 'low';
  }

  function renderScores(categories) {
    const grid = element('div', 'seo-score-grid');
    const order = ['seo', 'performance', 'accessibility', 'best-practices'];
    const titles = { seo: 'SEO técnico', performance: 'Desempenho', accessibility: 'Acessibilidade', 'best-practices': 'Boas práticas' };
    for (const id of order) {
      const item = categories.find((category) => category.id === id);
      if (!item) continue;
      const card = element('article', 'seo-score');
      if (Number.isFinite(item.score)) card.dataset.grade = scoreGrade(item.score);
      card.append(element('span', '', titles[id] || item.title), element('strong', '', item.score === null ? 'N/D' : `${item.score}`), element('small', '', item.score === null ? 'Sem pontuação disponível' : 'de 100 pontos'));
      grid.append(card);
    }
    return grid;
  }

  function renderFieldData(metrics) {
    if (!metrics || typeof metrics !== 'object') return null;
    const labels = {
      LARGEST_CONTENTFUL_PAINT_MS: 'LCP', INTERACTION_TO_NEXT_PAINT: 'INP', CUMULATIVE_LAYOUT_SHIFT_SCORE: 'CLS',
      FIRST_CONTENTFUL_PAINT_MS: 'FCP', FIRST_INPUT_DELAY_MS: 'FID', EXPERIMENTAL_TIME_TO_FIRST_BYTE: 'TTFB',
    };
    const wrap = element('div', 'seo-field-data');
    for (const [key, label] of Object.entries(labels)) {
      const metric = metrics[key];
      if (!metric) continue;
      let value = Number(metric.percentile);
      if (!Number.isFinite(value)) continue;
      if (key.includes('_MS')) value = `${(value / 1000).toFixed(1)} s`;
      else if (key === 'CUMULATIVE_LAYOUT_SHIFT_SCORE') value = (value / 100).toFixed(2);
      else value = `${value} ms`;
      const item = element('div', 'seo-field-item');
      const fullNames = { LCP: 'maior conteúdo visível', INP: 'resposta à interação', CLS: 'estabilidade visual', FCP: 'primeiro conteúdo visível', FID: 'atraso na primeira interação', TTFB: 'resposta inicial do servidor' };
      const quality = { FAST: 'bom', AVERAGE: 'precisa melhorar', SLOW: 'ruim' }[metric.category] || '';
      item.append(element('b', '', `${label} · ${fullNames[label]}: ${value}`), element('small', '', quality ? `Experiência real · ${quality}` : 'Dados reais de usuários do Chrome'));
      wrap.append(item);
    }
    return wrap.childElementCount ? wrap : null;
  }

  const categoryNames = { seo: 'SEO técnico', performance: 'Desempenho', accessibility: 'Acessibilidade', 'best-practices': 'Boas práticas' };
  const auditGuidance = {
    'largest-contentful-paint': ['Maior conteúdo visível (LCP)', 'Mede quanto tempo leva para o maior texto ou imagem aparecer. Um LCP alto faz a página parecer lenta.', ['Identifique no relatório do Lighthouse qual imagem ou bloco foi o elemento principal.', 'Reduza o peso dessa imagem e entregue-a no tamanho adequado para celular.', 'Evite carregamento tardio (lazy load) no elemento principal; pré-carregue-o se ele estiver no topo da página.', 'Revise também o tempo de resposta do servidor e os recursos que bloqueiam a primeira renderização.']],
    'speed-index': ['Velocidade de exibição do conteúdo', 'Mostra quanto tempo a página leva para preencher visualmente a tela.', ['Priorize o conteúdo que aparece primeiro e reduza scripts e estilos que bloqueiam a renderização.', 'Comprima imagens acima da dobra e carregue abaixo dela somente quando necessário.', 'Compare o resultado em uma conexão móvel lenta depois de cada alteração.']],
    'uses-long-cache-ttl': ['Cache de arquivos estáticos', 'Arquivos sem cache longo precisam ser baixados novamente em visitas futuras.', ['Configure Cache-Control com validade longa para arquivos versionados de CSS, JavaScript, fontes e imagens.', 'Use nomes com hash ou versão no arquivo para publicar atualizações sem servir cópias antigas.', 'Não aplique cache longo a HTML que muda com frequência.']],
    'uses-optimized-images': ['Imagens mais leves', 'Imagens grandes aumentam o tempo de carregamento e podem atrasar o conteúdo principal.', ['Converta fotografias para WebP ou AVIF mantendo qualidade visual.', 'Sirva dimensões responsivas com srcset e sizes para evitar baixar imagens maiores que a tela.', 'Remova metadados desnecessários e aplique compressão antes de publicar.']],
    'image-delivery-insight': ['Entrega de imagens', 'O Lighthouse encontrou imagens que podem ser entregues com menos dados ou mais cedo.', ['Redimensione cada imagem para o maior tamanho em que realmente aparece.', 'Use WebP ou AVIF e compressão adequada.', 'Não adie a imagem principal visível; carregue imagens fora da tela sob demanda.']],
    'inp-breakdown-insight': ['Resposta às interações (INP)', 'Mostra o que pode atrasar a resposta da página quando alguém toca ou clica.', ['Divida tarefas longas de JavaScript em partes menores.', 'Adie cálculos que não precisam acontecer durante o toque.', 'Reduza trabalho de renderização e atualizações desnecessárias após cada interação.']],
    'lcp-breakdown-insight': ['Etapas do maior conteúdo visível (LCP)', 'Separa o tempo gasto esperando a resposta, baixando o recurso e exibindo o elemento principal.', ['Veja qual etapa concentra o atraso no diagnóstico.', 'Se a espera do servidor for alta, reduza o tempo de resposta e redirecionamentos.', 'Se o download for lento, reduza o peso e priorize a imagem principal.', 'Se a renderização atrasar, remova bloqueios de CSS e JavaScript.']],
    'modern-http': ['Protocolo de rede moderno', 'A página ou alguns recursos não usam HTTP/2 ou HTTP/3, que permitem carregar vários recursos com mais eficiência.', ['Ative HTTP/2 ou HTTP/3 no host ou CDN.', 'Confira se o certificado TLS e a configuração do domínio permitem negociar esses protocolos.', 'Peça ao provedor de hospedagem para verificar os recursos que ainda são servidos por HTTP/1.1.']],
    'network-dependency-tree-insight': ['Cadeia de carregamento', 'Uma sequência de recursos dependentes pode atrasar a primeira tela.', ['Reduza redirecionamentos antes do documento principal.', 'Evite importar CSS que só então importa fontes ou outros estilos essenciais.', 'Adie scripts que não participam da primeira tela e pré-carregue apenas recursos críticos.']],
    'render-blocking-resources': ['Recursos que atrasam a primeira tela', 'CSS ou JavaScript precisa terminar antes que o navegador consiga exibir o conteúdo.', ['Remova CSS que não é usado nessa página e carregue o restante de forma eficiente.', 'Adie scripts não essenciais com defer ou carregamento sob demanda.', 'Mantenha inline somente o CSS pequeno necessário para a primeira tela.']],
    interactive: ['Tempo até a página ficar interativa', 'Estima quando a página termina de processar o trabalho que impede interações.', ['Reduza JavaScript enviado na primeira carga.', 'Carregue funcionalidades secundárias somente quando forem abertas.', 'Divida tarefas longas e evite trabalho intenso durante a inicialização.']],
    'unused-css-rules': ['CSS não utilizado', 'Há regras de estilo que a página baixa, mas não usa durante a análise.', ['Remova estilos de componentes ausentes nesta página.', 'Separe CSS por rota ou carregue estilos de recursos secundários sob demanda.', 'Revise bibliotecas visuais que incluem componentes não utilizados.']],
    'unused-javascript': ['JavaScript não utilizado', 'Parte do código baixado não foi necessária para esta página.', ['Divida o pacote por página e funcionalidade.', 'Carregue editores, chat e widgets apenas quando forem usados.', 'Remova dependências e código legado que não têm mais chamadas.']],
    'user-timings': ['Medições de etapas próprias', 'A página não expõe marcas de tempo para medir etapas importantes do uso.', ['Adicione marcas com performance.mark e performance.measure em ações relevantes.', 'Meça tarefas como busca, envio de formulário e carregamento do conteúdo principal.', 'Use essas medições para acompanhar regressões entre versões.']],
    'long-tasks': ['Tarefas longas no navegador', 'Uma tarefa longa pode bloquear toques, cliques e atualizações visuais.', ['Divida tarefas de JavaScript em partes menores.', 'Mova cálculos pesados para Web Workers quando fizer sentido.', 'Adie trabalho não essencial até depois da interação inicial.']],
    'non-composited-animations': ['Animações que podem travar', 'Algumas animações fazem o navegador recalcular o layout ou redesenhar a tela em cada quadro.', ['Prefira animar transform e opacity.', 'Evite animar propriedades que alteram layout, como width, height, top e left.', 'Reduza ou desative animações para pessoas que preferem movimento reduzido.']],
    'color-contrast': ['Contraste entre texto e fundo', 'Alguns textos têm pouco contraste e podem ficar difíceis de ler.', ['Aumente a diferença entre a cor do texto e a cor de fundo dos elementos apontados abaixo.', 'Como referência WCAG AA, use contraste de pelo menos 4,5:1 para texto comum e 3:1 para texto grande.', 'Não use apenas cor para comunicar estado; combine cor com texto, ícone ou forma.']],
    accesskeys: ['Teclas de atalho repetidas', 'Duas ou mais partes da página usam a mesma tecla de acesso.', ['Remova atalhos duplicados ou escolha uma tecla diferente para cada ação.', 'Confirme que os atalhos não conflitam com os do navegador ou leitor de tela.']],
    'aria-command-name': ['Botões e links sem nome acessível', 'Alguns comandos não têm um nome que leitores de tela possam anunciar.', ['Adicione texto visível ao controle sempre que possível.', 'Para controles apenas com ícone, forneça um nome acessível com aria-label.', 'Confira se o nome descreve a ação, como “Abrir busca”, e não apenas “ícone”.']],
    'aria-dialog-name': ['Janela sem título acessível', 'Uma janela de diálogo precisa informar sua finalidade a quem usa leitor de tela.', ['Associe o diálogo a um título visível usando aria-labelledby.', 'Se não houver título visível, use aria-label com um nome objetivo.', 'Mantenha o foco dentro da janela enquanto ela estiver aberta.']],
    'aria-input-field-name': ['Campo sem rótulo acessível', 'Alguns campos não têm um nome que explique o que deve ser preenchido.', ['Use um elemento label associado ao campo.', 'Para controles personalizados, forneça um nome acessível com aria-label ou aria-labelledby.', 'Não use placeholder como único rótulo.']],
    'aria-meter-name': ['Medidor sem nome acessível', 'O medidor não informa o que está medindo.', ['Adicione um rótulo visível e associe-o ao medidor.', 'Informe também o valor atual e os limites quando o componente for personalizado.']],
    'aria-progressbar-name': ['Barra de progresso sem nome', 'A barra não identifica qual tarefa está avançando.', ['Associe um texto como “Enviando arquivo” com aria-labelledby.', 'Atualize aria-valuenow e informe valores mínimo e máximo em barras personalizadas.']],
    'aria-required-children': ['Estrutura ARIA incompleta', 'Um componente usa um papel ARIA que exige elementos filhos específicos.', ['Use a estrutura de elementos exigida pelo papel ARIA.', 'Sempre que possível, substitua o componente personalizado por elementos HTML nativos.', 'Confira a hierarquia no inspetor de acessibilidade do navegador.']],
    'aria-required-parent': ['Elemento ARIA fora da hierarquia', 'Um elemento está fora do componente pai exigido pelo papel ARIA.', ['Coloque o elemento dentro do pai semântico requerido.', 'Revise a árvore de acessibilidade e evite adicionar papéis ARIA sem necessidade.']],
    'aria-text': ['Texto acessível contém controles interativos', 'Um grupo marcado como texto contém elementos que precisam continuar focáveis.', ['Remova role="text" do contêiner que inclui botões ou links.', 'Separe o texto comum dos controles interativos.']],
    'aria-toggle-field-name': ['Controle liga/desliga sem rótulo', 'O controle não informa qual configuração será ativada ou desativada.', ['Associe um rótulo visível ao controle.', 'Informe o estado atual por meio de um botão nativo ou aria-checked.']],
    'aria-tooltip-name': ['Dica sem nome acessível', 'A dica não tem texto que identifique sua função.', ['Dê à dica um nome acessível.', 'Associe a dica ao controle correspondente e permita acessá-la pelo teclado.']],
    'aria-treeitem-name': ['Item de árvore sem nome acessível', 'Um item de navegação em árvore não tem um rótulo anunciado por tecnologia assistiva.', ['Inclua texto visível no item ou associe um rótulo com aria-labelledby.', 'Mantenha os papéis tree, treeitem e group na hierarquia correta.']],
    bypass: ['Atalho para pular navegação', 'A página pode não oferecer um caminho rápido para chegar ao conteúdo principal.', ['Adicione um link “Pular para o conteúdo” no início da página.', 'Use main para marcar o conteúdo principal e faça o link levar até ele.']],
    'definition-list': ['Lista de definições mal estruturada', 'A lista contém elementos que não seguem a estrutura esperada de termos e descrições.', ['Use dl como contêiner, dt para cada termo e dd para sua descrição.', 'Mantenha cada termo associado à respectiva descrição.']],
    dlitem: ['Termo ou descrição fora da lista', 'Um item dt ou dd está fora de um elemento dl.', ['Agrupe os termos e descrições dentro de dl.', 'Use dt seguido de um ou mais dd correspondentes.']],
    'duplicate-id-aria': ['Identificadores ARIA repetidos', 'Mais de um elemento usa o mesmo identificador referenciado por ARIA.', ['Torne cada id único na página.', 'Atualize aria-labelledby, aria-describedby e demais referências para apontar ao elemento correto.']],
    'form-field-multiple-labels': ['Campo com mais de um rótulo', 'Um campo recebe rótulos duplicados, o que pode causar anúncios confusos.', ['Associe um único label principal ao campo.', 'Use aria-describedby para instruções adicionais em vez de outro label.']],
    'frame-title': ['Quadro incorporado sem título', 'Um frame ou iframe não explica seu conteúdo a quem usa leitor de tela.', ['Adicione um atributo title claro ao iframe.', 'Descreva o conteúdo incorporado, por exemplo “Mapa da loja”.']],
    'html-xml-lang-mismatch': ['Idioma da página inconsistente', 'O idioma indicado no documento não corresponde à configuração XML de idioma.', ['Mantenha lang e xml:lang com o mesmo idioma base.', 'Para português do Brasil, use pt-BR em ambos quando ambos forem necessários.']],
    'issues-panel': ['Avisos do navegador', 'O Chrome registrou avisos que podem apontar falhas de rede, segurança ou funcionamento.', ['Abra o painel Issues do Chrome DevTools e leia cada mensagem associada à página.', 'Corrija a causa indicada e repita a análise.']],
    'is-on-https': ['Redirecionamento para HTTPS', 'O Lighthouse recomenda garantir que a página sempre use uma conexão segura.', ['Configure o host para redirecionar HTTP para HTTPS.', 'Atualize links internos, canonical e recursos para usarem HTTPS.']],
    'coop-and-coep': ['Isolamento da página', 'Os cabeçalhos de isolamento da origem podem estar ausentes ou incompletos.', ['Avalie se a aplicação precisa de isolamento entre janelas.', 'Configure Cross-Origin-Opener-Policy e, quando necessário, Cross-Origin-Embedder-Policy sem bloquear integrações usadas pelo site.']],
    'clickjacking-mitigation': ['Proteção contra incorporação indevida', 'A página pode ser exibida dentro de outro site sem uma política que controle essa incorporação.', ['Configure Content-Security-Policy com frame-ancestors para origens autorizadas.', 'Use X-Frame-Options quando compatível com a necessidade do site.']],
    'js-libraries': ['Bibliotecas JavaScript detectadas', 'O relatório identificou bibliotecas carregadas na página; isso é informativo e não significa, por si só, uma falha.', ['Confirme se cada biblioteca ainda é necessária e está atualizada.', 'Remova dependências não utilizadas e acompanhe avisos de segurança.']],
    'source-maps': ['Mapas de código ausentes', 'Sem source maps, fica mais difícil investigar erros no JavaScript publicado.', ['Gere mapas de código durante o build e restrinja o acesso se eles revelarem detalhes internos.', 'Não publique segredos ou dados sensíveis nos mapas.']],
    'structured-data': ['Dados estruturados', 'O Lighthouse recomenda verificar os dados estruturados da página.', ['Valide o JSON-LD com o teste de resultados avançados do Google.', 'Confira se os campos descrevem conteúdo realmente visível na página e seguem o tipo de marcação escolhido.']],
  };

  function guidanceFor(issue, category) {
    const guidance = auditGuidance[issue.id];
    if (guidance) return { title: guidance[0], meaning: guidance[1], steps: guidance[2] };
    const titleKey = String(issue.title || '').toLowerCase();
    if (titleKey.includes('background and foreground colors')) return { title: 'Contraste entre texto e fundo', meaning: 'Alguns textos têm pouco contraste e podem ficar difíceis de ler.', steps: auditGuidance['color-contrast'][2] };
    return {
      title: category.id === 'accessibility' ? 'Verificação de acessibilidade' : category.id === 'performance' ? 'Oportunidade de desempenho' : category.id === 'seo' ? 'Verificação de SEO técnico' : 'Verificação técnica',
      meaning: 'O Lighthouse encontrou uma verificação desta categoria que merece atenção; a orientação abaixo ajuda a localizar e avaliar o problema.',
      steps: category.id === 'accessibility' ? ['Revise o elemento apontado e teste o fluxo com teclado e leitor de tela.', 'Prefira elementos HTML nativos e rótulos visíveis.', 'Repita a auditoria depois do ajuste.'] : ['Abra a documentação técnica do Lighthouse para este item.', 'Revise o recurso apontado e aplique a mudança no código ou na configuração do site.', 'Repita a análise para confirmar o efeito.'],
    };
  }

  function metricDisplay(value) {
    if (!value) return '';
    return value.replace(/^Est(?:imated)? savings of /i, 'Economia estimada: ').replace(/^Savings of /i, 'Economia estimada: ');
  }

  function renderExamples(issue) {
    const examples = (issue.examples || []).filter((item) => item.selector || item.snippet).slice(0, 4);
    if (!examples.length) return null;
    const section = element('div', 'seo-examples');
    section.append(element('strong', '', 'Onde revisar no site'));
    for (const example of examples) {
      const line = element('div', 'seo-example');
      if (example.selector) line.append(element('code', '', example.selector));
      if (example.snippet) line.append(element('code', 'seo-snippet', example.snippet));
      section.append(line);
    }
    return section;
  }

  function renderActionPlan(categories) {
    const candidates = categories.flatMap((category) => (category.issues || []).map((issue) => ({ category, issue })))
      .filter(({ issue }) => issue.score === 0)
      .sort((a, b) => (b.issue.weight || 0) - (a.issue.weight || 0)).slice(0, 3);
    const section = element('section', 'seo-action-plan');
    section.append(element('h3', '', candidates.length ? 'Por onde começar' : 'Resumo da análise'));
    if (!candidates.length) {
      section.append(element('p', '', 'Não há falhas automáticas com pontuação zero. Revise os itens marcados para verificação manual antes de considerar a auditoria concluída.'));
      return section;
    }
    const list = element('ol', 'seo-action-list');
    for (const { category, issue } of candidates) {
      const guidance = guidanceFor(issue, category);
      const item = element('li', '');
      item.append(element('strong', '', guidance.title), element('p', '', guidance.steps[0]));
      list.append(item);
    }
    section.append(list);
    return section;
  }

  function renderIssues(categories) {
    const fragments = [];
    for (const category of categories) {
      const details = element('details', 'seo-category');
      details.open = category.id === 'accessibility';
      const failed = category.issues || [];
      const label = categoryNames[category.id] || 'Outras verificações';
      const total = category.reviewCount ?? failed.length;
      const count = total ? `${total} ${total === 1 ? 'item para revisar' : 'itens para revisar'}` : 'sem apontamentos automáticos';
      details.append(element('summary', '', `${label} · ${count}`));
      if (category.reviewCount > failed.length) details.append(element('p', 'tool-help', `Exibindo ${failed.length} de ${category.reviewCount} verificações, priorizadas pelo peso no Lighthouse.`));
      if (category.unavailableCount) details.append(element('p', 'tool-help', `${category.unavailableCount} verificação(ões) não puderam ser executadas pelo Lighthouse.`));
      if (!failed.length) details.append(element('p', 'tool-help', 'O Lighthouse não encontrou apontamentos automáticos nesta categoria. Isso não garante cobertura de todos os fatores de busca ou acessibilidade.'));
      for (const issue of failed) {
        const article = element('article', 'seo-issue');
        const guidance = guidanceFor(issue, category);
        article.append(element('h4', '', guidance.title));
        const badgeText = issue.mode === 'manual' || issue.score === null ? 'Verificar manualmente' : issue.score === 0 ? 'Requer ajuste' : 'Melhoria recomendada';
        const meta = element('div', 'seo-issue-meta');
        meta.append(element('span', `seo-chip ${issue.score === 0 ? 'is-fail' : ''}`, badgeText));
        const display = metricDisplay(issue.displayValue);
        if (display) meta.append(element('span', 'seo-chip', display));
        article.append(meta, element('p', 'seo-meaning', guidance.meaning));
        const actions = element('ul', 'seo-next-steps');
        guidance.steps.forEach((step) => actions.append(element('li', '', step)));
        article.append(actions);
        const examples = renderExamples(issue);
        if (examples) article.append(examples);
        if (issue.helpUrl) {
          try {
            const help = new URL(issue.helpUrl);
            if (help.protocol === 'https:') { const link = element('a', 'seo-help-link', 'Consultar documentação técnica'); link.href = help.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; article.append(link); }
          } catch { /* Ignore malformed provider links. */ }
        }
        details.append(article);
      }
      fragments.push(details);
    }
    return fragments;
  }

  function render(data) {
    report.replaceChildren();
    const heading = element('header', 'seo-report-head');
    heading.append(element('h2', '', 'Diagnóstico da página'));
    let finalUrl = data.requestedUrl;
    try { const candidate = new URL(data.finalUrl || data.requestedUrl); if (['http:', 'https:'].includes(candidate.protocol)) finalUrl = candidate.href; } catch { /* Keep the already validated requested URL. */ }
    const target = element('a', '', finalUrl);
    target.href = finalUrl;
    target.target = '_blank'; target.rel = 'noopener noreferrer';
    heading.append(target, element('p', 'tool-help', `Teste de laboratório para ${data.strategy === 'mobile' ? 'celular' : 'computador'}. A nota representa esta execução e pode variar conforme rede, servidor e estado da página.`));
    report.append(heading, renderScores(data.categories || []), renderActionPlan(data.categories || []));
    const fieldData = renderFieldData(data.fieldData);
    const originData = renderFieldData(data.originFieldData);
    if (fieldData) { report.append(element('h3', '', 'Experiência real de usuários Chrome')); report.append(fieldData); }
    else report.append(element('p', 'tool-help seo-field-empty', 'Sem amostra de uso real do Chrome para esta página. As notas acima vêm de uma simulação de laboratório e continuam disponíveis.'));
    if (originData) { report.append(element('h3', '', 'Dados reais para a origem')); report.append(originData); }
    for (const details of renderIssues(data.categories || [])) report.append(details);
    const footnote = element('p', 'tool-help', 'Esta análise cobre somente a URL informada. Ela não mede posições de busca, backlinks, volume de palavras-chave nem indexação no Search Console.');
    report.append(footnote);
    report.hidden = false;
    setStatus(data.fetchTime ? `Relatório recebido · medido em ${new Date(data.fetchTime).toLocaleString('pt-BR')}.` : 'Relatório recebido.');
  }

  runButton.addEventListener('click', async () => {
    let target;
    try { target = publicUrl(urlInput.value); }
    catch (error) { report.hidden = true; setStatus(error.message, true); urlInput.focus(); return; }
    runButton.disabled = true;
    runButton.textContent = 'Consultando PageSpeed Insights…';
    $('seo-clear').disabled = true;
    report.hidden = true;
    report.replaceChildren();
    setStatus('O Google está abrindo a página e executando as auditorias. Isso pode levar até 45 segundos.');
    try {
      const endpoint = new URL('/api/seo/pagespeed', location.origin);
      endpoint.searchParams.set('url', target.href);
      endpoint.searchParams.set('strategy', strategyInput.value);
      const response = await fetch(endpoint, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      const data = await response.json().catch(() => ({}));
      if (response.status === 429 && data.code === 'rate_limited') { showFreeLimit(data); return; }
      if (data.code === 'provider_rate_limited') {
        setStatus(data.error || 'O Google PageSpeed está limitando análises temporariamente. Tente novamente mais tarde.', true);
        return;
      }
      if (!response.ok) throw new Error(data.error || 'Não foi possível analisar esta página agora.');
      render(data);
    } catch (error) {
      setStatus(error.message || 'A análise falhou. Tente novamente em instantes.', true);
    } finally {
      runButton.disabled = false;
      runButton.textContent = 'Analisar página';
      $('seo-clear').disabled = false;
    }
  });

  clearButton.addEventListener('click', () => {
    urlInput.value = '';
    report.replaceChildren(); report.hidden = true;
    setStatus('Gratuito: 3 análises por hora e 10 por dia neste navegador. Com assinatura Pro ativa e organização selecionada: até 10 por hora e 30 por dia neste navegador. Use uma URL pública acessível sem login.');
    urlInput.focus();
  });
}
