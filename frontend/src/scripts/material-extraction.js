import { readValidatedDocx } from './docx-guard.js';
// Extract only searchable text. Original files stay unchanged for downloads.
window.kitExtractMaterial = async function extractMaterial(file) {
  const extension = file.name.toLowerCase().split('.').pop();
  if (['txt', 'md', 'csv'].includes(extension)) {
    return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  }
  if (extension === 'docx') {
    const mammoth = (await import('mammoth/mammoth.browser.js')).default;
    return (await mammoth.extractRawText({ arrayBuffer: await readValidatedDocx(file) })).value.slice(0, 200000);
  }
  if (extension === 'pdf') {
    const [pdfjs, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false });
    try {
      const pdf = await task.promise;
      if (pdf.numPages > 200) throw new Error('PDFs podem ter até 200 páginas.');
      let text = '';
      for (let index = 1; index <= pdf.numPages && text.length < 200000; index++) {
        const page = await pdf.getPage(index);
        const content = await page.getTextContent();
        text += content.items.filter(item => typeof item.str === 'string').map(item => item.str).join(' ') + '\n';
        page.cleanup();
      }
      return text.slice(0, 200000);
    } finally { await task.destroy(); }
  }
  throw new Error('Formato não suportado. Use TXT, Markdown, CSV, PDF ou DOCX.');
};
window.dispatchEvent(new Event('kit:material-extraction-ready'));
