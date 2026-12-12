# Arquitetura SaaS do Kit Comercial Volup AI

## Estado atual

- O site Astro é compilado como páginas estáticas e entregue pelo Worker `kitvolupai`.
- O D1 `kitvolupai-links` guarda links curtos e cliques. O identificador `owner` dos links vem de um cookie anônimo, não de uma conta autenticada.
- Leads, metas, tarefas e rascunhos ficam em `localStorage`. Não há contas, organizações, sincronização multi-dispositivo, planos ou cobrança.
- Portanto, os dados existentes não devem ser apresentados como dados de uma conta nem migrados automaticamente para um usuário.

## Arquitetura proposta

### Identidade e organizações

- Manter Astro para páginas públicas e interface; adicionar rotas autenticadas no Worker.
- Usar Better Auth no Worker com o adaptador D1 oficial, sessões em cookie `HttpOnly`, `Secure` e `SameSite`, verificação de e-mail, recuperação de senha, proteção CSRF e limitação de tentativas.
- Usar Cloudflare Email Service para mensagens transacionais. Antes de habilitar registro público, integrar e validar um domínio de envio e definir endereços `from` e `reply-to` da Volup AI.
- Cada usuário pode pertencer a uma ou mais organizações. A organização é a unidade de propriedade dos dados e da assinatura; membros têm papéis `owner`, `admin` e `member`.
- Um workspace pessoal é criado no primeiro cadastro. O usuário pode convidar colegas quando houver plano que permita assentos.

### Dados comerciais

- Criar um D1 `kitvolupai-app` separado de `kitvolupai-links`, para isolar sessões/identidade e dados comerciais do serviço público de redirecionamento.
- Usar migrations versionadas. Todas as tabelas de negócio carregam `organization_id`; consultas e mutações exigem uma associação ativa verificada no servidor.
- Entidades iniciais: empresas/prospects, oportunidades, notas e ações de reunião, follow-ups, propostas, metas e parâmetros comerciais, arquivos/importações e registro de uso.
- Guardar o histórico relevante com `created_at`, `updated_at`, `created_by` e trilha de auditoria. Usar `deleted_at` para exclusão recuperável onde fizer sentido.
- Arquivos que precisem persistir deixam de depender do navegador: metadados no D1 e conteúdo no R2, com chaves prefixadas pela organização. Imports são validados e limitados antes de salvar.
- Fazer backup/exportação por organização e testar recuperação antes de migrar dados dos navegadores.

### Assinaturas e recursos pagos

- Recomendação inicial: Stripe Billing, com Checkout hospedado, Portal do Cliente e webhooks assinados. Better Auth oferece plugin de Stripe para planos e associações por organização.
- A assinatura pertence à organização, não à pessoa. O servidor verifica status, assentos e direitos de acesso em cada operação; a interface nunca decide sozinha se um recurso está pago.
- Manter uma projeção local de assinatura/entitlements atualizada por eventos idempotentes do Stripe. Registrar o ID do evento processado e rejeitar eventos inválidos ou repetidos.
- Oferecer uma faixa gratuita para ferramentas determinísticas e cobrar por custos variáveis: chamadas de IA, enriquecimento externo, automações agendadas, armazenamento e maior volume. Aplicar limites por plano, organização e janela de tempo.
- Registrar cada consumo em um ledger de uso e reservar/confirmar consumo em operações caras, com limites máximos e chaves de idempotência para evitar duplicidade.
- Não liberar assinatura paga por retorno do navegador ou por um Checkout iniciado. Só o webhook confirmado altera os direitos de acesso.

### Escala e segurança operacional

- Worker valida sessão, organização, papel, entitlement, tamanho de payload e esquema antes de chamar o banco ou serviço externo.
- D1 usa prepared statements, índices por organização e paginação. Operações correlatas usam batch/transações quando disponíveis.
- Fila/Workflows ficam para trabalhos demorados ou repetíveis; não são necessárias para os cálculos locais simples. R2 fica para arquivos. Evitar IA onde uma regra determinística resolve a tarefa.
- Segredos de Stripe e chaves de terceiros ficam como secrets do Worker, nunca no repositório, HTML ou bundle do browser.
- Aplicar rate limits compartilhados e observabilidade a cadastro, recuperação, APIs pagas e webhooks; não depender de mapas em memória do Worker, que não são compartilhados entre isolates.
- Definir retenção, exclusão de conta e exportação de dados. Não usar CNPJ, e-mail ou dados de prospects como logs de aplicação.

## Sequência de implantação

1. Criar o D1 de aplicação em ambiente separado e migrations de Better Auth, organizações, membership, dados comerciais, auditoria e billing.
2. Implementar cadastro, login, verificação de e-mail, recuperação de senha, sessão e criação automática de workspace; configurar origem permitida e rate limits.
3. Criar a camada de dados multi-tenant e APIs para as ferramentas. Migrar uma ferramenta por vez do `localStorage`, com exportação/backup e opção explícita de importação pelo usuário.
4. Cadastrar produtos e preços no Stripe em modo de teste; implementar Checkout, Portal, webhooks e projeção de entitlements. Fazer testes com eventos duplicados, atrasados, cancelamento e inadimplência.
5. Instrumentar limites e custo real por organização. Só então definir quais recursos entram em cada plano e publicar preços.
6. Validar isolamento entre organizações, autenticação, billing, recuperação de backup e fluxo mobile antes de liberar registro público.

## Dependências de lançamento

- Domínio e remetente verificados no Cloudflare Email Service para verificação/recuperação de conta.
- Conta Stripe da Volup AI, produtos e preços aprovados, e endpoint/webhook configurado para o Worker.
- Definição dos limites gratuitos, preços, assentos e ações após falha de pagamento.
- Textos de privacidade, termos, retenção e suporte ao titular adequados ao uso dos dados comerciais.

## Referências técnicas

- [Better Auth para Cloudflare](https://better-auth.com/docs/guides/cloudflare)
- [Suporte nativo a D1 no Better Auth](https://better-auth.com/blog/1-5)
- [Plugin Stripe do Better Auth](https://better-auth.com/docs/plugins/stripe)
- [Envio de e-mail por binding do Worker](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/)
- [Bindings do Cloudflare Email Service](https://developers.cloudflare.com/email-service/configuration/send-bindings/)
