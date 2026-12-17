import { test, expect } from './fixtures.mjs';

for (const path of ['/', '/ferramentas/', '/ferramentas/google-play/', '/proposta/', '/conta/', '/admin/', '/privacidade/', '/termos/']) {
  test('marca Volup no cabeçalho de '+path, async ({page}) => {
    await page.goto(path);
    const logo=page.locator('header a.volup-brand');
    await expect(logo).toHaveCount(1);
    await expect(logo).toBeVisible();
    await expect(logo).toHaveAttribute('href','/ferramentas/');
    const image=logo.locator('img');
    await expect(image).toBeVisible();
    await expect.poll(()=>image.evaluate(img=>img.complete && img.naturalWidth>0)).toBe(true);
  });
}
