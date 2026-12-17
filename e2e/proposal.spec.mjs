import { test, expect } from '@playwright/test';

test('proposal is validated and rendered by the Worker', async ({ page }) => {
  await page.goto('/proposta/');
  await page.getByLabel('Empresa proponente').fill('Equipe comercial');
  await page.getByLabel('Nome do cliente').fill('Cliente de teste');
  await page.getByLabel('Título da proposta').fill('Projeto de teste');
  await page.getByLabel('Descrição', { exact: true }).fill('Consultoria');
  await page.getByLabel('Preço unitário').fill('1000');
  await page.getByLabel('Desconto (%)').fill('10');
  await page.getByLabel('Válida até').fill('2028-01-01');
  const response = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/proposta');
  await page.getByRole('button', { name: 'Gerar proposta' }).click();
  expect((await response).status()).toBe(200);
  await expect(page.getByText('Projeto de teste').first()).toBeVisible();
  await expect(page.getByText(/900,00/).first()).toBeVisible();
});
