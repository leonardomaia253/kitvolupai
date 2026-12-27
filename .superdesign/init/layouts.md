# Shared layouts

## Main navigation
`frontend/src/components/VolupBrand.astro` is imported by the home, account, admin, proposal, and tool catalog pages. ToolCatalog renders `.topbar` with links to tools, proposal, and account. The home uses `.site-nav`; account uses `.account-nav`; proposal uses `.topbar`.

## Tool shell
`frontend/src/components/ToolCatalog.astro` renders `<body class="tools-page">`, topbar, catalog or selected tool, and tool grid. Imports ToolRuntime, ToolIcon, DunsTool, PlayTool, catalog data, and SEO data.

## Account shell
`frontend/src/pages/conta.astro` owns account nav, account workspace, forms/tabs/settings, footer and inline responsive styles.

## Proposal shell
`frontend/src/pages/proposta.astro` owns proposal workflow header, multi-step form, history panel, footer, and workflow scripts.
