# Routes

Astro file routing in `frontend/src/pages/`.

| Path | Entry | Purpose |
|---|---|---|
| `/` | `index.astro` | Marketing home; preserve as visual reference |
| `/ferramentas/` | `ferramentas.astro` → `ToolCatalog.astro` | Searchable/filterable catalog of 17 sales tools |
| `/ferramentas/[slug]/` | `[slug].astro` → `ToolCatalog.astro` | Individual tool workspace, selected from catalog |
| `/proposta/` | `proposta.astro` | Multi-step proposal creation and saved history |
| `/conta/` | `conta.astro` | Sign in, create account, workspace, plan and data settings |
| `/admin/` | `admin.astro` | Restricted billing environment, readiness, funnel, ledger, refund controls |
| `/termos/` | `termos.astro` | Terms |
| `/privacidade/` | `privacidade.astro` | Privacy |
| `/design-system/` | `design-system.astro` | Internal component/style showcase |
| `/sitemap.xml` | `sitemap.xml.ts` | Sitemap |

Astro config is `astro.config.mjs`; no separate router config.
