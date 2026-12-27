# Shared UI components

## Brand
- `frontend/src/components/VolupBrand.astro` — shared Volup AI wordmark and home link.

## Catalog and tool UI
- `frontend/src/components/ToolCatalog.astro` — catalog, tool shell, 17 tools, navigation, filters, and interactive workspaces. Full source in repository; UI dependencies include ToolRuntime, ToolIcon, DunsTool, PlayTool.
- `frontend/src/components/ToolIcon.astro` — catalog/tool icon renderer.
- `frontend/src/components/ToolRuntime.astro` — tool runtime bootstrapping.
- `frontend/src/components/PlayTool.astro`, `DunsTool.astro` — focused tool UI components.

This project uses Astro templates and shared vanilla CSS rather than a component library. The current UI has few reusable primitive components; most fields and actions are page-specific.
