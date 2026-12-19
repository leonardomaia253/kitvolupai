import { test, expect } from './fixtures.mjs';

test('D-U-N-S preparation links to official channels and validates format', async ({ page }) => {
  await page.goto('/ferramentas/duns/');
  await expect(page.getByRole('heading', { level:1, name: 'Consulta e solicitação de número D-U-N-S' })).toBeVisible();
  await page.locator('#duns-name').fill('Empresa Exemplo Ltda');
  await page.locator('#duns-address').fill('Rua Exemplo, 10, São Paulo');
  await page.locator('#duns-phone').fill('+55 11 3333-4444');
  await page.locator('#duns-email').fill('contato@example.com');
  await page.locator('#duns-prepare').click();
  await expect(page.locator('#duns-summary')).toContainText('Empresa Exemplo Ltda');
  await expect(page.getByRole('link', { name: 'Consultar na D&B' })).toHaveAttribute('href', /^https:\/\/www\.dnb\.com\//);
  await page.locator('#duns-number').fill('123');
  await expect(page.locator('#duns-number-status')).toContainText('9 dígitos');
  await page.locator('#duns-number').fill('123456789');
  await expect(page.locator('#duns-number-status')).toContainText('Formato válido');
});

test('D-U-N-S fills company details from CNPJ before preparing the request', async ({ page }) => {
  await page.route('**/api/cnpj/*', route => route.fulfill({ json: {
    razao_social: 'Empresa Exemplo Ltda', logradouro: 'Rua Exemplo', numero: '10',
    municipio: 'São Paulo', uf: 'SP', email: 'empresa@example.com',
  } }));
  await page.goto('/ferramentas/duns/');
  await page.locator('#duns-lookup-cnpj').click();
  await expect(page.locator('#duns-lookup-status')).toContainText('14 caracteres');
  await page.locator('#duns-cnpj').fill('52.861.011/0001-60');
  await page.locator('#duns-lookup-cnpj').click();
  await expect(page.locator('#duns-name')).toHaveValue('Empresa Exemplo Ltda');
  await expect(page.locator('#duns-address')).toHaveValue('Rua Exemplo, 10, São Paulo, SP');
  await expect(page.locator('#duns-email')).toHaveValue('empresa@example.com');
  await page.locator('#duns-phone').fill('+55 11 3333-4444');
  await page.locator('#duns-prepare').click();
  await expect(page.locator('#duns-summary')).toContainText('52.861.011/0001-60');
});
