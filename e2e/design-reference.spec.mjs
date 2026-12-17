import { test, expect } from './fixtures.mjs';

test('design reference renders interactive components under the Worker CSP', async ({ page }) => {
  const errors = [];
  page.on('console', message => {
    if (message.type() === 'error' && /content security policy|refused to/i.test(message.text())) errors.push(message.text());
  });
  await page.goto('/design-system/');
  await expect(page.getByRole('heading', { name: 'The Foundation for your Design System' })).toBeVisible();
  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.locator('.component-showcase-root .card').first()).toBeVisible();
  expect(errors).toEqual([]);
});
