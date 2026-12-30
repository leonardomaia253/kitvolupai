import { readValidatedDocx } from './docx-guard.js';
import { extractRtfText } from './rtf-text.js';
const $ = (id) => document.getElementById(id);
const operation = $('doc-operation');
if (operation) {
  const fileInput = $('doc-files');
  const rangeField = $('doc-range-field');
  const rangeInput = $('doc-ranges');
  const fileList = $('doc-file-list');
  const usageStatus = $('doc-usage');
  const result = $('doc-result');
  const downloadRow = $('doc-download-row');
  const downloadButton = $('doc-download');
  const printButton = $('doc-print');
  const runButton = $('doc-run');
  const shareOcrButton = document.createElement('button');
  shareOcrButton.type = 'button';
  shareOcrButton.className = 'tool-button secondary';
  shareOcrButton.textContent = 'Compartilhar texto OCR na biblioteca';
  shareOcrButton.hidden = true;
  downloadRow.append(shareOcrButton);
  shareOcrButton.addEventListener('click', async () => {
    const organizationId = storageOrganization();
    if (!organizationId || !readyOutput?.ocrText) return;
    if (readyOutput.blob.size > 5 * 1024 * 1024) {
      showError('A biblioteca aceita até 5 MB por arquivo. Divida os documentos e tente novamente.');
      return;
    }
    shareOcrButton.disabled = true;
    try {
      const body = new FormData();
      body.append('file', readyOutput.blob, readyOutput.name);
      const response = await fetch(`/api/materials?organizationId=${encodeURIComponent(organizationId)}`, {
        method: 'POST', credentials: 'same-origin', body,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Não foi possível compartilhar o texto.');
      result.textContent = 'Texto OCR compartilhado como TXT pesquisável na biblioteca da organização.';
      shareOcrButton.hidden = true;
    } catch (error) {
      showError(error.message || 'Falha ao compartilhar. Confira a biblioteca antes de tentar novamente.');
      shareOcrButton.disabled = false;
    }
  });
  const freeLimit = 30;
  const monthKey = () => `kit:document-usage:${new Date().toISOString().slice(0, 7)}`;
  const localUsage = () => {
    try {
      const value = JSON.parse(localStorage.getItem(monthKey()) || '{"used":0}');
      const used = Number(value?.used);
      return Number.isSafeInteger(used) && used >= 0 ? used : 0;
    } catch { return 0; }
  };
  const selectedFiles = [];
  const MAX_FILE_BYTES = 25 * 1024 * 1024;
  const MAX_TOTAL_BYTES = 50 * 1024 * 1024;
  const MAX_PDF_PAGES = 200;
  const MAX_RENDER_PAGES = 40;
  const MAX_OCR_PAGES = 40;
  const MAX_IMAGE_PIXELS = 25_000_000;
  let readyOutput = null;
  let pendingOutput = null;
  let objectUrl = '';
  let running = false;
  let pendingUsageKey = '';
  const discardPending = document.createElement('button');
  discardPending.type = 'button';
  discardPending.className = 'tool-button secondary';
  discardPending.textContent = 'Descartar resultado pendente';
  discardPending.hidden = true;
  runButton.insertAdjacentElement('afterend', discardPending);
  discardPending.addEventListener('click', () => {
    if (running || !pendingOutput) return;
    resetOutput();
    clearResult();
    result.textContent = 'Resultado descartado. Se a confirmação anterior chegou ao servidor, o uso pode ter sido contabilizado.';
    runButton.textContent = 'Processar arquivo';
    discardPending.hidden = true;
    refreshQuota().catch(() => {});
  });

  function storageOrganization() {
    try { return sessionStorage.getItem('kit:active-organization') || ''; } catch { return ''; }
  }

  function resetOutput() {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = '';
    readyOutput = null;
    pendingOutput = null;
    pendingUsageKey = '';
    discardPending.hidden = true;
    downloadRow.hidden = true;
    shareOcrButton.hidden = true;
    shareOcrButton.disabled = false;
    printButton.hidden = true;
    downloadButton.textContent = 'Baixar resultado';
  }

  function clearResult() {
    result.replaceChildren();
    result.className = 'tool-result';
  }

  function showError(message) {
    result.className = 'tool-result is-error';
    result.textContent = message;
  }

  function showUpgrade(message) {
    result.className = 'tool-result is-error';
    result.replaceChildren();
    const note = document.createElement('p');
    note.className = 'document-output-note';
    note.textContent = message;
    const link = document.createElement('a');
    link.className = 'document-quota-link';
    link.href = '/planos/';
    link.textContent = 'Ver plano Pro e uso da organização';
    result.append(note, link);
  }

  function currentMonthUsage() {
    return { tier: 'free', used: localUsage(), limit: freeLimit, remaining: Math.max(0, freeLimit - localUsage()) };
  }

  async function fetchQuota() {
    const organizationId = storageOrganization();
    const response = await fetch(`/api/documents/usage${organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : ''}`, {
      credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Não foi possível validar o limite da organização. Entre novamente e tente de novo.');
    return payload;
  }

  function showQuota(quota) {
    const line = document.createElement('span');
    const label = quota.tier === 'pro' ? 'Pro' : 'gratuito';
    line.textContent = `Uso neste ciclo: ${quota.used} de ${quota.limit} unidades do plano ${label}.`;
    usageStatus.replaceChildren(line);
    if (quota.tier === 'free') {
      const note = document.createElement('span');
      note.textContent = storageOrganization() ? ' A cota é compartilhada pela equipe. O Pro inclui até 1.000 unidades por ciclo.' : ' Sem espaço ativo, a cota gratuita é compartilhada pela rede.';
      usageStatus.append(note);
      if (storageOrganization()) {
        const link = document.createElement('a'); link.className = 'document-quota-link'; link.href = '/planos/'; link.textContent = ' Ver plano Pro'; usageStatus.append(link);
      }
    }
  }

  async function refreshQuota() {
    try {
      const quota = await fetchQuota();
      showQuota(quota);
      return quota;
    } catch (error) {
      usageStatus.textContent = error.message || 'Não foi possível conferir seu limite.';
      throw error;
    }
  }

  function basename(value) {
    return String(value || 'documento').replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'documento';
  }

  function formatBytes(value) {
    if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
    return `${(value / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  }

  function supportedTypes() {
    if (operation.value === 'ocr') return { accept: '.pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp', multiple: true };
    if (operation.value === 'docx-to-pdf' || operation.value.startsWith('docx-to-')) return { accept: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document', multiple: false };
    if (operation.value.startsWith('text-to-')) return { accept: '.txt,.md,.markdown,.html,.htm,.rtf,text/plain,text/markdown,text/html,application/rtf', multiple: false };
    if (operation.value === 'images-to-pdf') return { accept: '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp', multiple: true };
    if (operation.value === 'merge-pdf') return { accept: '.pdf,application/pdf', multiple: true };
    return { accept: '.pdf,application/pdf', multiple: false };
  }

  function updateOperation() {
    if (pendingOutput) { operation.value = pendingOutput.operation; showError('Confirme ou descarte a operação pendente antes de mudar a conversão.'); return; }
    const isSplit = operation.value === 'split-pdf';
    const isReorder = operation.value === 'reorder-pdf';
    const isRotate = operation.value === 'rotate-pdf';
    const languageField = $('doc-ocr-language-field');
    if (languageField) languageField.hidden = !['ocr', 'pdf-to-text', 'pdf-to-docx', 'pdf-to-html', 'pdf-to-markdown'].includes(operation.value);
    $('doc-order-field').hidden = !isReorder;
    $('doc-page-order').disabled = !isReorder;
    $('doc-page-order').required = isReorder;
    $('doc-rotation-field').hidden = !isRotate;
    $('doc-rotation').disabled = !isRotate;
    rangeField.hidden = !isSplit;
    rangeInput.disabled = !isSplit;
    rangeInput.required = isSplit;
    const accepted = supportedTypes();
    fileInput.accept = accepted.accept;
    fileInput.multiple = accepted.multiple;
    $('doc-drop').firstChild.textContent = operation.value === 'ocr' ? 'Selecionar PDFs ou imagens JPG, PNG e WEBP' : operation.value === 'images-to-pdf' ? 'Selecionar imagens JPG, PNG ou WEBP' : operation.value.startsWith('docx-to-') ? 'Selecionar documento Word (.docx)' : operation.value.startsWith('text-to-') ? 'Selecionar TXT, Markdown, HTML ou RTF' : 'Selecionar arquivo(s) PDF';
    if (selectedFiles.length) renderSelectedFiles();
    resetOutput();
    clearResult();
  }

  function renderSelectedFiles() {
    fileList.replaceChildren();
    fileList.hidden = selectedFiles.length === 0;
    selectedFiles.forEach((file, index) => {
      const row = document.createElement('div');
      row.className = 'document-file-row';
      const name = document.createElement('span');
      name.className = 'document-file-name';
      name.textContent = file.name;
      const size = document.createElement('span');
      size.className = 'document-file-size';
      size.textContent = formatBytes(file.size);
      row.append(name, size);
      if (selectedFiles.length > 1) {
        const controls = document.createElement('div');
        controls.className = 'document-file-order';
        const up = document.createElement('button');
        up.type = 'button'; up.textContent = '↑'; up.disabled = index === 0;
        up.setAttribute('aria-label', `Mover ${file.name} para cima`);
        up.addEventListener('click', () => moveFile(index, -1));
        const down = document.createElement('button');
        down.type = 'button'; down.textContent = '↓'; down.disabled = index === selectedFiles.length - 1;
        down.setAttribute('aria-label', `Mover ${file.name} para baixo`);
        down.addEventListener('click', () => moveFile(index, 1));
        const remove = document.createElement('button');
        remove.type = 'button'; remove.textContent = '×';
        remove.setAttribute('aria-label', `Remover ${file.name}`);
        remove.addEventListener('click', () => { selectedFiles.splice(index, 1); renderSelectedFiles(); });
        controls.append(up, down, remove);
        row.append(controls);
      } else {
        const remove = document.createElement('button');
        remove.type = 'button'; remove.className = 'text-button'; remove.textContent = 'Remover';
        remove.setAttribute('aria-label', `Remover ${file.name}`);
        remove.addEventListener('click', () => { selectedFiles.splice(index, 1); renderSelectedFiles(); });
        row.append(remove);
      }
      fileList.append(row);
    });
  }

  function moveFile(index, direction) {
    const next = index + direction;
    if (next < 0 || next >= selectedFiles.length) return;
    [selectedFiles[index], selectedFiles[next]] = [selectedFiles[next], selectedFiles[index]];
    renderSelectedFiles();
  }

  function validateSelection() {
    const selected = operation.value;
    const totalBytes = selectedFiles.reduce((sum, file) => sum + file.size, 0);
    if (!selectedFiles.length) throw new Error('Selecione os arquivos para continuar.');
    if (selectedFiles.some((file) => file.size <= 0 || file.size > MAX_FILE_BYTES)) throw new Error('Cada arquivo precisa ter conteúdo e no máximo 25 MB.');
    if (totalBytes > MAX_TOTAL_BYTES) throw new Error('O conjunto de arquivos pode ter no máximo 50 MB.');
    const expectsImages = selected === 'images-to-pdf';
    if (selected === 'ocr') {
      if (selectedFiles.length > 10 || selectedFiles.some(file => !/\.(?:pdf|jpe?g|png|webp)$/i.test(file.name))) throw new Error('Selecione até 10 PDFs ou imagens JPG, PNG e WEBP.');
    } else if (expectsImages) {
      if (selectedFiles.length > 20 || selectedFiles.some((file) => !/\.(?:jpe?g|png|webp)$/i.test(file.name))) throw new Error('Selecione de 1 a 20 imagens JPG, PNG ou WEBP.');
    } else if (selected === 'merge-pdf') {
      if (selectedFiles.length < 2 || selectedFiles.length > 15 || selectedFiles.some((file) => !/\.pdf$/i.test(file.name))) throw new Error('Para unir, selecione de 2 a 15 arquivos PDF.');
    } else {
      if (selectedFiles.length !== 1) throw new Error('Esta operação usa um arquivo por vez.');
      const extension = selectedFiles[0].name.split('.').pop().toLowerCase();
      const valid = selected.startsWith('docx-to-') ? extension === 'docx' : selected.startsWith('text-to-') ? ['txt', 'md', 'markdown', 'html', 'htm', 'rtf'].includes(extension) : extension === 'pdf';
      if (!valid) throw new Error(selected.startsWith('docx-to-') ? 'Selecione um documento .docx.' : selected.startsWith('text-to-') ? 'Selecione um arquivo .txt, .md, .html ou .rtf.' : 'Selecione um arquivo PDF.');
    }
    return totalBytes;
  }

  async function loadPdfLib() {
    const library = await import('pdf-lib');
    const PDFDocument = library.PDFDocument || library.default?.PDFDocument;
    if (!PDFDocument) throw new Error('Não foi possível carregar o editor de PDF.');
    return PDFDocument;
  }

  async function loadPdfJs() {
    const [pdfjs, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
  }

  async function openPdfJs(file) {
    const pdfjs = await loadPdfJs();
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw new Error('O arquivo não contém um PDF válido.');
    const loadingTask = pdfjs.getDocument({ data: bytes });
    try {
      const document = await loadingTask.promise;
      return { numPages: document.numPages, getPage: number => document.getPage(number), destroy: () => loadingTask.destroy() };
    } catch (error) {
      await loadingTask.destroy();
      throw error;
    }
  }

  function createOcrSession() {
    let worker;
    let count = 0;
    const language = $('doc-ocr-language')?.value || 'por';
    return {
      async recognize(image) {
        if (++count > MAX_OCR_PAGES) throw new Error('O OCR aceita até 40 páginas ou imagens por operação. Divida os arquivos e tente novamente.');
        if (!worker) {
          const { createWorker, OEM } = await import('tesseract.js');
          worker = await createWorker(['por', 'eng', 'por+eng'].includes(language) ? language : 'por', OEM.LSTM_ONLY, {
            workerPath: '/static/ocr/worker.min.js',
            corePath: '/static/ocr/core',
            langPath: '/static/ocr/lang',
            workerBlobURL: false,
            logger: message => {
              if (message.status === 'recognizing text') usageStatus.textContent = `Reconhecendo texto, página ou imagem ${count}: ${Math.round(message.progress * 100)}%.`;
              else usageStatus.textContent = 'Preparando o reconhecimento de texto no dispositivo…';
            },
            errorHandler: () => {},
          });
        }
        const { data } = await worker.recognize(image);
        return data.text.trim();
      },
      async close() { if (worker) await worker.terminate(); },
    };
  }

  async function recognizePdfPage(page, ocr) {
    const viewport = page.getViewport({ scale: 2 });
    if (viewport.width * viewport.height > MAX_IMAGE_PIXELS) throw new Error('Uma página tem resolução alta demais para OCR neste navegador.');
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    try {
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('Não foi possível preparar a página para OCR.');
      await page.render({ canvasContext: context, viewport }).promise;
      return await ocr.recognize(canvas);
    } finally { canvas.width = 0; canvas.height = 0; }
  }

  async function extractPdfText(file, maxPages = MAX_PDF_PAGES, forceOcr = false, session = null) {
    const pdf = await openPdfJs(file);
    if (pdf.numPages > maxPages) { await pdf.destroy(); throw new Error(`Esta operação aceita até ${maxPages} páginas por PDF.`); }
    const pages = [];
    const ocr = session || createOcrSession();
    try {
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        const content = await page.getTextContent();
        const lines = [];
        for (const item of content.items) {
          if (!('str' in item) || !item.str.trim()) continue;
          const x = item.transform?.[4] || 0;
          const y = item.transform?.[5] || 0;
          let line = lines.find((candidate) => Math.abs(candidate.y - y) < 2);
          if (!line) { line = { y, parts: [] }; lines.push(line); }
          line.parts.push({ x, text: item.str });
        }
        lines.sort((a, b) => b.y - a.y);
        const text = lines.map((line) => line.parts.sort((a, b) => a.x - b.x).map((part) => part.text).join('').trimEnd()).filter(Boolean).join('\n');
        pages.push(forceOcr || !text.trim() ? await recognizePdfPage(page, ocr) : text);
        page.cleanup();
      }
    } finally { await pdf.destroy(); if (!session) await ocr.close(); }
    return pages;
  }

  async function makeOcr() {
    const ocr = createOcrSession();
    const sections = [];
    let count = 0;
    try {
      for (const file of selectedFiles) {
        if (/\.pdf$/i.test(file.name)) {
          const pages = await extractPdfText(file, MAX_OCR_PAGES - count, true, ocr);
          count += pages.length;
          sections.push(...pages.map((text, index) => `--- ${file.name} · Página ${index + 1} ---\n${text}`));
        } else {
          const bitmap = await createImageBitmap(file).catch(() => { throw new Error(`Não foi possível abrir “${file.name}” como imagem.`); });
          try {
            if (bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) throw new Error('Uma imagem excede 25 megapixels.');
            const canvas = document.createElement('canvas');
            canvas.width = bitmap.width; canvas.height = bitmap.height;
            try {
              const context = canvas.getContext('2d', { alpha: false });
              if (!context) throw new Error('Não foi possível preparar a imagem.');
              context.drawImage(bitmap, 0, 0);
              sections.push(`--- ${file.name} ---\n${await ocr.recognize(canvas)}`);
              count++;
            } finally { canvas.width = 0; canvas.height = 0; }
          } finally { bitmap.close(); }
        }
      }
    } finally { await ocr.close(); }
    if (!sections.some(section => section.slice(section.indexOf('\n') + 1).trim())) throw new Error('Nenhum texto foi reconhecido. Confira a resolução e o idioma dos arquivos.');
    return { blob: new Blob(['\uFEFF', sections.join('\n\n')], { type: 'text/plain;charset=utf-8' }), name: selectedFiles.length === 1 ? `${basename(selectedFiles[0].name)}-ocr.txt` : 'lote-ocr.txt', pageCount: count, ocrText: true };
  }

  async function ensurePdfLibFile(file, PDFDocument) {
    const bytes = await file.arrayBuffer();
    if (new TextDecoder().decode(new Uint8Array(bytes, 0, Math.min(5, bytes.byteLength))) !== '%PDF-') throw new Error(`“${file.name}” não parece ser um PDF válido.`);
    try { return await PDFDocument.load(bytes); }
    catch { throw new Error(`Não foi possível abrir “${file.name}”. O arquivo pode estar protegido por senha, corrompido ou usar um recurso não compatível.`); }
  }

  async function makeMergedPdf(PDFDocument) {
    const output = await PDFDocument.create();
    let count = 0;
    for (const file of selectedFiles) {
      const source = await ensurePdfLibFile(file, PDFDocument);
      count += source.getPageCount();
      if (count > MAX_PDF_PAGES) throw new Error(`A união aceita até ${MAX_PDF_PAGES} páginas no total.`);
      for (const page of await output.copyPages(source, source.getPageIndices())) output.addPage(page);
    }
    return { blob: new Blob([await output.save()], { type: 'application/pdf' }), name: 'pdfs-unidos.pdf', pageCount: count };
  }

  function parseRanges(value, pageCount) {
    const chunks = value.split(',').map((part) => part.trim()).filter(Boolean);
    if (!chunks.length || chunks.length > 30) throw new Error('Informe de 1 a 30 intervalos, como 1-3, 5, 8-10.');
    const ranges = [];
    for (const chunk of chunks) {
      const match = chunk.match(/^(\d{1,4})(?:\s*-\s*(\d{1,4}))?$/);
      if (!match) throw new Error('Use números de páginas separados por vírgula e hífen: 1-3, 5, 8-10.');
      const start = Number(match[1]), end = Number(match[2] || match[1]);
      if (start < 1 || end < start || end > pageCount) throw new Error(`O intervalo ${chunk} não existe neste PDF (1 a ${pageCount}).`);
      if (ranges.some((range) => start <= range.end && end >= range.start)) throw new Error('Os intervalos não podem se sobrepor.');
      ranges.push({ start, end });
    }
    return ranges;
  }

  async function makeSplitZip(PDFDocument) {
    const source = await ensurePdfLibFile(selectedFiles[0], PDFDocument);
    const pageCount = source.getPageCount();
    if (!pageCount || pageCount > MAX_PDF_PAGES) throw new Error(`A separação aceita até ${MAX_PDF_PAGES} páginas.`);
    const ranges = parseRanges(rangeInput.value, pageCount);
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    let extractedPages = 0;
    for (const range of ranges) {
      const document = await PDFDocument.create();
      const pages = Array.from({ length: range.end - range.start + 1 }, (_, index) => range.start - 1 + index);
      extractedPages += pages.length;
      for (const page of await document.copyPages(source, pages)) document.addPage(page);
      zip.file(`${basename(selectedFiles[0].name)}-paginas-${range.start}-${range.end}.pdf`, await document.save());
    }
    return { blob: await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 4 } }), name: `${basename(selectedFiles[0].name)}-separado.zip`, pageCount: extractedPages };
  }

  async function editPdf(PDFDocument, rotate) {
    const source = await ensurePdfLibFile(selectedFiles[0], PDFDocument);
    const count = source.getPageCount();
    if (!count || count > MAX_PDF_PAGES) throw new Error(`Esta operação aceita até ${MAX_PDF_PAGES} páginas.`);
    let indices = source.getPageIndices();
    if (!rotate) {
      const parts = $('doc-page-order').value.split(',').map(value => value.trim());
      if (!parts.length || parts.length > MAX_PDF_PAGES || parts.some(value => !/^\d+$/.test(value) || +value < 1 || +value > count)) {
        throw new Error(`Informe até ${MAX_PDF_PAGES} números de página entre 1 e ${count}, separados por vírgulas.`);
      }
      indices = parts.map(value => Number(value) - 1);
    }
    const output = await PDFDocument.create();
    const library = rotate ? await import('pdf-lib') : null;
    for (const page of await output.copyPages(source, indices)) {
      if (rotate) page.setRotation(library.degrees((page.getRotation().angle + Number($('doc-rotation').value)) % 360));
      output.addPage(page);
    }
    return { blob: new Blob([await output.save()], { type: 'application/pdf' }), name: `${basename(selectedFiles[0].name)}-editado.pdf`, pageCount: indices.length };
  }

  async function makeImagesPdf(PDFDocument) {
    const output = await PDFDocument.create();
    for (let index = 0; index < selectedFiles.length; index++) {
      const file = selectedFiles[index];
      let bitmap;
      try { bitmap = await createImageBitmap(file); } catch { throw new Error(`Não foi possível abrir a imagem “${file.name}”. Use um JPG ou PNG válido.`); }
      const pixels = bitmap.width * bitmap.height;
      if (pixels > MAX_IMAGE_PIXELS) throw new Error(`“${file.name}” é grande demais. Limite: 25 megapixels por imagem.`);
      const bytes = await file.arrayBuffer();
      const extension = file.name.split('.').pop().toLowerCase();
      let embedded;
      try {
        if (extension === 'webp') {
          const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
          const context = canvas.getContext('2d'); if (!context) throw new Error('Este navegador não conseguiu preparar a imagem.'); context.drawImage(bitmap, 0, 0);
          const png = await new Promise((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Falha ao converter WEBP.')), 'image/png'));
          embedded = await output.embedPng(await png.arrayBuffer()); canvas.width = 0; canvas.height = 0;
        } else embedded = extension === 'png' ? await output.embedPng(bytes) : await output.embedJpg(bytes);
      }
      catch { bitmap.close(); throw new Error(`“${file.name}” não é uma imagem JPG, PNG ou WEBP válida.`); }
      bitmap.close();
      const width = 595.28, height = 841.89, scale = Math.min((width - 36) / embedded.width, (height - 36) / embedded.height, 1);
      const drawWidth = embedded.width * scale, drawHeight = embedded.height * scale;
      output.addPage([width, height]).drawImage(embedded, { x: (width - drawWidth) / 2, y: (height - drawHeight) / 2, width: drawWidth, height: drawHeight });
    }
    return { blob: new Blob([await output.save()], { type: 'application/pdf' }), name: 'imagens-em-pdf.pdf', pageCount: selectedFiles.length };
  }

  async function makePdfText(file) {
    const pages = await extractPdfText(file);
    const text = pages.map((value, index) => `--- Página ${index + 1} ---\n${value}`).join('\n\n');
    if (!text.replace(/--- Página \d+ ---/g, '').trim()) throw new Error('Nenhum texto foi reconhecido. Confira a qualidade do PDF e o idioma.');
    return { blob: new Blob(['\uFEFF', text], { type: 'text/plain;charset=utf-8' }), name: `${basename(file.name)}.txt`, pageCount: pages.length };
  }

  function htmlEscape(value) { return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]); }

  async function makePdfMarkup(file, format) {
    const pages = await extractPdfText(file);
    if (!pages.some((page) => page.trim())) throw new Error('Este PDF não contém texto selecionável. PDFs digitalizados precisam de OCR, que ainda não está disponível.');
    const content = format === 'html'
      ? `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${htmlEscape(basename(file.name))}</title></head><body><main>${pages.map((page, index) => `<section><h2>Página ${index + 1}</h2>${page.split('\n').map((line) => `<p>${htmlEscape(line)}</p>`).join('')}</section>`).join('\n')}</main></body></html>`
      : pages.map((page, index) => `## Página ${index + 1}\n\n${page}`).join('\n\n---\n\n');
    const mime = format === 'html' ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8';
    return { blob: new Blob(['\uFEFF', content], { type: mime }), name: `${basename(file.name)}.${format === 'html' ? 'html' : 'md'}`, pageCount: pages.length };
  }

  async function makePdfDocx(file) {
    const pages = await extractPdfText(file);
    if (!pages.some((page) => page.trim())) throw new Error('Nenhum texto foi reconhecido. Confira a qualidade do PDF e o idioma.');
    if (pages.reduce((total, page) => total + page.length, 0) > 1_000_000) throw new Error('O texto extraído é grande demais para gerar um DOCX nesta sessão do navegador.');
    const { Document, Packer, Paragraph, TextRun, PageBreak } = await import('docx');
    const paragraphs = [];
    pages.forEach((page, index) => {
      if (index) paragraphs.push(new Paragraph({ children: [new PageBreak()] }));
      const lines = page.split('\n');
      if (!lines.length || !lines.some((line) => line.trim())) paragraphs.push(new Paragraph(' '));
      for (const line of lines) paragraphs.push(new Paragraph({ children: [new TextRun(line || ' ')] }));
    });
    const document = new Document({ sections: [{ children: paragraphs }] });
    return { blob: await Packer.toBlob(document), name: `${basename(file.name)}.docx`, pageCount: pages.length };
  }

  async function makePdfImages(file) {
    const pdf = await openPdfJs(file);
    if (pdf.numPages > MAX_RENDER_PAGES) { await pdf.destroy(); throw new Error(`A conversão para imagens aceita até ${MAX_RENDER_PAGES} páginas por arquivo.`); }
    const pageCount = pdf.numPages;
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    try {
      for (let number = 1; number <= pdf.numPages; number++) {
        usageStatus.textContent = `Renderizando página ${number} de ${pdf.numPages}… O arquivo permanece no dispositivo.`;
        const page = await pdf.getPage(number);
        const viewport = page.getViewport({ scale: 1.35 });
        if (viewport.width * viewport.height > MAX_IMAGE_PIXELS) throw new Error('Uma página tem resolução alta demais para converter com segurança neste navegador.');
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('Este navegador não conseguiu iniciar o processamento de imagens.');
        await page.render({ canvasContext: context, viewport }).promise;
        const blob = await new Promise((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Não foi possível codificar uma página como PNG.')), 'image/png'));
        zip.file(`pagina-${String(number).padStart(3, '0')}.png`, blob);
        canvas.width = 0; canvas.height = 0; page.cleanup();
      }
    } finally { await pdf.destroy(); }
    return { blob: await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 2 } }), name: `${basename(file.name)}-paginas-png.zip`, pageCount };
  }

  async function makeDocxPdfText(file) {
    const mammoth = (await import('mammoth/mammoth.browser.js')).default;
    const { value } = await mammoth.convertToHtml({ arrayBuffer: await readValidatedDocx(file) });
    if (value.length > 40 * 1024 * 1024) throw new Error('O documento é grande demais para preparar a impressão nesta sessão.');
    const printHtml = safeMammothHtml(value, true);
    if (!printHtml.trim()) throw new Error('Não encontrei conteúdo neste DOCX. Confira o arquivo ou salve uma nova cópia no Word.');
    return { printHtml, printNote: 'A impressão preserva títulos, listas, tabelas e imagens compatíveis. Revise a paginação e a formatação antes de salvar.', name: `${basename(file.name)}.pdf`, blob: null };
  }

  function safeMammothHtml(value, includeImages = false) {
    const source = new DOMParser().parseFromString(value, 'text/html');
    const allowed = new Set(['P', 'BR', 'STRONG', 'EM', 'U', 'OL', 'UL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'BLOCKQUOTE', 'A', ...(includeImages ? ['IMG'] : [])]);
    function clean(node) {
      if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.nodeValue || '');
      if (node.nodeType === Node.ELEMENT_NODE && ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'SVG'].includes(node.tagName)) return document.createDocumentFragment();
      if (node.nodeType !== Node.ELEMENT_NODE || !allowed.has(node.tagName)) { const fragment = document.createDocumentFragment(); for (const child of node.childNodes) fragment.append(clean(child)); return fragment; }
      const element = document.createElement(node.tagName.toLowerCase());
      if (node.tagName === 'IMG') {
        const src = node.getAttribute('src') || '';
        if (!/^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(src)) return document.createDocumentFragment();
        element.src = src; element.alt = (node.getAttribute('alt') || '').slice(0, 300);
        return element;
      }
      if (['TD', 'TH'].includes(node.tagName)) for (const attribute of ['colspan', 'rowspan']) {
        const value = Number(node.getAttribute(attribute));
        if (Number.isInteger(value) && value > 1 && value <= 100) element.setAttribute(attribute, String(value));
      }
      if (node.tagName === 'A') { try { const url = new URL(node.getAttribute('href') || '', location.origin); if (['https:', 'mailto:'].includes(url.protocol)) element.href = url.href; } catch {} }
      for (const child of node.childNodes) element.append(clean(child));
      return element;
    }
    const wrapper = document.createElement('div'); for (const child of source.body.childNodes) wrapper.append(clean(child));
    return wrapper.innerHTML;
  }

  async function makeDocxFormat(file, format) {
    const arrayBuffer = await readValidatedDocx(file);
    const mammoth = (await import('mammoth/mammoth.browser.js')).default;
    if (format === 'text') {
      const { value } = await mammoth.extractRawText({ arrayBuffer });
      if (!value.trim()) throw new Error('Não encontrei texto neste DOCX. Confira o arquivo.');
      return { blob: new Blob(['\uFEFF', value], { type: 'text/plain;charset=utf-8' }), name: `${basename(file.name)}.txt`, pageCount: Math.max(1, value.split('\n\n').length) };
    }
    if (format === 'markdown') {
      const { value } = await mammoth.convertToMarkdown({ arrayBuffer });
      if (!value.trim()) throw new Error('Não encontrei conteúdo para converter neste DOCX.');
      return { blob: new Blob(['\uFEFF', value], { type: 'text/markdown;charset=utf-8' }), name: `${basename(file.name)}.md`, pageCount: Math.max(1, value.split('\n\n').length) };
    }
    const { value } = await mammoth.convertToHtml({ arrayBuffer });
    const content = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${htmlEscape(basename(file.name))}</title></head><body><main>${safeMammothHtml(value)}</main></body></html>`;
    return { blob: new Blob([content], { type: 'text/html;charset=utf-8' }), name: `${basename(file.name)}.html`, pageCount: 1 };
  }

  async function readTextSource(file) {
    const extension = file.name.split('.').pop().toLowerCase();
    let value = extension==='rtf' ? extractRtfText(new Uint8Array(await file.arrayBuffer())) : await file.text();
    if (extension === 'html' || extension === 'htm') {
      const parsed = new DOMParser().parseFromString(value, 'text/html');
      parsed.querySelectorAll('script,style,template,noscript,svg,iframe,object').forEach((node) => node.remove());
      value = parsed.body.innerText || parsed.body.textContent || '';
    }
    if (!value.trim()) throw new Error('O arquivo não contém texto para converter.');
    if (value.length > 1_000_000) throw new Error('O texto ultrapassa o limite de 1 milhão de caracteres.');
    return { value, extension };
  }

  async function makeTextFormat(file, format) {
    const { value, extension } = await readTextSource(file);
    if (format === 'pdf') return { printText: value, printNote: 'A impressão prepara texto simples. Use “Imprimir ou salvar como PDF” e revise a paginação antes de compartilhar.', name: `${basename(file.name)}.pdf`, blob: null, pageCount: Math.max(1, Math.ceil(value.length / 3000)) };
    const { Document, Packer, Paragraph, TextRun, HeadingLevel } = await import('docx');
    const paragraphs = value.split(/\r?\n/).map((line) => {
      const heading = extension === 'md' || extension === 'markdown' ? line.match(/^(#{1,6})\s+(.+)$/) : null;
      if (heading) return new Paragraph({ text: heading[2], heading: [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6][heading[1].length - 1] });
      const bullet = extension === 'md' || extension === 'markdown' ? line.match(/^\s*[-*+]\s+(.+)$/) : null;
      if (bullet) return new Paragraph({ text: bullet[1], bullet: { level: 0 } });
      return new Paragraph({ children: [new TextRun(line || ' ')] });
    });
    if (!paragraphs.length) paragraphs.push(new Paragraph(' '));
    const document = new Document({ sections: [{ children: paragraphs }] });
    return { blob: await Packer.toBlob(document), name: `${basename(file.name)}.docx`, pageCount: Math.max(1, paragraphs.length) };
  }

  async function makeOutput() {
    const selected = operation.value;
    if (selected === 'ocr') return makeOcr();
    if (selected === 'merge-pdf') return makeMergedPdf(await loadPdfLib());
    if (selected === 'split-pdf') return makeSplitZip(await loadPdfLib());
    if (selected === 'reorder-pdf' || selected === 'rotate-pdf') return editPdf(await loadPdfLib(), selected === 'rotate-pdf');
    if (selected === 'images-to-pdf') return makeImagesPdf(await loadPdfLib());
    if (selected === 'pdf-to-text') return makePdfText(selectedFiles[0]);
    if (selected === 'pdf-to-docx') return makePdfDocx(selectedFiles[0]);
    if (selected === 'pdf-to-html') return makePdfMarkup(selectedFiles[0], 'html');
    if (selected === 'pdf-to-markdown') return makePdfMarkup(selectedFiles[0], 'markdown');
    if (selected === 'pdf-to-images') return makePdfImages(selectedFiles[0]);
    if (selected === 'docx-to-pdf') return makeDocxPdfText(selectedFiles[0]);
    if (selected === 'docx-to-text') return makeDocxFormat(selectedFiles[0], 'text');
    if (selected === 'docx-to-html') return makeDocxFormat(selectedFiles[0], 'html');
    if (selected === 'docx-to-markdown') return makeDocxFormat(selectedFiles[0], 'markdown');
    if (selected === 'text-to-pdf') return makeTextFormat(selectedFiles[0], 'pdf');
    if (selected === 'text-to-docx') return makeTextFormat(selectedFiles[0], 'docx');
    throw new Error('Escolha uma operação compatível.');
  }

  function workloadUnits(bytes, pageCount = 0, fileCount = selectedFiles.length) {
    return Math.max(1, Math.ceil(bytes / (10 * 1024 * 1024)) + Math.ceil(pageCount / 50) + Math.ceil(fileCount / 10));
  }

  async function consumeUsage(workload, key) {
    const organizationId = storageOrganization();
      const response = await fetch('/api/documents/usage', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ ...(organizationId ? { organizationId } : {}), idempotencyKey: key, workload }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 402) return { quotaReached: true, data };
      if (!response.ok) throw new Error(data.error || 'Não foi possível confirmar o uso. Tente novamente para liberar o arquivo.');
      showQuota(data);
      return { quotaReached: false, data };
  }

  function setReady(output) {
    readyOutput = output;
    downloadButton.textContent = `Baixar ${output.name}`;
    downloadButton.hidden = !output.blob;
    downloadRow.hidden = false;
    shareOcrButton.hidden = !output.ocrText || !storageOrganization();
    window.kitOfferNext?.(downloadRow);
    printButton.hidden = !output.printText && !output.printHtml;
    result.className = 'tool-result';
    result.textContent = output.printText || output.printHtml
      ? `${output.printNote || 'Documento preparado para impressão.'} Abra a versão para imprimir e escolha “Salvar como PDF”.`
      : `${output.name} está pronto para baixar. O conteúdo foi processado no navegador.`;
    if (output.ocrText && storageOrganization()) result.append(' Ao compartilhar, apenas o TXT reconhecido será enviado à biblioteca da organização. Revise o conteúdo antes de compartilhar.');
  }

  async function finalizeOutput() {
    if (!pendingOutput) return;
    const usageResult = await consumeUsage(pendingOutput.workload, pendingOutput.key);
    if (usageResult.quotaReached) {
      showUpgrade(usageResult.data?.error || 'A cota gratuita desta organização terminou neste ciclo. Assine o Pro para continuar; nenhuma cobrança por operação é feita automaticamente.');
      return;
    }
    readyOutput = pendingOutput.output;
    pendingOutput = null;
    pendingUsageKey = '';
    setReady(readyOutput);
  }

  async function run() {
    if (running) return;
    running = true; runButton.disabled = true; runButton.textContent = pendingOutput ? 'Confirmando limite…' : 'Processando no navegador…';
    const controls = [operation, fileInput, rangeInput, $('doc-page-order'), $('doc-rotation'), $('doc-clear'), ...fileList.querySelectorAll('button')].filter(Boolean);
    const previousDisabled = controls.map(control => control.disabled);
    controls.forEach(control => { control.disabled = true; });
    discardPending.disabled = true;
    clearResult();
    if (!pendingOutput) resetOutput();
    try {
      if (pendingOutput) { await finalizeOutput(); return; }
      const bytes = validateSelection();
      const quota = await refreshQuota();
      const minimumUnits = workloadUnits(bytes);
      if (quota.remaining < minimumUnits) { showUpgrade('A cota gratuita deste ciclo não cobre o tamanho dos arquivos selecionados. Assine o Pro na conta da sua organização para continuar.'); return; }
      const output = await makeOutput();
      if (output.blob && output.blob.size > 100 * 1024 * 1024) throw new Error('O resultado excede 100 MB. Reduza o número de páginas ou arquivos e tente novamente.');
      const units = workloadUnits(bytes, output.pageCount || 0);
      if (quota.remaining < units) { showUpgrade('O tamanho e o número de páginas excedem o que resta da cota gratuita. Assine o Pro para concluir esta conversão.'); return; }
      if (!pendingUsageKey) pendingUsageKey = crypto.randomUUID();
      pendingOutput = { output, units, key: pendingUsageKey, operation: operation.value,
        workload: {bytes, pages:output.pageCount || 0, files:selectedFiles.length} };
      await finalizeOutput();
    } catch (error) {
      showError(error?.message || 'A operação falhou. Confira os arquivos e tente novamente.');
    } finally {
      controls.forEach((control, index) => { control.disabled = previousDisabled[index]; });
      running = false; runButton.disabled = false; runButton.textContent = pendingOutput ? 'Tentar confirmar e liberar' : 'Processar arquivo';
      discardPending.hidden = !pendingOutput;
      discardPending.disabled = false;
    }
  }

  function downloadReadyOutput() {
    if (!readyOutput?.blob) return;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(readyOutput.blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl; anchor.download = readyOutput.name; anchor.rel = 'noopener';
    document.body.append(anchor); anchor.click(); anchor.remove();
    window.setTimeout(() => { if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = ''; } }, 60_000);
  }

  function openPrintVersion() {
    if (!readyOutput?.printText && !readyOutput?.printHtml) return;
    const printWindow = window.open('about:blank', '_blank');
    if (!printWindow) { showError('O navegador bloqueou a nova aba. Permita pop-ups para este site e tente novamente.'); return; }
    const printDocument = printWindow.document;
    printDocument.open();
    printDocument.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Documento para PDF</title><link rel="stylesheet" href="/static/document-print.css?v=2"></head><body></body></html>');
    printDocument.close();
    const heading = printDocument.createElement('h1'); heading.textContent = readyOutput.name.replace(/\.pdf$/i, '');
    const copy = printDocument.createElement('p'); copy.className = 'document-print-note'; copy.textContent = 'Revise o conteúdo e use “Imprimir ou salvar como PDF”.';
    const text = printDocument.createElement('pre'); text.textContent = readyOutput.printText;
    const print = printDocument.createElement('button'); print.type = 'button'; print.textContent = 'Imprimir ou salvar como PDF';
    print.addEventListener('click', () => printWindow.print());
    if (readyOutput.printHtml) {
      const parsed = new DOMParser().parseFromString(readyOutput.printHtml, 'text/html');
      const content = printDocument.createElement('main'); content.className = 'document-print-content';
      for (const child of parsed.body.childNodes) content.append(printDocument.importNode(child, true));
      printDocument.body.append(copy, print, content);
    } else printDocument.body.append(heading, copy, print, text);
    printWindow.focus();
  }

  operation.addEventListener('change', updateOperation);
  function selectFiles() {
    if (pendingOutput) { fileInput.value = ''; showError('Confirme ou descarte a operação pendente antes de trocar os arquivos.'); return; }
    resetOutput(); clearResult();
    for (const file of fileInput.files || []) selectedFiles.push(file);
    fileInput.value = '';
    renderSelectedFiles();
  }
  fileInput.addEventListener('change', selectFiles);
  $('doc-clear').addEventListener('click', () => {
    if (pendingOutput) { showError('Confirme ou descarte a operação pendente antes de trocar de arquivos.'); return; }
    selectedFiles.splice(0); fileInput.value = ''; renderSelectedFiles(); resetOutput(); clearResult();
  });
  runButton.addEventListener('click', run);
  runButton.disabled = false;
  downloadButton.addEventListener('click', downloadReadyOutput);
  printButton.addEventListener('click', openPrintVersion);
  updateOperation();
  operation.disabled = false;
  // Preserve a selection made while the document editor module was loading.
  if (fileInput.files?.length) selectFiles();
  refreshQuota().catch(() => {});
}
