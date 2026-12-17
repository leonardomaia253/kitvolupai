import { test, expect } from './fixtures.mjs';

test('D-U-N-S preparation links to official channels and validates format', async ({ page }) => {
  await page.goto('/ferramentas/duns/');
  await expect(page.getByRole('heading', { name: 'D-U-N-S da empresa' })).toBeVisible();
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
