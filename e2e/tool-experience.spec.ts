import { test, expect } from '@playwright/test';

test('favoritos podem ser escolhidos e persistem', async ({ page }) => {
  await page.goto('/ferramentas/');
  await page.getByRole('button', { name: 'Editar favoritos' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar favoritos' });
  await dialog.getByLabel('Editar e converter documentos').check();
  await dialog.getByRole('button', { name: 'Concluir' }).click();
  await page.getByRole('button', { name: 'Favoritos (1)' }).click();
  await expect(page.locator('.gc-card:visible')).toHaveCount(1);
  await page.reload();
  await page.getByRole('button', { name: 'Editar favoritos' }).click();
  await expect(page.getByRole('dialog').getByLabel('Editar e converter documentos')).toBeChecked();
});

test('documentos mostra operação e arquivo na mesma tela', async ({ page }) => {
  await page.goto('/ferramentas/documentos/');
  await expect(page.locator('#doc-operation')).toBeVisible();
  await expect(page.locator('#doc-drop')).toBeVisible();
  await expect(page.locator('#doc-run')).toBeVisible();
  await expect(page.locator('.flow-next')).toHaveCount(0);
  const sizes = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(sizes.content).toBeLessThanOrEqual(sizes.viewport);
});
