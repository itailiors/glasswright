# GLASSWRIGHT

Draw a stained-glass window; a sun ray sweeps it and each pane it lights plays a note. Daily commission, gallery,
export. Vite + React 19 + TypeScript, static site, no backend, no runtime LLM, no raster images (procedural SVG/canvas).
`docs/BUILD_PLAN.md` is the job plan; `design/DESIGN.md` is the visual source of truth.

## Conventions

- `src/types.ts` is the shared contract (hand-written). Agents read it, never edit it.
- `src/engine/` and `src/audio/` stay free of React imports; pure logic is tested in `tests/`.
- Each build job owns one folder (engine, audio, render, ui, gallery, content). Don't cross folders.
- Dev only: `?date=YYYY-MM-DD` loads another day's commission.

## Definition of done

- `npm run check` (typecheck + Vitest + production build) passes. Report the test count.
- UI change: look at it in the browser at 390x844 and on desktop.
