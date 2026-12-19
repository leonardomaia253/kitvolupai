const slug = document.body.dataset.toolSlug;
const loaders = {
  documentos: () => import('./document-tools.js'),
  materiais: () => import('./material-extraction.js'),
  'auditoria-seo': () => import('./seo-analysis.js'),
};

if (Object.hasOwn(loaders, slug)) {
  loaders[slug]().catch(() => {
    const notice = document.createElement('p');
    notice.setAttribute('role', 'alert');
    notice.textContent = 'Não foi possível carregar esta ferramenta. Atualize a página e tente novamente.';
    document.querySelector('.tools-wrap')?.prepend(notice);
  });
}
