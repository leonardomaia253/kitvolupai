# Arquitetura Cloudflare do Kit Comercial

## Estado publicado

- O Astro é entregue pelo Worker `kitvolupai` no domínio `https://kit.volupai.com`. O endereço `workers.dev` permanece habilitado durante a transição.
- O Worker usa os bancos D1 `kitvolupai-links` e `kitvolupai-app`. O segundo guarda usuários, sessões, organizações, passkeys, limites de autenticação e registros sincronizados.
- O workflow aplica as migrações pendentes dos bancos do aplicativo e de links antes do deploy do Worker.
- Better Auth oferece cadastro, login por senha, passkeys e sessões seguras. A confirmação e recuperação por e-mail dependem do binding `EMAIL` e de `ACCOUNT_EMAIL_ENABLED`.
- Convites de organização exigem e-mail verificado para serem aceitos.
- Os limites de login usam operações atômicas em D1, sem contador local em memória.
- A sincronização multi-organização está ativa para empresas, follow-ups, cenários de metas, leads e propostas paradas. O usuário escolhe explicitamente entre carregar o workspace ou mesclar seus dados locais. Leituras são paginadas para propagar todos os registros e marcadores de exclusão; o D1 limita cada coleção a 1.000 registros ativos por organização.
- A conta permite exportar os dados da organização e excluí-la. O fluxo exige a senha e confirmação textual; transfere a propriedade em espaços compartilhados e preserva seus registros sem atribuição pessoal. Espaços individuais sem assinatura ativa são apagados somente depois que a exclusão da conta é confirmada pelo Better Auth. Uma assinatura ativa bloqueia a exclusão até ser cancelada.
- Links rastreáveis e cliques também são compartilhados com o workspace ativo. Visitantes sem sessão autenticada continuam com uma lista separada pelo cookie do navegador.
- Limites de requisição de CNPJ e criação de links são persistidos em D1 com atualização atômica; a cota da API de fallback de CNPJ também fica centralizada em D1.
- A API confere a sessão e a associação ao workspace no servidor. Um teste de produção com duas contas descartáveis confirmou gravação, leitura e rejeição de acesso entre organizações; os dados de teste foram removidos.
- As ferramentas que ainda usam `localStorage` permanecem locais até serem incluídas na sincronização. O cadastro não converte nem envia seus dados existentes automaticamente.
- O checkout AbacatePay fica oculto até a API key, o segredo de webhook e o produto recorrente estarem configurados. O retorno do checkout não concede acesso; somente webhooks autenticados atualizam a assinatura.

## Componentes

### Identidade e workspaces

- Better Auth usa o binding D1 `APP`, com origem permitida restrita ao domínio do Worker, cookies `HttpOnly`, `Secure` e `SameSite`, proteção de origem e rate limit distribuído.
- Cada workspace tem membros e papéis `owner`, `admin` e `member`. Os registros comerciais têm escopo por `organization_id` e consultas autorizam a associação no servidor.
- Recomenda-se cadastrar pelo menos duas passkeys em dispositivos distintos. Sem remetente de e-mail configurado, perda da senha e das passkeys pode tornar a conta inacessível.

### Dados e sincronização

- `kitvolupai-links` continua isolado para links curtos.
- `kitvolupai-app` guarda identidade e dados comerciais. A migração do app fica em `migrations-app/`; as migrações de links ficam em `migrations/`.
- Cada registro sincronizado tem identificador e data de atualização. Exclusões usam tombstones; alterações concorrentes são mescladas por registro e não apagam o workspace inteiro.
- O endpoint autenticado pagina por coleção e identificador; a sincronização e a exportação percorrem todas as páginas. Marcadores de exclusão não são descartados pelo limite de página.
- A sincronização cobre seis coleções, incluindo resultados salvos em `tool-history`. Propostas optadas para salvamento usam a tabela `saved_proposal`, com acesso por organização, exclusão e exportação pela conta. Arquivos locais permanecem no dispositivo. A biblioteca compartilhada tem API própria.
- O salvamento de propostas reserva a cota e grava o documento em uma transação D1. Uma chave por solicitação impede duplicação em reenvios e rejeita conteúdo divergente.
- Arquivos e planilhas não são enviados automaticamente para D1 ou R2.

### Cobranças

- A integração usa a API REST da AbacatePay. Produção usa os secrets `ABACATEPAY_API_KEY` e `ABACATEPAY_WEBHOOK_SECRET`, além da variável `ABACATEPAY_PRO_PRODUCT_ID`. Sandbox usa os secrets separados `ABACATEPAY_API_KEY_SANDBOX` e `ABACATEPAY_WEBHOOK_SECRET_SANDBOX`, mais `ABACATEPAY_PRO_PRODUCT_ID_SANDBOX`. O produto de produção do Kit Comercial Pro custa R$ 99,90 por mês.
- O administrador Volup autenticado pelo e-mail configurado em `PLATFORM_ADMIN_EMAIL` escolhe o modo global em `/admin/`. A gravação também exige o secret `PLATFORM_ADMIN_TOKEN`; contas de workspace não podem alterar esse modo. O modo inicial é produção. Assinaturas e cotas ficam identificadas pelo ambiente; assinaturas reais continuam concedendo acesso enquanto sandbox está selecionado, e eventos de webhook são roteados pelo campo `devMode`.
- O endpoint de webhook é `https://kit.volupai.com/api/webhooks/abacatepay`; registre nele os eventos de assinatura (`subscription.completed`, `subscription.trial_started`, `subscription.renewed`, `subscription.payment_failed`, `subscription.plan_changed`, `subscription.cancelled`) com o segredo correspondente ao ambiente. O handler valida `X-Webhook-Secret`, HMAC-SHA256 do corpo bruto, modo, limites de tamanho e idempotência. O script `pnpm run billing:webhook:register` usa `ABACATEPAY_MODE=sandbox` junto às variáveis sandbox para registrar esse ambiente sem imprimir as credenciais.
- Novas assinaturas usam o formulário transparente e tokenização da AbacatePay. O endpoint hospedado retorna 410. Assinaturas hospedadas existentes continuam disponíveis para conciliação e cancelamento. O checkout transparente de produção exige autorização operacional e habilitação explícita.
- Uma renovação recusada muda o plano para `past_due`. O Pro permanece disponível por até 7 dias após o fim do período pago, sem renovar as cotas. O checkout solicita 3 tentativas no total, espaçadas por 2 dias, realizadas pela AbacatePay. Uma renovação paga restaura `active`. O cancelamento manual revoga o acesso, enquanto o cancelamento por esgotamento das tentativas preserva a carência restante.
- O plano Pro inclui 100 gerações de IA por ciclo mensal, compartilhadas por organização. Cada chamada reserva um crédito em D1 antes da inferência e o devolve se o modelo falhar; o limite é aplicado em uma gravação atômica. O Worker confere assinatura ativa, validade do período, sessão, associação à organização e limite por IP antes de chamar o modelo.
- O binding `AI` usa `@cf/google/gemma-4-26b-a4b-it` para resumir notas de reuniões e adaptar rascunhos de mensagens. O texto enviado é processado pelo Cloudflare Workers AI e não é persistido pelo Kit; a interface informa isso antes do uso. Os resultados são validados e continuam editáveis; a IA não envia mensagens nem cria tarefas sem confirmação.
- O produto Pro e o webhook de produção foram cadastrados na AbacatePay. O Worker de produção publica as rotas de IA e só habilita o checkout quando a chave, o segredo de webhook e o identificador do produto estão presentes.
- As páginas `/privacidade/` e `/termos/` documentam o controlador, os dados tratados e as condições do plano. O contato é `contato@volupai.com` e o domínio público é `kit.volupai.com`.
- O D1 guarda o aceite versionado dos Termos e da Política. O cadastro exige confirmação no formulário; o Worker de cobrança confere o aceite atual e só cria checkout depois dele.

## Implantar em outra conta Cloudflare

1. Instale Node.js 22.23.4 ou superior e pnpm 11.25 ou superior; execute `pnpm install`.
2. Crie bancos D1 separados para links e app. Atualize os IDs em `wrangler.jsonc`.
3. Aplique as migrações de cada binding: `pnpm exec wrangler d1 migrations apply kitvolupai-links --remote` e `pnpm exec wrangler d1 migrations apply kitvolupai-app --remote`.
4. Configure um `AUTH_SECRET` aleatório com `pnpm exec wrangler secret put AUTH_SECRET`.
5. Execute `pnpm run deploy`.
6. Para cobranças, configure os dois secrets e a variável do produto AbacatePay descritos acima, registre o webhook e publique novamente.

## Publicação contínua no repositório oficial

- O workflow `.github/workflows/production.yml` executa testes e build em pull requests para `main`. Pushes e execução manual em `main` publicam o Worker depois da validação.
- Configure o secret de repositório `CLOUDFLARE_API_TOKEN` no GitHub usando o modelo **Edit Cloudflare Workers**, restrito à conta deste Worker. O workflow define `CLOUDFLARE_ACCOUNT_ID`; nunca grave o token no repositório.
- Pull requests não recebem o secret nem publicam em produção. Depois que o secret estiver cadastrado e a branch aprovada, um push em `main` executará o deploy.

## Pendências para lançamento SaaS completo

- Validar a entrega real do e-mail transacional de confirmação, recuperação de senha e convites. O binding Cloudflare está configurado para `contato@volupai.com`.
- Validar o ciclo de cobrança AbacatePay com chave de desenvolvimento e checkout de teste, incluindo pagamento simulado, renovação, falha, cancelamento e direitos de acesso. Novos checkouts reais permanecem desabilitados por `BILLING_PRODUCTION_ENABLED=false`.
- Verificar consumo e limites da conta Cloudflare Workers AI no volume real de uso antes de ampliar os 100 créditos mensais.
- Migrar as demais ferramentas para armazenamento por organização, com exportação/importação explícita e auditoria.
- Revisar os textos de privacidade e termos com assessoria jurídica e confirmar as regras tributárias, comerciais e de retenção aplicáveis à empresa.
- Revalidar fluxo mobile, recuperação de backup e limites de conta antes de anunciar disponibilidade geral.

## Referências técnicas

- [Better Auth para Cloudflare](https://better-auth.com/docs/guides/cloudflare)
- [Suporte nativo a D1 no Better Auth](https://better-auth.com/blog/1-5)
- [Criar checkout de assinatura AbacatePay](https://docs.abacatepay.com/pages/subscriptions/create)
- [Eventos de assinatura AbacatePay](https://docs.abacatepay.com/pages/webhooks/events/subscriptions)
- [Segurança de webhooks AbacatePay](https://docs.abacatepay.com/pages/notificacoes/seguranca)
- [Modelos e preços do Workers AI](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/)
- [Preços do Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/)
- [Bindings de envio de e-mail](https://developers.cloudflare.com/email-service/configuration/send-bindings/)
