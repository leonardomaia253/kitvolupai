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

test('support conversation sends and displays a reply', async ({page}) => {
  const messages=[];
  await page.route('**/api/support*',async route=>{
    const request=route.request();
    if(request.method()==='POST') {
      messages.unshift({author_role:'customer',message:request.postDataJSON().message,created_at:new Date().toISOString()});
      return route.fulfill({status:201,json:{id:'reply'}});
    }
    return route.fulfill({json:new URL(request.url()).searchParams.has('ticket') ? {messages,next:null} : {
      tickets:[{id:'test-id',category:'technical',subject:'Erro no relatório',message:'Falha no relatório',status:'open',created_at:new Date().toISOString()}],next:null}});
  });
  await page.goto('/suporte/');
  await page.getByText('Ver conversa e responder').click();
  await page.getByLabel('Sua resposta').fill('O relatório continua com erro.');
  await page.getByRole('button',{name:'Enviar resposta'}).click();
  await expect(page.locator('#support-list')).toContainText('O relatório continua com erro.');
});
