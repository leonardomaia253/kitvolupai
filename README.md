# Volup AI — Kit Comercial

Kit comercial open source desenvolvido pela Volup AI. Gere propostas profissionais e use ferramentas rápidas para apoiar o trabalho de vendas.

O aplicativo roda localmente em Go com a biblioteca padrão e pode ser publicado como um Cloudflare Worker. Em produção, os links rastreáveis são persistidos no Cloudflare D1. A consulta de CNPJ envia a consulta à BrasilAPI e usa a API pública CNPJ.ws como fallback; essa API de contingência permite até três consultas por minuto por IP.

O **Kit Comercial** (`/ferramentas`) reúne 14 utilitários para tarefas frequentes de vendas. Saiba mais sobre a Volup AI em [volupai.com](https://volupai.com).

## Requisitos

- Node.js 22.23.4 ou superior
- Go 1.22 ou superior
- Para publicar: uma conta Cloudflare e Node.js instalado

## Executar

```sh
npm install
npm run build
go run .
```

Abra [http://localhost:8080](http://localhost:8080). Para escolher outra porta local, defina `ADDR`, por exemplo `ADDR=127.0.0.1:3000 go run .`.

Por padrão, o servidor escuta somente em `127.0.0.1:8080`. Para uma implantação atrás de proxy ou em contêiner, configure explicitamente `ADDR=:8080`, HTTPS no proxy e limites de tráfego na borda. Links rastreáveis são voláteis e ficam em memória; o cookie local mantém a listagem de links separada por navegador, mas não é um sistema de autenticação.

O Astro gera páginas HTML estáticas em `frontend/dist`; o servidor Go local inclui essas páginas e serve as APIs de propostas, CNPJ e links. Em produção, o Worker JavaScript em `worker.mjs` serve os mesmos assets Astro e as rotas de API. Execute `npm run build` novamente depois de alterar o frontend.

### Desenvolvimento do frontend

Em um terminal, mantenha o backend Go rodando. Em outro, execute `npm run dev` para usar o servidor Astro com atualização ao vivo. As chamadas a `/api`, `/proposta` e `/r` são encaminhadas para `localhost:8080`.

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

O repositório está em `https://github.com/leonardomaia253/kitvolupai`. O módulo Go local usa o caminho `volupai.com/kit-comercial`.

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

1. Instale as dependências com `npm install`.
2. Autentique a CLI com `npx wrangler login`.
3. O binding D1 `kitvolupai-links` já está configurado no `wrangler.jsonc`; para um banco próprio, substitua o ID.
4. Aplique o schema com `npx wrangler d1 migrations apply kitvolupai-links --remote`.
5. Publique com `npm run deploy` (Wrangler 4.105.0).

O Worker público desta implantação está em [https://kitvolupai.volup-gerencia.workers.dev](https://kitvolupai.volup-gerencia.workers.dev). Em desenvolvimento sem o binding D1, `worker.mjs` mantém links temporários em memória.

## Licença

MIT. Consulte [LICENSE](LICENSE).
