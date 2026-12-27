import { test, expect } from './fixtures.mjs';
import { PDFDocument } from 'pdf-lib';
import { Document, Packer, Paragraph, Table, TableRow, TableCell, HeadingLevel } from 'docx';
import catalog from '../frontend/src/data/catalog.json' with { type: 'json' };
import { readFile } from 'node:fs/promises';
import mammoth from 'mammoth';

async function openTool(page, cover) {
  await page.goto('/ferramentas/');
  const tool = catalog.find(item => item.image === cover);
  if (!tool) throw new Error('Ferramenta desconhecida: ' + cover);
  await page.locator(`.gc-card[data-tool-id="${tool.id}"]`).click();
  await expect(page.locator('body')).toHaveClass(/js-tools-ready/);
  await expect(page.locator('.tool-panel:not([hidden])')).toBeVisible();
}

async function completeSteps(page, values) {
  for (let i = 0; i < 12; i++) {
    for (const [selector, value] of Object.entries(values)) {
      const field = page.locator(selector);
      if (await field.isVisible()) {
        await expect(field).toBeEnabled({ timeout: 15000 });
        if (await field.evaluate(node => node.tagName === 'SELECT')) await field.selectOption(value);
        else await field.fill(value);
      }
    }
    const next = page.locator('.tool-panel:not([hidden]) .flow-next');
    if (!await next.isVisible()) return;
    await next.click();
  }
  throw new Error('Flow did not finish');
}

test('commission calculates net sales and accelerator', async ({ page }) => {
  await openTool(page, 'commission');
  await completeSteps(page, { '#c-sales': '12000', '#c-cancelled': '2000', '#c-goal': '8000', '#c-base': '5', '#c-bonus': '2' });
  await page.locator('#c-calc').click();
  await expect(page.locator('#c-result')).toContainText('540');
});

test('CSV import separates duplicate contacts', async ({ page }) => {
  await openTool(page, 'csv');
  await page.locator('#csv-file').setInputFiles({ name: 'contacts.csv', mimeType: 'text/csv', buffer: Buffer.from('Nome;Email\nAna;ana@example.com\nAna;ana@example.com\nBia;bia@example.com') });
  await expect(page.locator('#csv-result')).toContainText('1 duplicado separado');
  await expect(page.locator('#csv-result')).toContainText('2 contatos');
  await expect(page.locator('#csv-result')).toContainText('1 duplicado separado');
});

test('CSV export neutralizes invisible formula prefixes and rejects unidentified contacts',async({page})=>{
  await openTool(page,'csv');
  const data='Nome;Email;CNPJ\n\u200b=1+1;ana@example.com;12ABC345000167\nSem identificador;;\n';
  await page.locator('#csv-file').setInputFiles({name:'contacts.csv',mimeType:'text/csv',buffer:Buffer.from(data)});
  await expect(page.locator('#csv-result')).toContainText('1 contato no arquivo limpo');
  const pending=page.waitForEvent('download');
  await page.locator('#csv-download').click();
  const download=await pending, output=await readFile(await download.path(),'utf8');
  expect(output).toContain("'\u200b=1+1");
  expect(output).toContain('12ABC345000167');
  expect(output).not.toContain('Sem identificador');
});

test('CSV selection survives a slow quota catalog', async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/pricing/catalog', async route => {
    await gate;
    await route.continue();
  });
  await page.goto('/ferramentas/limpar-planilha/');
  await expect(page.locator('body')).toHaveClass(/js-tools-ready/);
  await page.locator('#csv-file').setInputFiles({
    name: 'contacts.csv', mimeType: 'text/csv', buffer: Buffer.from('Nome;Email\nAna;ana@example.com'),
  });
  release();
  await expect(page.locator('#csv-result')).toContainText('1 contato no arquivo limpo');
});

test('PDF merge produces a downloadable file', async ({ page }) => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const bytes = Buffer.from(await pdf.save());
  await openTool(page, 'documents');
  const file = { name: 'page.pdf', mimeType: 'application/pdf', buffer: bytes };
  await page.locator('#doc-files').setInputFiles([file, { ...file, name: 'second.pdf' }]);
  await completeSteps(page, {});
  await page.locator('#doc-run').click();
  await expect(page.locator('#doc-download')).toBeVisible({ timeout: 15000 });
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#doc-download').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
});

for (const operation of ['reorder-pdf', 'rotate-pdf']) {
  test(`PDF ${operation} preserves requested page geometry`, async ({ page }) => {
    const pdf = await PDFDocument.create();
    pdf.addPage([100, 200]); pdf.addPage([200, 300]); pdf.addPage([300, 400]);
    await openTool(page, 'documents');
    await page.locator('#doc-operation').selectOption(operation);
    await page.locator('#doc-files').setInputFiles({ name: 'source.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
    await completeSteps(page, operation === 'reorder-pdf' ? { '#doc-page-order': '3, 1' } : { '#doc-rotation': '90' });
    await page.locator('#doc-run').click();
    await expect(page.locator('#doc-download')).toBeVisible({ timeout: 15000 });
    const downloaded = page.waitForEvent('download');
    await page.locator('#doc-download').click();
    const stream = await (await downloaded).createReadStream();
    const chunks = []; for await (const chunk of stream) chunks.push(chunk);
    const result = await PDFDocument.load(Buffer.concat(chunks));
    if (operation === 'reorder-pdf') {
      expect(result.getPages().map(p => p.getWidth())).toEqual([300, 100]);
    } else {
      expect(result.getPageCount()).toBe(3);
      expect(result.getPages().map(p => p.getRotation().angle)).toEqual([90, 90, 90]);
    }
  });
}

test('calendar generates an ICS invitation', async ({ page }) => {
  await openTool(page, 'calendar');
  await completeSteps(page, { '#cal-client': 'Acme', '#cal-owner': 'Ana', '#cal-date': '2027-02-10T14:00', '#cal-duration': '30' });
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#cal-create').click();
  expect((await downloadPromise).suggestedFilename()).toBe('demonstracao.ics');
});

test('meeting notes create follow-up tasks once', async ({ page }) => {
  await openTool(page, 'meeting');
  await completeSteps(page, { '#m-client': 'Acme', '#m-notes': 'Ação: Enviar proposta | responsável: Ana\nDecisão: Revisar contrato' });
  await page.locator('#m-summarize').click();
  await expect(page.locator('#m-result')).toContainText('Enviar proposta');
  await page.locator('#m-create-tasks').click();
  await expect(page).toHaveURL(/\/ferramentas\/follow-ups\/$/);
  await expect(page.locator('#f-list')).toContainText('Enviar proposta');
});

test('message draft uses the supplied context', async ({ page }) => {
  await openTool(page, 'messages');
  await completeSteps(page, { '#msg-name': 'Ana', '#msg-company': 'Acme', '#msg-context': 'renovação do contrato', '#msg-cta': 'Podemos conversar amanhã?' });
  await page.locator('#msg-generate').click();
  await expect(page.locator('#msg-result')).toContainText('Ana');
  await expect(page.locator('#msg-result')).toContainText('renovação do contrato');
});

test('follow-up is saved and survives reload', async ({ page }) => {
  await openTool(page, 'followup');
  await completeSteps(page, { '#f-name': 'Ana', '#f-company': 'Acme', '#f-action': 'Enviar proposta', '#f-date': '2027-02-10', '#f-last-contact': '2027-02-09' });
  await page.locator('#f-add').click();
  await expect(page.locator('#f-list')).toContainText('Enviar proposta');
  await page.reload();
  await expect(page.locator('#f-list')).toContainText('Enviar proposta');
});

test('goal projection calculates weighted pipeline', async ({ page }) => {
  await openTool(page, 'goals');
  await expect(page.locator('#g-save')).toBeHidden();
  await expect(page.locator('#g-export')).toBeHidden();
  await completeSteps(page, { '#g-name': 'Equipe', '#g-goal': '10000', '#g-sold': '6000', '#g-pipe': '8000', '#g-conversion': '50', '#g-start': '2027-01-01', '#g-end': '2027-01-31' });
  await page.locator('#g-calc').click();
  await expect(page.locator('#g-result')).toContainText('60.0%');
  await expect(page.locator('#g-save')).toBeVisible();
  while (!await page.locator('#g-sold').isVisible()) await page.locator('.tool-panel:not([hidden]) .flow-prev').click();
  await completeSteps(page, { '#g-sold': '7000' });
  await expect(page.locator('#g-save')).toBeHidden();
  await expect(page.locator('#g-result')).toContainText('Dados alterados');
  await page.locator('#g-calc').click();
  await page.locator('#g-save').click();
  await expect(page.locator('#g-scenarios')).toContainText('Equipe');
  await expect(page.locator('#g-export')).toBeVisible();
  await expect(page.locator('#g-scenarios-title')).toContainText('neste navegador');
});

test('company lookup transfers the company to lead qualification', async ({ page }) => {
  await page.route('**/api/cnpj/*', route => route.fulfill({ json: { razao_social: 'Acme Ltda', nome_fantasia: 'Acme', descricao_situacao_cadastral: 'ATIVA', municipio: 'São Paulo', uf: 'SP' } }));
  await openTool(page, 'cnpj');
  await page.locator('#cnpj-input').fill('52.861.011/0001-60');
  await page.locator('#cnpj-search').click();
  await expect(page.locator('#cnpj-result')).toContainText('Acme');
  await page.locator('#cnpj-fill-lead').click();
  await expect(page).toHaveURL(/\/ferramentas\/qualificar-leads\/$/);
  await expect(page.locator('#l-company')).toHaveValue('Acme');
  await completeSteps(page, { '#l-name': 'Ana', '#l-need': 'Automatizar vendas', '#l-source': 'Prospecção da equipe', '#l-fit': '2', '#l-urgency': '2', '#l-decision': '2', '#l-budget': '2' });
  await page.locator('#l-score').click();
  await expect(page.locator('#l-result')).toContainText('100/100');
  await page.locator('#l-save').click();
  await expect(page).toHaveURL(/\/ferramentas\/follow-ups\/$/);
});

test('materials search returns matching local text', async ({ page }) => {
  await openTool(page, 'materials');
  await page.locator('#materials-files').setInputFiles({ name: 'case.txt', mimeType: 'text/plain', buffer: Buffer.from('Case de automação comercial e vendas.') });
  await completeSteps(page, { '#materials-query': 'automação' });
  await page.locator('#materials-search').click();
  await expect(page.locator('#materials-result')).toContainText('case.txt');
});

test('materials search extracts PDF and Word text', async ({ page }) => {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('Proposta Aurora comercial');
  const word = new Document({ sections: [{ children: [new Paragraph('Contrato Boreal comercial')] }] });
  await openTool(page, 'materials');
  await page.locator('#materials-files').setInputFiles([
    { name: 'aurora.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) },
    { name: 'boreal.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await Packer.toBuffer(word) },
  ]);
  await completeSteps(page, { '#materials-query': 'comercial' });
  await page.locator('#materials-search').click();
  await expect(page.locator('#materials-result')).toContainText('aurora.pdf');
  await expect(page.locator('#materials-result')).toContainText('boreal.docx');
});

test('CRM CSV filters opportunities', async ({ page }) => {
  await openTool(page, 'crm');
  await page.locator('#crm-file').setInputFiles({ name: 'deals.csv', mimeType: 'text/csv', buffer: Buffer.from('Empresa;Contato;Etapa;Valor\nAcme;Ana;Aberta;1000\nBeta;Bia;Ganha;2000') });
  await completeSteps(page, { '#crm-question': 'Acme' });
  await page.locator('#crm-ask').click();
  await expect(page.locator('#crm-result')).toContainText('Acme');
});

test('reimporting one CRM deal updates its agenda record without duplicates',async({page})=>{
  await openTool(page,'crm');
  const upload=()=>page.locator('#crm-file').setInputFiles({name:'deals.csv',mimeType:'text/csv',buffer:Buffer.from('Empresa;Contato;Etapa;Valor\nAcme;Ana;Aberta;1000')});
  await upload();
  await completeSteps(page,{'#crm-question':'Acme'});
  await page.locator('#crm-ask').click();
  await page.locator('[data-crm-followup]').click();
  await expect(page).toHaveURL(/\/ferramentas\/follow-ups\/$/);
  await page.goto('/ferramentas/pipeline-crm/');
  await upload();
  await completeSteps(page,{'#crm-question':'Acme'});
  await page.locator('#crm-ask').click();
  await page.locator('[data-crm-followup]').click();
  await expect(page).toHaveURL(/\/ferramentas\/follow-ups\/$/);
  await expect(page.locator('#f-list .opportunity-row')).toHaveCount(1);
  await expect(page.locator('#f-list')).toContainText('Retomar aberta');
});

test('SEO translates technical findings and shows recommendations', async ({ page }) => {
  await page.route('**/api/seo/pagespeed?*', route => route.fulfill({ json: {
    requestedUrl: 'https://example.com/', strategy: 'mobile', categories: [
      { id: 'performance', score: 74, issues: [{ id: 'largest-contentful-paint', title: 'Largest Contentful Paint', score: 0, displayValue: '4.6 s' }] },
    ],
  } }));
  await openTool(page, 'seo');
  await completeSteps(page, { '#seo-url': 'https://example.com/' });
  await page.locator('#seo-run').click();
  await expect(page.locator('#seo-report')).toBeVisible();
  await expect(page.locator('#seo-report')).toContainText('Por onde começar');
  await expect(page.locator('#seo-report')).toContainText('74');
});

test('short link sends campaign parameters and refreshes metrics', async ({ page }) => {
  let created;
  await page.route('**/api/links', async route => {
    if (route.request().method() === 'POST') {
      created = route.request().postDataJSON();
      await route.fulfill({ status: 201, json: { code: '0123456789abcdefabcd' } });
    } else await route.fulfill({ json: created ? [{ code: '0123456789abcdefabcd', url: created.url, clicks: 0 }] : [] });
  });
  await openTool(page, 'links');
  await completeSteps(page, { '#short-url': 'https://example.com/', '#short-source': 'email', '#short-campaign': 'demo' });
  await page.locator('#short-create').click();
  await expect(page.locator('#short-result')).toContainText('0123456789abcdefabcd');
  expect(new URL(created.url).searchParams.get('utm_campaign')).toBe('demo');
});

test('PDF text extraction produces a text download', async ({ page }) => {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('Proposta comercial');
  await openTool(page, 'documents');
  await page.locator('#doc-operation').selectOption('pdf-to-text');
  await page.locator('#doc-files').setInputFiles({ name: 'proposal.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await completeSteps(page, {});
  await page.locator('#doc-run').click();
  await expect(page.locator('#doc-download')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#doc-download').click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  expect(Buffer.concat(chunks).toString('utf8')).toContain('Proposta comercial');
});

test('text conversion produces a Word document', async ({ page }) => {
  await openTool(page, 'documents');
  await page.locator('#doc-operation').selectOption('text-to-docx');
  await page.locator('#doc-files').setInputFiles({ name: 'proposal.txt', mimeType: 'text/plain', buffer: Buffer.from('Proposta comercial') });
  await completeSteps(page, {});
  await page.locator('#doc-run').click();
  await expect(page.locator('#doc-download')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#doc-download').click();
  expect((await downloadPromise).suggestedFilename()).toMatch(/\.docx$/i);
});

test('RTF to Word preserves accented text and hides metadata',async({page})=>{
  await openTool(page,'documents');
  await page.locator('#doc-operation').selectOption('text-to-docx');
  const rtf="{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 Arial;}} Ol\\'e1, a\\u231?\\u227?o}";
  await page.locator('#doc-files').setInputFiles({name:'texto.rtf',mimeType:'application/rtf',buffer:Buffer.from(rtf)});
  await completeSteps(page,{});
  await page.locator('#doc-run').click();
  await expect(page.locator('#doc-download')).toBeVisible();
  const pending=page.waitForEvent('download');
  await page.locator('#doc-download').click();
  const download=await pending;
  const {value}=await mammoth.extractRawText({buffer:await readFile(await download.path())});
  expect(value).toContain('Olá, ação');
  expect(value).not.toContain('Arial');
});

test('document conversion can discard an unresolved quota confirmation', async ({ page }) => {
  await page.route('**/api/documents/usage*', route => route.fulfill({
    status: route.request().method() === 'POST' ? 503 : 200,
    json: route.request().method() === 'POST' ? { error: 'Confirmação indisponível' } : { tier: 'free', used: 0, limit: 30, remaining: 30 },
  }));
  await page.goto('/ferramentas/documentos/');
  await page.evaluate(() => sessionStorage.setItem('kit:active-organization', 'test-org'));
  await page.locator('#doc-operation').selectOption('text-to-docx');
  await page.locator('#doc-files').setInputFiles({ name: 'texto.txt', mimeType: 'text/plain', buffer: Buffer.from('Teste') });
  await completeSteps(page, {});
  await page.locator('#doc-run').click();
  await page.getByRole('button', { name: 'Descartar resultado pendente' }).click();
  await expect(page.locator('#doc-result')).toContainText('Resultado descartado');
  await expect(page.getByRole('button', { name: 'Descartar resultado pendente' })).toBeHidden();
});

test('document inputs stay locked while quota is being checked', async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/documents/usage*', async route => {
    if (route.request().method() === 'GET') await gate;
    await route.fulfill({ json: { tier: 'free', used: 0, limit: 30, remaining: 30 } });
  });
  await page.goto('/ferramentas/documentos/');
  await page.evaluate(() => sessionStorage.setItem('kit:active-organization', 'test-org'));
  await page.locator('#doc-operation').selectOption('text-to-docx');
  await page.locator('#doc-files').setInputFiles({ name: 'texto.txt', mimeType: 'text/plain', buffer: Buffer.from('Teste') });
  await completeSteps(page, {});
  await page.locator('#doc-run').click();
  try {
    await expect(page.locator('#doc-operation')).toBeDisabled();
    await expect(page.locator('#doc-files')).toBeDisabled();
  } finally { release(); }
  await expect(page.locator('#doc-download')).toBeVisible();
  await expect(page.locator('#doc-operation')).toBeEnabled();
});

test('Word print conversion preserves headings and tables', async ({ page }) => {
  const document = new Document({ sections: [{ children: [
    new Paragraph({ text: 'Proposta', heading: HeadingLevel.HEADING_1 }),
    new Table({ rows: [new TableRow({ children: [new TableCell({ children: [new Paragraph('Valor') ] })] })] }),
  ] }] });
  const buffer = await Packer.toBuffer(document);
  await openTool(page, 'documents');
  await page.locator('#doc-operation').selectOption('docx-to-pdf');
  await page.locator('#doc-files').setInputFiles({ name: 'proposal.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer });
  await completeSteps(page, {});
  await page.locator('#doc-run').click();
  await expect(page.locator('#doc-print')).toBeVisible();
  await expect(page.locator('#doc-download')).toBeHidden();
  const popupPromise = page.waitForEvent('popup');
  await page.locator('#doc-print').click();
  const popup = await popupPromise;
  await expect(popup.locator('main h1')).toHaveText('Proposta');
  await expect(popup.locator('main table td')).toHaveText('Valor');
  await popup.close();
});
