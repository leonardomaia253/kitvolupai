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
      item.append(element('b', '', `${label}: ${value}`), element('small', '', metric.category ? `Dados reais · ${metric.category}` : 'Dados reais do Chrome'));
      wrap.append(item);
    }
    return wrap.childElementCount ? wrap : null;
  }

  function renderIssues(categories) {
    const fragments = [];
    for (const category of categories) {
      const details = element('details', 'seo-category');
      details.open = category.id === 'seo';
      const failed = category.issues || [];
      const summary = element('summary', '', `${category.title}: ${failed.length ? `${failed.length} itens para revisar` : 'sem falhas detectadas'}`);
      details.append(summary);
      if (!failed.length) {
        details.append(element('p', 'tool-help', 'O Lighthouse não encontrou auditorias reprovadas nesta categoria. Isso não garante cobertura de todos os fatores de busca.'));
      }
      for (const issue of failed) {
        const article = element('article', 'seo-issue');
        article.append(element('h4', '', issue.title));
        const badgeText = issue.mode === 'manual' || issue.score === null ? 'Revisão manual' : issue.score === 0 ? 'Precisa corrigir' : 'Oportunidade';
        const badge = element('span', `seo-chip ${issue.score === 0 ? 'is-fail' : ''}`, badgeText);
        const meta = element('div', 'seo-issue-meta');
        meta.append(badge);
        if (issue.displayValue) meta.append(element('span', 'seo-chip', issue.displayValue));
        article.append(meta);
        if (issue.description) article.append(element('p', '', issue.description.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1 ($2)').slice(0, 900)));
        if (issue.helpUrl) {
          try {
            const help = new URL(issue.helpUrl);
            if (help.protocol === 'https:') { const link = element('a', '', 'Como corrigir'); link.href = help.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; article.append(link); }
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
    heading.append(target, element('p', 'tool-help', `Estratégia ${data.strategy === 'mobile' ? 'celular' : 'computador'} · medição em laboratório com Lighthouse. Os resultados podem variar entre execuções.`));
    report.append(heading, renderScores(data.categories || []));
    const fieldData = renderFieldData(data.fieldData);
    const originData = renderFieldData(data.originFieldData);
    if (fieldData) { report.append(element('h3', '', 'Experiência real de usuários Chrome')); report.append(fieldData); }
    else report.append(element('p', 'tool-help', 'O Google não encontrou amostra suficiente de dados reais de usuários para esta URL. A auditoria de laboratório continua válida.'));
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
