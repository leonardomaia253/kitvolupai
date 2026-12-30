import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';

async function advanceToProcessing(page: import('@playwright/test').Page) {
  for (let step = 0; step < 6; step++) {
    if (await page.locator('#doc-run').isVisible()) return;
    await page.locator('.flow-next:visible').click();
  }
}

test('reconhece imagem em português localmente', async ({ page }) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(15000);
  let uploads = 0;
  await page.route('**/api/materials?*', route => {
    uploads++;
    expect(route.request().postDataBuffer()?.toString()).toContain('DOCUMENTO DE TESTE');
    return route.fulfill({ status: 201, json: { id: 'test' } });
  });
  await page.route('**/api/documents/usage*', route => route.fulfill({
    json: { tier: 'free', used: 0, limit: 30, remaining: 30 },
  }));
  const external: string[] = [];
  await page.goto('/ferramentas/documentos/');
  await page.evaluate(() => sessionStorage.setItem('kit:active-organization', 'org-test'));
  const origin = new URL(page.url()).origin;
  page.on('request', request => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== origin) external.push(request.url());
  });
  await page.locator('#doc-operation').selectOption('ocr');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1000; canvas.height = 220;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 1000, 220);
    ctx.fillStyle = 'black'; ctx.font = 'bold 54px Arial';
    ctx.fillText('DOCUMENTO DE TESTE', 40, 85);
    ctx.fillText('RECEITA 12345', 40, 165);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#doc-files').setInputFiles({ name: 'teste.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await advanceToProcessing(page);
  await page.locator('#doc-run').click();
  await expect(page.locator('#doc-download')).toBeVisible({ timeout: 150000 });
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#doc-download').click();
  const download = await downloadPromise;
  const text = await readFile((await download.path())!, 'utf8');
  expect(text).toContain('DOCUMENTO DE TESTE');
  expect(text).toContain('12345');
  expect(external).toEqual([]);
  expect(uploads).toBe(0);
  await page.getByRole('button', { name: 'Compartilhar texto OCR na biblioteca' }).click();
  await expect(page.locator('#doc-result')).toContainText('compartilhado');
  expect(uploads).toBe(1);
});

test('extrai texto de PDF digitalizado na conversão', async ({ page }) => {
  test.setTimeout(180000);
  await page.route('**/api/documents/usage*', route => route.fulfill({
    json: { tier: 'free', used: 0, limit: 30, remaining: 30 },
  }));
  await page.goto('/ferramentas/documentos/');
  await page.locator('#doc-operation').selectOption('pdf-to-text');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1000; canvas.height = 220;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 1000, 220);
    ctx.fillStyle = 'black'; ctx.font = 'bold 54px Arial';
    ctx.fillText('RELATORIO FINANCEIRO', 40, 100);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const pdf = await PDFDocument.create();
  const image = await pdf.embedPng(Buffer.from(png, 'base64'));
  const sheet = pdf.addPage([500, 110]);
  sheet.drawImage(image, { x: 0, y: 0, width: 500, height: 110 });
  await page.locator('#doc-files').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await advanceToProcessing(page);
  await page.locator('#doc-run').click();
  await expect(page.locator('#doc-download')).toBeVisible({ timeout: 150000 });
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#doc-download').click();
  const download = await downloadPromise;
  expect(await readFile((await download.path())!, 'utf8')).toContain('FINANCEIRO');
});
