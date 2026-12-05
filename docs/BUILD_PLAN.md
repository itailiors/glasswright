# Glasswright build plan (v2, after red-team)

Draw a stained-glass window. A sun ray sweeps it; each pane it lights plays a note (colour = pitch/instrument,
size = length, position = timing). Daily commission, gallery, export. Static site, zero backend, zero runtime LLM,
no images (procedural canvas only). Stack: Vite + React 19 + TypeScript + Vitest (same as StepWise).
Sources of truth: `src/types.ts` (contract), `src/palette.ts`, `design/DESIGN.md` (look and feel).

## Decisions from the red-team (both models agreed on most)
- Cut for v1: radial ray mode, palettes 2-3, pinch-to-scale, Remotion promo (the promo is a recorded export clip).
- ONE renderer: Canvas 2D `drawWindow` for screen, PNG and video. DESIGN's "SVG on screen" is overridden;
  its layer recipe (glass body, lead, bloom, overlap) is kept but drawn in canvas.
- Engine owns the final MIDI pitch (folded into [48, 84]); audio never transposes.
- Panes are strict z-order (index 0 = bottom). Concave panes can fire several notes per cycle (one per crossing).
  Clusters within 12 ms are micro-strummed and scaled by 1/sqrt(n). Hit-test uses the exact projected span of the
  unit square along the ray angle.
- Audio clock is the master: ray phase comes from the audio clock; edits go through `update()` with no phase jump.
- Mobile audio: first tap only unlocks audio, resume on visibilitychange, `navigator.audioSession.type='playback'`
  where available, a mute button in the header.
- Export: MediaRecorder with mp4 where supported, else webm; PNG card always. No .wav fallback.
- Commissions: player's LOCAL date; ~50 curated themes x limit templates picked by seed so 365 days don't repeat.
- Accessibility is in scope: keyboard cut/recolour, reduced-motion mode (no flashes, static ray), flash-rate cap
  (max 3 flashes/second), labels for pane count.
- I own the shared files: `App.tsx`, app state store, `package.json`, configs, `src/types.ts`, `src/palette.ts`.

## Rules for every agy job
- workspace = this folder. Scratch under C:\agy-scratch.
- Each job owns ONE directory; never touch another job's files or the shared files above.
- Engine/audio code is free of React imports. Pure logic gets Vitest tests in `tests/<job>/`.
- agy writes code; I run `npm run check`, read diffs, fix, commit. No agy git. No new npm deps.
- `antigravity_status` before and after each batch; stop and ask if a batch used >30% of the 5-hour window.

## Jobs
| Job | Owner / model | Output | Depends |
|---|---|---|---|
| 0 Scaffold, contract | me | done: Vite app, types, palette, check | - |
| 1 Design | neon-xhigh | done: `design/DESIGN.md` | 0 |
| 2 Red-team | neon-high + opus | done: this v2 | 1 |
| A1 Engine | pro-orchestrator-neon | `src/engine/`: `computeNotes`, `litAt`, scales, pitch folding, geometry, tests | 2 |
| A2 Audio | pro-orchestrator-neon | `src/audio/`: `AudioEngine` impl, 3 voices, reverb, scheduler, `lab.html` listening page, offline-render tests (peak < -1 dBFS, no NaN, voice cap, onset within 5 ms) | 2 |
| B1 Render | pro-orchestrator-neon | `src/render/`: `drawWindow` (glass, lead, bloom, overlap, beam, reduced-motion) | A1 |
| B2 Editor UI | pro-orchestrator-neon | `src/ui/`: draw/edit/tint tools, undo, palette strip, ray controls, touch, keyboard, a11y labels | A1, A2 |
| B3 Content | hydrogen-medium | `src/content/`: ~50 curated themes + limit templates, titles, blurbs, share captions | 1 |
| C1 Gallery+export | pro-orchestrator-neon | `src/gallery/`: saves, PNG card, MediaRecorder clip | B1, B2, A2 |
| C2 Daily | pro-orchestrator-neon | `src/daily/`: local-date seeded commission picker + 365-day no-repeat test | B3 |
| D Review | neon-high + opus | findings, then fixes by orchestrator | all |

## Batches and checkpoints
- **Batch A** (A1, A2 parallel): checkpoint: check, I read diffs, you do a 10-minute listen at `lab.html`.
- **Batch B** (B1, B2, B3 parallel): checkpoint: check + screenshot at 390x844 + desktop.
- **Batch C** (C1, C2 parallel): checkpoint: check + export a PNG and a clip.
- **Batch D**: review, fix, final check, then `/finish`.

## Out of scope
Accounts, backend, multiplayer, money/personal-data features, generated raster images, radial mode, extra palettes.
