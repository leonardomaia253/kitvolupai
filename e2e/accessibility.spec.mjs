import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

const catalog = JSON.parse(await readFile(new URL('../frontend/src/data/catalog.json', import.meta.url), 'utf8'));
const paths = ['/ferramentas/', ...catalog.map(tool => `/ferramentas/${tool.slug}/`), '/proposta/', '/conta/', '/privacidade/', '/termos/'];
for (const path of paths) {
  test(`accessibility: ${path}`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.ok()).toBeTruthy();
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) }))).toEqual([]);
  });
}

test('account tabs support keyboard navigation and accessible signup', async ({ page }) => {
  await page.goto('/conta/');
  const login = page.getByRole('tab', { name: 'Entrar' });
  const signup = page.getByRole('tab', { name: 'Criar conta' });
  await login.focus();
  await page.keyboard.press('ArrowRight');
  await expect(signup).toBeFocused();
  await expect(signup).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Seu nome')).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) }))).toEqual([]);
  await page.keyboard.press('Home');
  await expect(login).toBeFocused();
});
