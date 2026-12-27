const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ executablePath: chromium.executablePath() });
  const { publicPricing } = await import('../pricing-catalog.mjs');
  const pricing = publicPricing();
  const catalog = JSON.parse(fs.readFileSync('frontend/src/data/catalog.json', 'utf8'));
  const failures = [];
  try {
    for (const tool of catalog) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.stack || error.message));
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.hostname !== 'kit.test') return route.abort();
        if (url.pathname.startsWith('/api/')) {
          const json = url.pathname === '/api/pricing/catalog' ? pricing
            : url.pathname === '/api/tools/usage' ? { tier: 'free', remaining: 5 }
            : url.pathname.includes('get-session') ? null
            : url.pathname === '/api/links' ? [] : { providers: [] };
          return route.fulfill({ json });
        }
        let file = path.join('frontend/dist', decodeURIComponent(url.pathname));
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
        return fs.existsSync(file) ? route.fulfill({ path: path.resolve(file) }) : route.fulfill({ status: 404, body: '' });
      });
      try {
        await page.goto('https://kit.test/ferramentas/' + tool.slug + '/', { waitUntil: 'domcontentloaded', timeout: 15000 });
        await page.waitForTimeout(100);
        if (tool.slug === 'precos-e-descontos') {
          await page.evaluate(() => {
            for (const [id, value] of [['d-price','1000'],['d-rate','10'],['d-limit','15']]) document.getElementById(id).value = value;
            document.getElementById('d-calc').click();
          });
          await page.waitForTimeout(250);
          if (!(await page.locator('#d-result').textContent()).includes('900')) errors.push('Cálculo de desconto não produziu o valor esperado');
        }
        const panels = await page.locator('.tool-panel').count();
        if (errors.length || panels !== 1) failures.push({ slug: tool.slug, errors, panels });
      } catch (error) { failures.push({ slug: tool.slug, error: error.message }); }
      await page.close();
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify({ count: catalog.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
