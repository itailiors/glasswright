# GLASSWRIGHT — Design Specification

> Visual, interaction, and audio source of truth for **GLASSWRIGHT**. Aligned to `src/types.ts` (unit-square `[0,1]×[0,1]` coordinates, `GlassColor`, `VoiceId`, `ScaleId`, `Window`, `Commission`) and `index.html` (`#0b0a10`). Stack: React 19 + TypeScript, procedural SVG/Canvas only, zero raster assets, zero backend.

---

## 1. Visual Identity

### Mood
**Nocturnal cathedral workshop meets sunlit kinetic jewel-box.** Deep obsidian stonework silences the chrome so backlit stained glass glows like kiln-fired enamel—tactile and architectural, never flat vector pastel or neon cyberpunk. Designed to arrest attention on frame 1 in a 9:16 vertical feed.

### UI Chrome Colours
| Role | Hex / Value | Usage |
|---|---|---|
| Void / Wall | `#0b0a10` | Page background (`meta theme-color`), outer vignette |
| Stone Recess | `#14121c` → `#09080d` | Window frame bezel, recessed aperture surround |
| Elevated Surface | `rgba(23, 21, 32, 0.92)` (`#171520`) | Tool tray, sheets, pills (`backdrop-filter: blur(12px)`) |
| Hairline Seam | `#2a2638` | `1px` dividers, card outlines, inactive button borders |
| Primary Ink | `#f2ece1` | Titles, labels, active icons (contrast >14:1 on `#0b0a10`) |
| Secondary Ink | `#9e96ad` | Hints, metadata, inactive icons (contrast 6.1:1) |
| Gilded Brass | `#e6b966` | Active tool ring, ray handle, daily badge, snap markers |
| Cinnabar | `#d95858` | Delete action, over-limit warning, invalid-polygon flash |
| Lead Came | `#141219` / `#464156` | Pane lead base / soldered pewter specular highlight |

### Glass Palette Sets (3 Sets × 8 Colours)
All 3 sets share canonical `GlassColor.id` slots (`c0`–`c7`) and identical `(degree, voice)` bindings so switching palettes re-skins any saved `Window` or daily `Commission.allowedColorIds` cleanly (`paletteId` lives in UI/gallery metadata, leaving `src/types.ts` untouched). Luminance tracks pitch intuitively: deep hues = `pad`, saturated mids = `pluck`, luminous brights = `bell`.

| `id` | `degree` | `voice` | Swatch Glyph | **Cathedral** *(default)* | **Rose Dusk** | **Sea Glass** |
|---|---|---|---|---|---|---|
| `c0` | `0` (Root) | `pad` | `○ 1` | `#2448a8` Chartres Cobalt | `#3c2469` Twilight Plum | `#164b6e` Abyssal Slate |
| `c1` | `1` (2nd) | `pluck` | `◇ 2` | `#bf2647` Ruby Claret | `#cc355a` Crimson Rose | `#1d7d7a` Kelp Jade |
| `c2` | `2` (3rd) | `pad` | `○ 3` | `#1a735e` Verdigris Emerald | `#732b54` Mulberry Wine | `#2b5e91` Storm Indigo |
| `c3` | `3` (4th) | `pluck` | `◇ 4` | `#7e38ad` Bishop Amethyst | `#e36244` Vermilion Peach | `#46a186` Lichen Mint |
| `c4` | `4` (5th) | `bell` | `✦ 5` | `#e8a825` Honey Amber | `#f2aa38` Marigold Sun | `#6ccad6` Glacial Aqua |
| `c5` | `5` (6th) | `pluck` | `◇ 6` | `#d65a28` Burnt Sienna | `#ad4b92` Orchid Mauve | `#cf8b4e` Driftwood Ochre |
| `c6` | `6` (7th) | `bell` | `✦ 7` | `#34b8c9` Peacock Teal | `#f58ca6` Blush Quartz | `#9be3ca` Seafoam Glass |
| `c7` | `7` (8ve) | `bell` | `✦ 8` | `#f2e0a8` Pale Champagne | `#fae6c0` Warm Ivory | `#e8f5f2` Frosted Salt |

*Accessibility*: Each swatch displays its voice glyph (`○` pad, `◇` pluck, `✦` bell) and degree number (`1`–`8`) so pitch and voice remain legible without colour vision.

### Typography
- **Display (1 Google Font)**: **Fraunces** (weights `500`, `600`, `opsz` auto, `SOFT 50`) for wordmark, commission titles, and export inscriptions. Fallback: `Georgia, serif`.
- **UI**: `system-ui, -apple-system, 'Segoe UI', sans-serif` with `font-variant-numeric: tabular-nums` on timers, pane counters, and dates.
- **Scale**: Wordmark `18px/600` (`0.14em` tracking); Commission title `16px/600`; Sheet heading `15px/600`; Body/blurb `13px/400` (`line-height: 1.4`); Micro-labels/counters `11px/500`.

---

## 2. Procedural Glass Rendering (SVG & Canvas Mirror)

The unit square `[0,1]×[0,1]` maps to an SVG `<svg viewBox="0 0 1000 1000">` stage (square coordinate space prevents distortion). Layers render bottom-to-top:

1. **Background Wall & Backlit Aperture**: Outside the frame, radial stone gradient `#1c1929` → `#0b0a10`. Inside the `1000×1000` aperture (`rx="14"` bevelled stone opening), a faint backlit dusk wash (`#242034` center → `#151320` edge) overlaid with subtle clear-quarry diamond lead lines (`#2e2940`, `1.2` units, `14%` opacity, `100`-unit pitch) so empty areas read as uncoloured cathedral glass.
2. **Translucency & Depth per Pane**: Each pane draws a body under-layer (`fill: color.hex`, `opacity: 0.30`, `mix-blend-mode: normal`) to keep deep blues/rubies rich, plus a backlit top fill (`opacity: 0.78`) using a `35°` `<linearGradient>` (`+14%` lightness top-left to `-18%` bottom-right) and a clipped inner-edge shadow (`stroke="#000"`, `stroke-opacity: 0.36`, `stroke-width: 14`) mimicking thick kiln-cut edges.
3. **Colour Overlap Blending**: Top fills sit inside an isolated `<g style="isolation: isolate">` with `mix-blend-mode: screen`. Overlapping Cobalt + Amber yields luminous aquamarine-gold rather than muddying into `#0b0a10`; the `0.78` alpha prevents 3-pane stacks from clipping to flat white.
4. **Hand-Made Imperfections (60fps-safe)**:
   - *Antique rolled striae*: ONE shared `<filter>` (`<feTurbulence type="fractalNoise" baseFrequency="0.018 0.048" numOctaves="2" seed="7">` mapped via `<feColorMatrix>` to subtle alpha modulation `0.08–0.16`) applied once to a single overlay `<g>` clipped to the union of all panes—never per-pane filter instances.
   - *Seeded bubbles & hand-cut jitter*: Deterministic PRNG hashed from `pane.id` perturbs each polygon edge midpoint by `±1.2` units using quadratic Bézier `Q` curves and scatters `2–5` tiny air-seed `<ellipse>` highlights (`r = 1.6..4.0`, `#ffffff` at `14%` opacity).
5. **Lead Lines (Cames)**: Drawn in a dedicated layer *above* fills so lead crisply frames every shard:
   - Base came: `#141219`, `stroke-width: 7.5` (~`2.7px` on mobile), `stroke-linejoin: round`.
   - Pewter specular ridge: `#464156`, `stroke-width: 1.6`, translated `(-1.2, -1.2)`.
   - Solder joints: At each vertex, `#1b1824` circle (`r = 4.4`) + `#5c5670` pinpoint highlight (`r = 1.4`).
6. **Ray Light Bloom**: Active lit panes (`intensity ∈ (0,1]`) render in a single lit-overlay `<g>` with `<feGaussianBlur stdDeviation="18">` (`mix-blend-mode: screen`, pane colour shifted `+28%` lightness, `opacity: 0.65 * intensity`), plus an outer caustic spill (`±28px` radial glow around the stone bezel matching the lit pane's hue).
7. **Canvas 2D Parity (Export/Remotion)**: Every layer maps 1:1 to Canvas 2D (`globalCompositeOperation = 'screen'`, cached offscreen `256×256` procedural noise `CanvasPattern`, `ctx.shadowBlur`, identical Bézier edge jitter) ensuring zero SVG-taint or cross-browser export drift.

---

## 3. Screens & Responsive Layouts

### Mobile Editor (`390×844px`, zero page scroll)
Height budget: `12` safe-top + `48` header + `44` commission pill + `10` gap + `366` square stage + `14` gap + `56` ray bar + `10` gap + `64` palette + `10` gap + `64` tools + `20` safe-bottom = `718px` (`126px` headroom for notch & caustic bleed).

```text
+--------------------------------------+ 390px
| GLASSWRIGHT          [✦]  [▦]  [↑]  | 48px  Header (Daily dot, Gallery, Export)
| [✦ Daily: "Winter Rose" 6/10 ▾]     | 44px  Collapsible Commission Pill
+--------------------------------------+
|  .--------------------------------.  |
|  |         \   /\                 |  |
|  |       ___\_/  \___   ●(angle)  |  | 366x366px
|  |      /    \       \            |  | Backlit Stained-Glass Stage
|  |     |  ◆   \  /\   |  <- ray   |  | (12px side margins)
|  |      \______\/__\__/           |  |
|  '--------------------------------'  |
+--------------------------------------+
| [▶] [Sweep⇄] [===●==== 4.0s] [0°]   | 56px  Ray Controls Bar
+--------------------------------------+
| Cathedral ▾               C4 · Pent  | 20px  Compact Palette / Scale strip
| [○1][◇2][○3][◇4][✦5][◇6][✦7][✦8]    | 44px  8 Glass Swatches (40x44px each)
+--------------------------------------+
| [✎Draw] [⬚Edit] [◉Tint] [↶Undo] [⋯] | 64px  Tool Tray (48x48px min targets)
+--------------------------------------+ +20px safe-area bottom
```

### Desktop Studio (`1280×800px`, centered `1240px` max-width)
```text
+----------------------------------------------------------------------------+ 1280px
| GLASSWRIGHT        [✦ Daily: "Winter Rose" · 6/10 · Free Play]   [▦][↑][🔊] | 56px
+--------------------+----------------------------------+--------------------+
| COMMISSION         |                                  | TOOLS              |
| "Winter Rose"      |   .--------------------------.   | [✎ Draw] [⬚ Edit]  |
| Cold light through |   |      /\                  |   | [◉ Tint] [✕ Del]   |
| six frozen petals. |   |   __/  \____     ●angle  |   | [↶ Undo] [↷ Redo]  |
| Scale: Dorian · D4 |   |  /    \     \            |   |--------------------|
| Limit: 6/10 panes  |   | |      \  /\ |           |   | RAY CONTROLS       |
|--------------------|   |  \______\/__/            |   | [▶ Play]  4.0s     |
| PALETTE            |   |          \ ray           |   | [Sweep ⇄ | Radial✦]|
| [Cathedral ▾]      |   '--------------------------'   | [====●=======]     |
| [○1 Cobalt] [◇2]   |          640 x 640px             |     .---.          |
| [○3 Emerld] [◇4]   |     (44px stone surround)        |    (  ↗  ) 120px   |
| [✦5 Amber ] [◇6]   |                                  |     '---' compass  |
| [✦7 Teal  ] [✦8]   |                                  |--------------------|
|--------------------|                                  | SCALE & ROOT       |
| 6/10 Panes · 3 Lit |                                  | [Pentatonic ▾][C4▾]|
+--------------------+----------------------------------+--------------------+
  260px Left Rail                720px Stage                260px Right Rail
```

### Overlays & Secondary Surfaces
- **Daily Commission Banner**: On mobile, tapping the `44px` pill expands an overlaid `124px` glass card (never pushes stage) displaying `title`, `blurb`, `scale`/`root`, `maxPanes` progress (`6/10`), and a `Commission / Free Play` toggle. Disallowed colours dim to `25%` opacity with a lock icon.
- **Gallery** (mobile: `82%`-height bottom sheet; desktop: `880×620px` modal): Header with `+ New Blank` and `Today's Commission`. Responsive grid (`2 cols` at `164×164px` mobile; `4 cols` desktop) of live miniature SVG windows showing title, date, pane count, and quick actions (`Open`, `Duplicate`, `Delete`). Persisted in `localStorage` (`glasswright.saves.v1`).
- **Export Sheet** (mobile: `460px` bottom sheet; desktop: `520px` centered modal): Live `9:16` preview (`158×280px` mobile / `202×360px` desktop), toggle `Show title & date`, one-tap copy box prefilled from `Commission.shareCaption`, and primary CTAs: **`Save PNG Card (1080×1920)`** and **`Record Loop Clip (WebM)`** (turns into a circular progress indicator during real-time loop capture).

---

## 4. Interaction & First-Run Onboarding

### Drawing a Pane (Unified Hybrid `Draw` Tool)
- **Tap points (precision)**: Tap `≥3` vertices (min spacing `0.035` unit / `~13px` mobile). Live dashed `#e6b966` preview connects points. Close by tapping within `24px` of vertex 0 (pulses `r=12px` gold halo), double-tapping, or tapping a floating `Close Pane` chip (`44px` tall, appears at `≥3` points).
- **Freehand drag-snap (expressive)**: Press-and-drag a stroke (`>48px` travel); on release, Douglas-Peucker simplification (`ε = 0.022`) snaps it into a clean `3–8` vertex polygon. Self-intersecting strokes auto-repair to their convex hull so `Pane.points` always satisfies `src/types.ts`.
- **Magnetic snapping**: Vertices snap within `18px` (`0.048` unit) to existing vertices, `12px` to existing pane edges, and `10px` to frame borders (`0`, `1`) or midlines (`0.5`), confirmed by a `10px` gold diamond flash.

### Edit, Recolour, Delete & Undo
- **Select**: Tap a pane in `Edit` tool (or `300ms` long-press in `Draw`). Lead outlines in `#e6b966`; vertices expose `12px` visual handles with **`44×44px` invisible hit targets**.
- **Move & Reshape**: Drag interior to translate (clamped to `[0,1]`, snapping vertices to neighbors); drag vertex handle to reshape (self-crossing moves reject with a `180ms` `#d95858` lead flash). Two-finger pinch on a selected pane scales around centroid.
- **Recolour**: Tapping any palette swatch recolours the selected pane immediately and previews its note softly. The `Tint` tool paints any tapped pane in 1 tap.
- **Delete**: Contextual `44×44px` trash chip appears below the stage when selected, `Delete`/`Backspace` on desktop, or dragging a pane `>24px` outside the frame.
- **Undo / Redo**: `40`-step immutable `Window` history (`Cmd/Ctrl+Z`, `Cmd/Ctrl+Shift+Z`, tray `Undo` button). Continuous drags coalesce into 1 step on `pointerup`.
- **Touch Ergonomics**: Every control `≥44×44px` (`48×48px` in tool tray). On `pointerType === 'touch'`, dragging a vertex applies a `+28px` vertical visual offset so fingers never cover snap targets. `touch-action: none` on the stage prevents iOS scroll/bounce.

### First-Run 20-Second Onboarding (Zero Modals)
- **0–3s**: Opens with a pre-built 3-pane starter triad (*Morning Shard*: Cobalt `pad`, Ruby `pluck`, Amber `bell`) while the ray sweeps silently. One translucent pill over the lower stage: **"Tap anywhere to hear the light"** (unlocks Web Audio).
- **3–8s**: First tap starts audio; the starter chord rings out. A pulsing 3-dot ghost triangle appears in an open quadrant: **"Tap 3 corners or drag to cut a pane"** (`Draw` + unused bright colour active).
- **8–16s**: Closing the first pane snaps its lead in with a chime burst; the next ray pass lights it. Hint shifts for 4s: **"Drag the gold sun to tilt the ray"**, pulsing the frame's angle handle.
- **16–20s**: Hint fades (`localStorage` `glasswright.onboarded = 1`); the Daily Commission pill gives one gentle brass pulse. Tapping `Skip` dismisses at any moment.

---

## 5. Motion & Sound Design

### Ray Look & States
- **`sweep` mode**: Warm-white light beam (`#fff8e6`, `3px` core, `14px` leading feather, `38px` trailing wake, subtle prismatic fringes `+3px` `#7ce8ff` at `18%` and `-3px` `#ffd278` at `22%`) perpendicular to `ray.angle`, crossing `[0,1]×[0,1]` over `periodSec` (`2.0–12.0s`, default `4.0s`).
- **`radial` mode**: Rotating sun-spoke anchored at `(0.5, 0.5)` sweeping `0 → 2π` clockwise from `ray.angle`, with an `18px` gilded central oculus and `18°` trailing light fan (`opacity 0.16 → 0`).
- **Angle Handle**: `14px` brass sun-pip (`44px` touch area) on the outer bezel rotates `ray.angle` live.
- **Note-Hit Animation**: On trigger (`0–40ms`), pane luminance jumps `+45%`, a white intersection chord flashes along the ray (`opacity 0.55`), and the outer stone wall catches a `24px`-blurred coloured caustic (`opacity 0.28`). Decay follows `exp(-3.2 * t / durationSec)` without scaling geometry (`bell` adds a `6Hz`, `4%` shimmer; `pad` rises over `120ms`).
- **Idle / Paused**: Ray dims to a `1.5px` dashed `#e6b966` guide (`opacity 0.35`); aperture backlight breathes slowly (`0.08Hz`, `±3%` brightness).

### Sound Design (Pure Web Audio Synthesis)
- **Scale-Locked Harmony**: All notes quantize to `Window.scale` + `Window.root` (default `pentatonic`, `C4 = 60` so any drawing sounds consonant). Pane area `a ∈ [0.005, 0.5]` maps to `durationSec = clamp(0.22 + 2.4 * sqrt(a), 0.25, min(2.8, 0.85 * periodSec))`. Chord span sets `velocity ∈ [0.35, 0.92]` so tiny accidental slivers whisper.
- **3 Octave-Tiered Glass Voices** (prevents low-mid mud):
  - `pad` (`root - 12`, degrees `0, 2`): Dual detuned sine/triangle (`±6¢`) + soft 2nd harmonic → `900Hz` low-pass, `90ms` attack, `650ms` release.
  - `pluck` (`root`, degrees `1, 3, 5`): Sine carrier + `3:1` FM transient (`45ms` decay) + `8ms` bandpass click at `2.4kHz`.
  - `bell` (`root + 12`, degrees `4, 6, 7`): Additive cylindrical-glass partials (`1.0×`, `2.76×` `-14dB`, `5.40×` `-22dB`), `4ms` attack, crystalline decay.
- **Cathedral Reverb & Mix Safety**: Procedural stereo impulse response (`2.4s` decay, `22ms` pre-delay, highs damped `>4.2kHz`; wet sends: `28%` pluck, `38%` bell, `42%` pad). Hard `16`-voice cap (steals quietest/oldest), `60ms` per-pane retrigger guard, `DynamicsCompressorNode` (`-14dB` threshold, `4:1`, `12dB` knee), and `-1dBFS` ceiling limiter.

---

## 6. Share & Export Look (`1080×1920px`, 9:16)

Both exports render procedurally on an offscreen Canvas 2D with identical Reels/TikTok safe framing (`≥150px` top margin, `≥300px` bottom margin, `80px` side margins):

- **Backdrop**: `#151221` → `#09080e` stone gradient, subtle `2%` procedural monochrome grain, and a coloured caustic floor-wash beneath the frame (`y: 1360..1580px`, `opacity 0.22`, `blur 60px`).
- **Top Header (`y: 180..320px`)**: `24px` tracked uppercase label (`DAILY COMMISSION · YYYY-MM-DD` or `ORIGINAL WINDOW`, `#9e96ad`) over `52px` Fraunces title (`#f2ece1`).
- **Hero Window (`920×920px` at `x: 80, y: 390..1310px`)**: Full leaded glass + ray + bloom inside a `12px` bevelled stone bezel (`#221f2e` / `#0e0c14`).
- **Footer (`y: 1440..1600px`)**: `24px` tabular spec strip (`PENTATONIC · C4 · 4.0s · 9 PANES`, `#9e96ad`), mini row of coloured dots used in the window, and `26px` Fraunces `✦ GLASSWRIGHT` mark (`#e6b966`, `72%` opacity).
- **PNG Card**: Frozen at peak-harmony timestamp `t*` (cycle moment maximizing simultaneous lit pane area) so the static image showcases active ray bloom.
- **Loop Clip (`WebM`)**: `30fps` (`1080×1920`, adaptive `720×1280` if frame time `>24ms`), `VP9/Opus` (fallback `VP8`), capturing `Canvas.captureStream(30)` + Web Audio `MediaStreamDestination`. Uses a `1-cycle` silent pre-roll to seed reverb tails, then records `2× periodSec` (or `1×` if `periodSec ≥ 6s`) for a seamless `6–12s` loop. Where `MediaRecorder` lacks WebM support (e.g., iOS Safari), cleanly offers **PNG Card + `.wav` Loop** instead.

---

## 7. Top 10 Taste & Usability Risks & Mitigations

| # | Risk | Mitigation |
|---|---|---|
| **1** | **Silent mobile audio (autoplay lock)** | Unlock `AudioContext.resume()` on first pointer gesture; pulse muted pill while locked; run visual ray bloom immediately so the canvas feels alive. |
| **2** | **Harsh dissonance on dense/overlapping panes** | Default to `pentatonic`; separate voices by octave (`-12`/`0`/`+12`); attenuate velocity when `>4` notes hit within `40ms`; enforce `16`-voice cap + compressor. |
| **3** | **Clumsy polygon drawing on `390px` touchscreens** | Support both tap-points and freehand drag-snap; `44×44px` vertex hitboxes; `24px` start-vertex close halo; `+28px` touch offset prevents finger occlusion. |
| **4** | **Flat "vector clipart" look** | Require full 5-layer recipe (angled gradient, inner edge shadow, shared `feTurbulence` glass striae, `screen` overlap, double-stroke bevelled lead + solder beads). |
| **5** | **Mobile GPU lag (`<30fps`) from SVG filters** | Ban per-pane filters; share ONE clipped noise `<g>` and ONE blurred lit-bloom `<g>`, animating only opacity/lightweight paths during sweep. |
| **6** | **Degenerate or self-intersecting polygons crashing engine** | Discard slivers (`area < 0.0008`) with subtle toast; prune points `< 0.015` apart; auto-convert self-intersecting draws to convex hull; block crossing vertex drags. |
| **7** | **Daily Commission constraints feeling punitive or hidden** | Keep all 8 swatch slots fixed (dim disallowed ones to `25%` + lock icon); display live `panes/maxPanes` counter; allow 1-tap toggle to Free Play without wiping work. |
| **8** | **Broken video export on Safari / slow phones** | Feature-detect `MediaRecorder` MIME support up front; drop export to `720×1280` if frame render `>24ms`; fall back gracefully to `PNG Card` + `.wav` loop. |
| **9** | **Reels/TikTok UI covering card typography** | Enforce `150px` top and `300px` bottom safe zones on all `1080×1920` exports (`y: 180..1600px` content bounds). |
| **10** | **Lost work or `localStorage` quota overflow** | Auto-save working draft (`glasswright.draft.v1`, `400ms` debounce); cap gallery at `36` windows (`~120KB` JSON total since zero rasters) with versioned schema & clear cap notice. |