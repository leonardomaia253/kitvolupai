import { test, expect } from './fixtures.mjs';

for (const viewport of [{width: 390, height: 844}, {width: 1440, height: 900}]) {
  test(`Volup logo is visible in platform headers at ${viewport.width}px`, async ({page}) => {
    await page.setViewportSize(viewport);
    for (const path of ['/', '/ferramentas/', '/ferramentas/google-play/', '/proposta/', '/conta/', '/privacidade/', '/termos/', '/admin/']) {
      await page.goto(path);
      const brand=page.locator('header a.volup-brand').first();
      await expect(brand).toBeVisible();
      await expect(brand).toHaveAccessibleName(/Volup AI/);
      const image=brand.locator('img');
      await expect(image).toBeVisible();
      await expect.poll(()=>image.evaluate(img=>img.complete && img.naturalWidth>0)).toBe(true);
    }
  });
}
