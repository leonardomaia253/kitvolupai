# Controles financeiros

## Configuração

- Mantenha `PLATFORM_ADMIN_EMAIL` como conta solicitante.
- Configure `PLATFORM_FINANCE_APPROVER_EMAILS` com contas verificadas de pessoas independentes, separadas por vírgula.
- Configure `FINANCE_APPROVER_TOKEN` como segredo distinto de `PLATFORM_ADMIN_TOKEN`. Distribua cada chave somente à função correspondente.
- Preserve `BILLING_VAULT_KEY` e a chave de produção da AbacatePay. Repasses exigem uma chave `abc_prod_` e as permissões de envio e consulta de Pix.
- O sistema exige uma sessão criada há até 15 minutos para alterações financeiras. Saia e entre novamente para renovar a sessão. Para reforçar a conta, configure e use uma passkey.

## Operação

1. O parceiro cria e verifica sua conta. O solicitante cadastra o parceiro com o mesmo e-mail.
2. O aprovador confere a titularidade da chave Pix em fonte externa e registra a referência em /admin/financeiro/.
3. O solicitante vincula a organização e solicita o repasse. O aprovador independente revisa e autoriza o envio.
4. Resultados incertos permanecem reservados para conciliação. Consulte o provedor antes de qualquer novo envio.
5. Para e-mails com entrega incerta, consulte o provedor em /admin/financeiro/ antes de registrar a entrega ou reenviar.

## Limites

- A validação de titularidade é uma atestação humana documentada. A plataforma não consulta um serviço de identidade Pix.
- O controle de autorreferência compara o e-mail verificado com membros atuais da organização. Identidades diferentes e conluio exigem revisão adicional.
- Custos mensais precisam ser conciliados com comprovantes do provedor. Registre todas as categorias para exibir o líquido com custos conciliados.
- O histórico de receita disponível cobre o diário de cobranças transparentes. Dados históricos ausentes exigem importação e conciliação com extratos.
- A entrega de e-mail pode ficar incerta após falhas de rede. O sistema suspende o reenvio automático desses casos.
