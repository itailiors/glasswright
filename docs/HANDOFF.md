# Glasswright handoff

## Goal
Static stained-glass chord toy: draw coloured panes, each pane is a chord, a sun ray sweeps and plays them with an automatic band (bass, drums, arp). Plans: docs/BUILD_PLAN.md, docs/BAND_PLAN.md, design/DESIGN.md.

## Done
- Batches A-D built: engine, audio, render, UI, gallery/export (MIDI, WAV, clip, PNG), daily commission, band M1/M2.
- Batch D review fixes: audio dispose/resume, in-place gallery swap, silent clip recorder, explicit daily "Complete", draft kept in Gallery on a new day, slider undo coalescing, MIDI/WAV export fixes, migration holes.
- Review leftovers: voice-steal fade holds the envelope level (no click), shape-menu focus and arrow keys, periodSec read via periodFor(groove) in lab/store/reharm, Gallery keeps the in-memory copy when a write fails to persist.
- Check: 32 test files, 208 tests, build green. See git log for SHAs.

## In progress
Nothing half done.

## Next 3 steps
1. Listen test by ear: chord voicing, the 6 styles, Drop, bass audibility, video clip with band, MIDI in a DAW.
2. Hub-site entry, promo clip, optional Suno ambient track.
3. Look at the shape menu in a browser (390x844 and desktop): focus moves in on open, arrows/Home/End work, focus returns to the stage on close.

## Decisions and why
- Contract-first: src/types.ts, src/groove.ts, src/palette.ts are hand-written; ray.periodSec is derived via periodFor(groove).
- normalizeWindow must run before windowIsValid wherever a window loads.
- Daily completes only via the explicit button and needs a player-drawn pane (ids not starting with starter-).
- Clip recorder uses an engine with silentOutput so it does not double-play.

## Gotchas
- Preview server on port 4173 serves dist; rebuild with npx vite build.
- Dev only: ?date=YYYY-MM-DD loads another day's commission.
- DynamicsCompressor adds a fixed 6 ms delay (offline onset tests and WAV slice compensate).
- agent-intern council-agy preset failed (unknown model); use explicit-model calls.
