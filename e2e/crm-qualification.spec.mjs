import { test, expect } from './fixtures.mjs';

test('selected qualification is reviewed and explicitly sent to a connected deal', async ({ page }) => {
  let submitted;
  await page.route('**/api/auth/get-session', route => route.fulfill({ json: { user: { id: 'user' }, session: { activeOrganizationId: 'org' } } }));
  await page.route('**/api/workspace', route => route.fulfill({ json: { organizations: [{ id: 'org' }] } }));
  await page.route('**/api/workspace/data*', route => route.fulfill({ json: { initialized: true, stores: {} } }));
  await page.addInitScript(() => {
    sessionStorage.setItem('kit:active-organization', 'org');
    sessionStorage.setItem('kit:sync:v2:org', '2');
    localStorage.setItem('kit:org:org:followups', JSON.stringify([{ id: 'lead1', company: 'Acme', leadScore: 75, need: 'Automação', action: 'Agendar reunião' }]));
  });
  await page.route('**/api/integrations?*', route => route.fulfill({ json: { providers: [{ id: 'hubspot', connected: true, qualificationWrite: true }] } }));
  await page.route('**/api/integrations/hubspot/deals?*', route => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    return route.fulfill({ json: cursor ? { deals: [{ id: '124', name: 'Segundo negócio' }] } : { deals: [{ id: '123', name: 'Renovação Acme', status: 'open' }], nextCursor: 'next' } });
  });
  await page.route('**/api/integrations/hubspot/qualification', route => {
    submitted = route.request().postDataJSON();
    return route.fulfill({ json: { noteId: '456' } });
  });
  await page.goto('/ferramentas/pipeline-crm/');
  await page.evaluate(() => refreshProviderChoices());
  await page.locator('#crm-provider').selectOption('hubspot');
  await page.locator('#crm-load-provider').click();
  await expect(page.locator('#crm-loaded')).toContainText('1 negócio nesta página');
  const next = page.locator('.tool-panel:not([hidden]) .flow-next');
  for (let i = 0; i < 8 && await next.isVisible(); i++) await next.click();
  await page.getByRole('button', { name: 'Próxima página' }).click();
  await expect(page.locator('#crm-result')).toContainText('Segundo negócio');
  await page.getByRole('button', { name: 'Página anterior' }).click();
  await expect(page.locator('#crm-result')).toContainText('Renovação Acme');
  await page.getByRole('button', { name: 'Registrar qualificação' }).click();
  const dialog = page.getByRole('dialog', { name: 'Registrar qualificação no CRM' });
  await dialog.getByLabel('Qualificação salva').selectOption('0');
  await expect(dialog).toContainText('Agendar reunião');
  expect(submitted).toBeUndefined();
  await dialog.getByRole('button', { name: 'Registrar nota no CRM' }).click();
  await expect(dialog.getByRole('status')).toContainText('Nota registrada');
  expect(submitted).toMatchObject({ organizationId: 'org', dealId: '123', score: 75, need: 'Automação', nextStep: 'Agendar reunião' });
});
