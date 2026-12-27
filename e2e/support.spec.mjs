import { test, expect } from './fixtures.mjs';

test('support requests can be created and tracked', async ({ page }) => {
  const tickets = [];
  await page.route('**/api/support', async route => {
    if (route.request().method() === 'POST') {
      const data = route.request().postDataJSON();
      tickets.unshift({ ...data, id:'test-id', status:'open', created_at:new Date().toISOString() });
      await route.fulfill({ status:201, json:{ ticket:tickets[0] } });
    } else await route.fulfill({ json:{ tickets, next:null } });
  });
  await page.goto('/suporte/');
  await page.getByLabel('Categoria').selectOption('technical');
  await page.getByRole('textbox', { name:'Assunto', exact:true }).fill('Erro no relatório');
  await page.getByRole('textbox', { name:'Descrição', exact:true }).fill('O relatório não abriu após selecionar o arquivo.');
  await page.getByRole('button', { name:'Enviar chamado' }).click();
  await expect(page.getByRole('status')).toContainText('Chamado enviado');
  await expect(page.locator('#support-list')).toContainText('Erro no relatório');
  await expect(page.locator('#support-list')).toContainText('Aberto');
});

test('support admin updates a ticket', async ({ page }) => {
  let status = 'open';
  await page.route('**/api/admin/support', async route => {
    if (route.request().method() === 'POST') status = route.request().postDataJSON().status;
    await route.fulfill({ json:route.request().method() === 'POST' ? { status } : {
      tickets:[{ id:'test-id', category:'technical', subject:'Erro no relatório', message:'Descrição do erro', status, created_at:new Date().toISOString(), requester_email:'test@example.test' }], next:null,
    } });
  });
  await page.goto('/suporte/?modo=admin');
  await page.getByLabel('Estado de Erro no relatório').selectOption('in_progress');
  await expect(page.getByRole('status')).toContainText('Estado atualizado');
  await expect(page.locator('#support-list')).toContainText('Em atendimento');
});
