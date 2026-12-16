# Volup AI — Kit Comercial

Kit comercial open source desenvolvido pela Volup AI. Gere propostas profissionais e use ferramentas rápidas para apoiar o trabalho de vendas.

O aplicativo roda localmente em Go com a biblioteca padrão e pode ser publicado como um Cloudflare Worker. Em produção, os links rastreáveis são persistidos no Cloudflare D1. A consulta de CNPJ envia a consulta à BrasilAPI e usa a API pública CNPJ.ws como fallback; essa API de contingência permite até três consultas por minuto por IP.

O **Kit Comercial** (`/ferramentas`) reúne 14 utilitários para tarefas frequentes de vendas.

## Requisitos

- Node.js 22.23.4 ou superior e pnpm 11.25 ou superior
- Go 1.22 ou superior
- Para publicar: uma conta Cloudflare e Node.js instalado

## Executar

```sh
pnpm install
pnpm run build
go run .
```

Abra [http://localhost:8080](http://localhost:8080). Para escolher outra porta local, defina `ADDR`, por exemplo `ADDR=127.0.0.1:3000 go run .`.

Por padrão, o servidor escuta somente em `127.0.0.1:8080`. Para uma implantação atrás de proxy ou em contêiner, configure explicitamente `ADDR=:8080`, HTTPS no proxy e limites de tráfego na borda. No modo local, links rastreáveis ficam em memória; na Cloudflare, D1 os persiste e os vincula ao workspace ativo quando o usuário entra na conta.

O Astro gera páginas HTML estáticas em `frontend/dist`; o servidor Go local inclui essas páginas e serve as APIs de propostas, CNPJ e links. Em produção, o Worker JavaScript em `worker.mjs` serve os mesmos assets Astro e as rotas de API. Execute `pnpm run build` novamente depois de alterar o frontend.

### Desenvolvimento do frontend

Em um terminal, mantenha o backend Go rodando. Em outro, execute `pnpm run dev` para usar o servidor Astro com atualização ao vivo. As chamadas a `/api`, `/proposta` e `/r` são encaminhadas para `localhost:8080`.

## Usar

1. Preencha as informações da empresa, cliente e proposta.
2. Inclua os itens, quantidades e preços. Desconto e imposto são opcionais.
3. Gere a proposta e use **Imprimir / Salvar PDF** no navegador.

Os totais são calculados no servidor. Desconto é aplicado ao subtotal e o imposto incide sobre o valor após o desconto. O documento gerado pode ser salvo em PDF pelo diálogo de impressão do navegador.

## Kit Comercial

Abra [http://localhost:8080/ferramentas](http://localhost:8080/ferramentas) para acessar:

- Calculadora de preços, desconto, margem estimada e limite de aprovação.
- Consulta de CNPJ via [BrasilAPI](https://brasilapi.com.br/docs#tag/CNPJ/paths/~1cnpj~1v1~1%7Bcnpj%7D/get), com fallback pela API pública do [CNPJ.ws](https://docs.cnpj.ws/referencia-de-api/api-publica). O número consultado é enviado ao serviço externo.
- Qualificador de leads com critérios de fit, urgência, decisor e orçamento.
- Limpeza de CSV: remove linhas vazias e e-mails duplicados e permite baixar o resultado. Arquivos `.xlsx` não são suportados.
- Lembretes de follow-up e monitoramento de propostas paradas, salvos no armazenamento local do navegador.
- Organizador de notas de reunião, separando linhas `ação:`, `decisão:` e `risco:`.
- Rascunhos de e-mail e WhatsApp para follow-up, envio de proposta e convite para demonstração.
- Painel de meta e pipeline, busca em arquivos TXT/Markdown/CSV carregados pelo usuário, simulador de comissão e gerador de convite `.ics`.
- Encurtador com contador de cliques, mantido em memória enquanto o servidor estiver ligado.
- Consulta simples a uma exportação CSV do CRM. A busca é determinística, sem IA, e só usa as linhas carregadas na sessão do navegador.

Não há integração direta com CRMs, provedores de e-mail, WhatsApp ou calendários. No modo local, links curtos e contagens são reiniciados ao reiniciar o servidor; na Cloudflare, o binding D1 os persiste. As demais funções que carregam arquivos fazem a leitura no navegador e não fazem upload desses arquivos.

As páginas públicas são pré-renderizadas pelo Astro, então o conteúdo principal já está no HTML entregue ao navegador. Isso facilita a indexação, mas não garante posição nos resultados de busca.

## Publicar no GitHub

O repositório está em `https://github.com/leonardomaia253/kitvolupai`. O módulo Go local usa o caminho `github.com/leonardomaia253/kitvolupai`.

```sh
git init
git add .
git commit -m "feat: initial open source proposal generator"
git branch -M main
git remote add origin https://github.com/leonardomaia253/kitvolupai.git
git push -u origin main
```

## Publicar na Cloudflare Workers

O projeto usa Cloudflare Workers para executar as rotas do aplicativo e entregar o Astro. O comando de deploy gera um módulo com os arquivos estáticos antes de publicar. Links curtos são persistidos em D1.

1. Instale as dependências com `pnpm install`.
2. Autentique a CLI com `pnpm exec wrangler login`.
3. Os bindings D1 `kitvolupai-links` e `kitvolupai-app` estão em `wrangler.jsonc`; para bancos próprios, substitua os IDs e defina `APP_ORIGIN` como a URL pública HTTPS do seu Worker.
4. Aplique as migrações de cada banco com `pnpm exec wrangler d1 migrations apply kitvolupai-links --remote` e `pnpm exec wrangler d1 migrations apply kitvolupai-app --remote`.
5. Gere e defina `AUTH_SECRET` com `pnpm exec wrangler secret put AUTH_SECRET` antes de publicar.
6. Publique com `pnpm run deploy`.

O acesso por e-mail e senha não exige verificação de endereço porque o domínio genérico `workers.dev` não envia mensagens de recuperação. Oriente cada usuário a adicionar chaves de acesso em dois dispositivos e usar uma senha exclusiva. O plano Pro custa R$ 99,90/mês na AbacatePay e inclui 100 gerações de IA compartilhadas por organização em cada ciclo. As chaves ficam como secrets; o administrador Volup alterna sandbox e produção em `/admin/`. O checkout só é habilitado quando as credenciais e o produto do modo escolhido estão configurados; consulte [docs/arquitetura-saas-cloudflare.md](docs/arquitetura-saas-cloudflare.md). O resumo de reunião e o rascunho de mensagem com IA enviam o texto ao Cloudflare Workers AI; essas entradas não são persistidas pelo Kit.

O domínio configurado para o Kit é [https://kit.volupai.com](https://kit.volupai.com). O endereço [workers.dev](https://kitvolupai.volup-gerencia.workers.dev) permanece disponível durante a transição. A zona `volupai.com` precisa estar ativa no Cloudflare para o domínio personalizado resolver. Em desenvolvimento sem o binding D1, `worker.mjs` mantém links temporários em memória.

## Licença

MIT. Consulte [LICENSE](LICENSE).
