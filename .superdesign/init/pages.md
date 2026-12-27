# Page dependency trees

## `/` Home (reference, excluded from redesign)
- `frontend/src/pages/index.astro`
  - `frontend/src/components/VolupBrand.astro`
  - `/static/style.css`, `volup-brand.css`, `home.css`

## `/ferramentas/` and `/ferramentas/:slug/`
- `frontend/src/pages/ferramentas.astro` / `frontend/src/pages/ferramentas/[slug].astro`
  - `frontend/src/components/ToolCatalog.astro`
    - `VolupBrand.astro`
    - `ToolRuntime.astro`
    - `ToolIcon.astro`
    - `DunsTool.astro`
    - `PlayTool.astro`
    - `frontend/src/data/catalog.json`, `seo.mjs`
    - `/static/style.css`, `tools.css`, `product-ui.css`, `ui-foundation.css`, `shadcn-foundation.css`, `ux-fixes.css`

## `/proposta/`
- `frontend/src/pages/proposta.astro`
  - `VolupBrand.astro`
  - `/static/style.css`, `volup-brand.css`, inline proposal styles
  - `/static/proposal-flow.js`, `proposal-form.js`, `proposal-review.js`, `proposal-history.css`

## `/conta/`
- `frontend/src/pages/conta.astro`
  - `VolupBrand.astro`
  - `/static/style.css`, `volup-brand.css`, `account.css`, `account-danger.css`, `account-legal.css`, `ux-fixes.css`, `plan-comparison.css`
  - inline account/auth/workspace/billing UI and behavior

## `/admin/`
- `frontend/src/pages/admin.astro`
  - `VolupBrand.astro`
  - `/static/style.css`, `volup-brand.css`, `admin.css`, `admin.js`

## `/termos/` and `/privacidade/`
- `frontend/src/pages/termos.astro` / `privacidade.astro`
  - `VolupBrand.astro`
  - `/static/style.css`, `volup-brand.css`, `legal.css`

## `/design-system/`
- `frontend/src/pages/design-system.astro`
  - section components under `frontend/src/sections/`
  - `/static/style.css` and design system section styles
