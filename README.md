# Kit Comercial · Volup AI

Aplicação open source para tarefas comerciais, publicada em [kit.volupai.com](https://kit.volupai.com/). O frontend usa Astro e o backend principal roda em Cloudflare Workers.

## Recursos

- Propostas comerciais com cálculo e validação no servidor, impressão e exportação em PDF pelo navegador.
- Preços e descontos, consulta de CNPJ, qualificação, limpeza de CSV e agenda de oportunidades.
- Notas de reunião e mensagens com geração local ou IA Pro, metas, comissões, materiais, links rastreáveis e convites de calendário.
- Consulta de pipeline por CSV ou conectores autorizados, conversão de documentos no navegador e auditoria de URL via PageSpeed.
- Preparação de dados para consulta ou solicitação de D-U-N-S na Dun & Bradstreet. O portal oficial verifica a titularidade e emite o número.
- Contas, passkeys, organizações, sincronização das coleções suportadas, cotas e assinatura Pro via AbacatePay.

As capacidades dependem de configuração. A IA envia o texto fornecido ao Workers AI. Conversões de documentos ocorrem localmente e a fidelidade depende do formato. PDFs digitalizados não têm OCR. Consulte [integrações](docs/integracoes.md) e [operação](docs/operacao-comercial.md) para os limites e serviços externos.

## Desenvolvimento

Requer Node.js 22.23.4 ou superior e pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm exec wrangler dev
```

Para testes automatizados:

```sh
pnpm test
node scripts/verify-tenant-isolation.mjs
pnpm exec playwright install chromium
pnpm run test:e2e
```

Os testes incluem verificações automatizadas de acessibilidade nas páginas públicas em desktop e mobile. Para auditar uma instalação publicada, execute `node scripts/audit-accessibility.mjs https://kit.volupai.com`. A revisão manual com teclado e leitor de tela continua necessária.

Execute `pnpm audit:responsive https://kit.volupai.com` para verificar IDs duplicados e transbordamento horizontal em larguras de 320, 390, 768 e 1440 pixels. A auditoria automatizada não cobre todos os estados interativos ou leitores de tela.

Para medir LCP e deslocamentos de layout em Chromium com viewport móvel, execute `node scripts/audit-web-vitals.mjs https://kit.volupai.com`. O [relatório de 18/12/2026](docs/mobile-synthetic-2026-12-18.json) usa rede sem limitação. Dados de campo e INP exigem medições com usuários reais.

As páginas públicas das ferramentas têm metadados, dados estruturados e links relacionados próprios. O painel administrativo mostra contagens agregadas de uso e conversão dos últimos 30 dias. A medição respeita GPC e Do Not Track e não envia conteúdo de formulários.

O catálogo usa componentes visuais inspirados em shadcn/ui. A referência das quatro seções capturadas está em `/design-system/` e não é indexada. Os fluxos comerciais mantêm seus controles e integrações próprios.

Os testes de navegador compilam o Astro e iniciam um Worker local com bancos D1 temporários. As chamadas externas são simuladas quando indicado nos testes. O script `scripts/smoke-workers-ai.mjs --live` usa o serviço remoto de IA e pode gerar custos. O servidor Go em `main.go` é uma implementação local legada e não oferece a paridade de autenticação, cobrança e integrações do Worker.

## Publicação

O workflow `.github/workflows/production.yml` valida o código e, em pushes ou execução manual na branch `main`, aplica as migrações de ambos os bancos antes do deploy. Configure o secret GitHub `CLOUDFLARE_API_TOKEN` com permissões para o Worker e os bancos D1. Os segredos de aplicação ficam no Worker e não devem ser versionados.

Para publicar diretamente em uma conta autorizada:

```sh
pnpm exec wrangler login
pnpm exec wrangler d1 migrations apply kitvolupai-app --remote
pnpm exec wrangler d1 migrations apply kitvolupai-links --remote
pnpm run deploy
```

Para uma instalação própria, ajuste os IDs D1, domínio e `APP_ORIGIN` em `wrangler.jsonc`. Configure `AUTH_SECRET`, Turnstile, remetente Cloudflare Email, chaves de integração e credenciais AbacatePay conforme a [arquitetura](docs/arquitetura-saas-cloudflare.md). O checkout de produção permanece desabilitado até a validação operacional com o provedor.

## Licença

MIT. Consulte [LICENSE](LICENSE).
