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

test('tool steps move keyboard focus and respect reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    window.scrollRequests = [];
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function(options) {
      window.scrollRequests.push(options);
      return scroll.call(this, options);
    };
  });
  await page.goto('/ferramentas/precos-e-descontos/');
  const panel = page.locator('.tool-panel[data-tool-id="tool-discount"]');
  const next = panel.locator('.flow-next');
  await expect(next).toBeVisible();
  await panel.locator('#d-price').fill('1000');
  await panel.locator('#d-rate').fill('10');
  await panel.locator('#d-limit').fill('15');
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(panel.locator('.flow-step:not([hidden]) h2')).toBeFocused();
  expect(await page.evaluate(() => window.scrollRequests.at(-1)?.behavior)).toBe('instant');
});
