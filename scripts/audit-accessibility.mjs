import { chromium, devices } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

const base = (process.argv[2] || 'https://kit.volupai.com').replace(/\/$/, '');
const catalog = JSON.parse(await readFile(new URL('../frontend/src/data/catalog.json', import.meta.url), 'utf8'));
const paths = ['/ferramentas/', ...catalog.map(tool => `/ferramentas/${tool.slug}/`), '/proposta/', '/conta/', '/privacidade/', '/termos/'];
const browser = await chromium.launch();
let failed = 0;
try {
  for (const [viewport, device] of [['desktop', devices['Desktop Chrome']], ['mobile', devices['Pixel 7']]]) {
    const context = await browser.newContext(device);
    const page = await context.newPage();
    for (const path of paths) {
      try {
        const response = await page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 30000 });
        if (!response?.ok()) throw new Error(`HTTP ${response?.status()}`);
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        if (violations.length) {
          failed++;
          console.log(JSON.stringify({ viewport, path, violations: violations.map(v => ({ id: v.id, impact: v.impact, targets: v.nodes.slice(0, 5).map(n => n.target) })) }));
        }
      } catch (error) { failed++; console.log(JSON.stringify({ viewport, path, error: error.message })); }
    }
    await context.close();
  }
} finally { await browser.close(); }
console.log(JSON.stringify({ pages: paths.length * 2, failed }));
if (failed) process.exitCode = 1;
