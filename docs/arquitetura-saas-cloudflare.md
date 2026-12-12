# Arquitetura Cloudflare do Kit Comercial

## Estado publicado

- O Astro é entregue pelo Worker `kitvolupai` em `https://kitvolupai.volup-gerencia.workers.dev`.
- O Worker usa os bancos D1 `kitvolupai-links` e `kitvolupai-app`. O segundo guarda usuários, sessões, organizações, passkeys, limites de autenticação e registros sincronizados.
- O histórico `d1_migrations` está inicializado nos dois bancos de produção e registra todas as migrações existentes, incluindo as últimas correções de exclusão de conta; novas alterações podem seguir o fluxo padrão do Wrangler sem reaplicar o schema inicial.
- Better Auth oferece cadastro, login por senha, passkeys e sessões seguras. Os cadastros não exigem confirmação de e-mail porque não há um remetente transacional configurado. Isso também significa que a recuperação por e-mail não está disponível.
- Convites de organização exigem e-mail verificado para serem aceitos. Como ainda não há remetente, a entrada de novos membros por convite permanece desativada com segurança.
- Os limites de login usam operações atômicas em D1, sem contador local em memória.
- A sincronização multi-organização está ativa para empresas, follow-ups, cenários de metas, leads e propostas paradas. O usuário escolhe explicitamente entre carregar o workspace ou mesclar seus dados locais. Leituras são paginadas para propagar todos os registros e marcadores de exclusão; o D1 limita cada coleção a 1.000 registros ativos por organização.
- A conta permite exportar os dados da organização e excluí-la. O fluxo exige a senha e confirmação textual; transfere a propriedade em espaços compartilhados e preserva seus registros sem atribuição pessoal. Espaços individuais sem assinatura ativa são apagados somente depois que a exclusão da conta é confirmada pelo Better Auth. Uma assinatura ativa bloqueia a exclusão até ser cancelada.
- Links rastreáveis e cliques também são compartilhados com o workspace ativo. Visitantes sem sessão autenticada continuam com uma lista separada pelo cookie do navegador.
- Limites de requisição de CNPJ e criação de links são persistidos em D1 com atualização atômica; a cota da API de fallback de CNPJ também fica centralizada em D1.
- A API confere a sessão e a associação ao workspace no servidor. Um teste de produção com duas contas descartáveis confirmou gravação, leitura e rejeição de acesso entre organizações; os dados de teste foram removidos.
- As ferramentas que ainda usam `localStorage` permanecem locais até serem incluídas na sincronização. O cadastro não converte nem envia seus dados existentes automaticamente.
- A integração de checkout Stripe está no código, mas fica inativa sem credenciais e um preço. Não há cobrança ou limites pagos ativos nesta implantação.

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
- A sincronização atual cobre apenas cinco coleções. Propostas, materiais, notas e outras ferramentas que ainda dependem do armazenamento do navegador precisam de migração de dados própria antes de serem tratadas como persistentes na conta.
- Arquivos e planilhas não são enviados automaticamente para D1 ou R2.

### Cobranças

- O plugin Stripe cria checkout hospedado, portal do cliente e webhooks assinados quando as variáveis `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` e `STRIPE_PRO_MONTHLY_PRICE_ID` forem configuradas como secrets/variáveis do Worker.
- Sem as credenciais, a interface oculta as ações de cobrança. Ainda é necessário cadastrar produto e preço na conta Stripe, validar eventos e testar cancelamento, inadimplência, idempotência e direitos de acesso antes de cobrar.
- Não há recursos de IA pagos nem consumo variável habilitados. O ledger de uso existe no schema, mas não é usado para cobrar operações.

## Implantar em outra conta Cloudflare

1. Instale Node.js 22.23.4 ou superior e pnpm 11.25 ou superior; execute `pnpm install`.
2. Crie bancos D1 separados para links e app. Atualize os IDs em `wrangler.jsonc`.
3. Aplique as migrações de cada binding: `pnpm exec wrangler d1 migrations apply kitvolupai-links --remote` e `pnpm exec wrangler d1 migrations apply kitvolupai-app --remote`.
4. Configure um `AUTH_SECRET` aleatório com `pnpm exec wrangler secret put AUTH_SECRET`.
5. Execute `pnpm run deploy`.
6. Para cobranças, configure as três variáveis Stripe listadas acima e publique novamente.

## Pendências para lançamento SaaS completo

- Configurar e validar um remetente de e-mail transacional para confirmação, recuperação de senha e convites. O domínio genérico de Worker não fornece esse remetente.
- Ativar e validar Stripe em modo de teste e produção, com produtos, preço, webhooks, entitlements e regras para falha de pagamento.
- Migrar as demais ferramentas para armazenamento por organização, com exportação/importação explícita e auditoria.
- Definir e publicar os textos finais de privacidade/termos, os prazos de retenção e o canal de suporte ao titular com os dados legais de contato da empresa. A política de privacidade ainda não está pronta para lançamento comercial.
- Revalidar fluxo mobile, recuperação de backup e limites de conta antes de anunciar disponibilidade geral.

## Referências técnicas

- [Better Auth para Cloudflare](https://better-auth.com/docs/guides/cloudflare)
- [Suporte nativo a D1 no Better Auth](https://better-auth.com/blog/1-5)
- [Plugin Stripe do Better Auth](https://better-auth.com/docs/plugins/stripe)
- [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/)
- [Bindings de envio de e-mail](https://developers.cloudflare.com/email-service/configuration/send-bindings/)
