# Extractable components

## Layout
- `VolupBrand` — `frontend/src/components/VolupBrand.astro` — shared logo/home link; no dynamic props.
- `ToolCatalog` — `frontend/src/components/ToolCatalog.astro` — catalog/tool shell; selectedTool changes rendered page.

## Basic
- `ToolIcon` — `frontend/src/components/ToolIcon.astro` — icon keyed by tool id.
- `DunsTool` — `frontend/src/components/DunsTool.astro` — D-U-N-S tool surface.
- `PlayTool` — `frontend/src/components/PlayTool.astro` — Google Play audit surface.

Most forms and cards are custom page markup; extract shared field, button, status, and stepper patterns during redesign.
