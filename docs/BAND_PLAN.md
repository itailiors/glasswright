# Glasswright band plan (v2, after grilling + red-team)

Goal: the "I made this" feeling Reharm gives. Draw a window, tap, and a full loop (chords, arp, bass, drums) is already
grooving. You tweak, you don't build from silence. Music red-team notes with step tables: `docs/BAND_REDTEAM_MUSIC.md`.

## Decisions (agreed with Itai)
- Full loop from the first second; the band is AUTOMATIC from the window's chords. Drums/bass are not drawn.
- Synthesized in Web Audio, no sample files. Chord voices get richer synths first (Rhodes-like FM, soft pad, pluck).
- Tempo = BPM + loop length in bars (2 or 4), 4/4 only. Ray period derived: bars * 4 * 60 / bpm.
- Styles (6): Lo-fi (default), House, Neo-soul, Trap, Pop, Ambient. A style sets BPM, swing, drum/bass/arp patterns,
  default chord style.
- ONE compact band row: Style, BPM, layer toggles (Chords/Arp/Bass/Drums, applied on the NEXT bar), Variation, Drop.
- Variation = step through 4 named feels per style (e.g. Dusty / Late night / Rainy / Float) changing drum ghosts,
  bass rhythm and arp pattern; `Groove.feel` replaces the random seed (a small `humanize` seed stays for micro-timing).
- Drop button: band cuts for one bar and slams back in.
- Chord timeline for the band (bass + arp): the loop is split into 2-beat SLOTS (8 in a 4-bar loop). Each slot takes
  the chord of the most prominent pane (largest area, then top z-order) that hits inside it; empty slots hold the
  previous chord; the last chord wraps to loop start. The player's own panes still play every chord hit (quantized).
- Chord Style: Block, Arp up, Up-down, Outside-in, Broken; default from the Style.
- Chord and arp hits snap to the 16th grid with the style's swing, quantized per chord hit BEFORE the micro-strum
  (strum stays inside 0.4 * slot).
- Bass = sub + a quiet filtered upper-harmonic layer so it is audible on phone/laptop speakers.
- First tap unlocks audio AND starts the band. New lo-fi starter: ii9-V13-Imaj9-vi9 style progression (not I-V-vi-IV).
- Band is visible in the window, visual only: bezel pulses on kick, low glow follows the bass note, hats flicker.
- Export: multi-track Format 1 MIDI at the window's BPM (chords, arp, bass, drums on ch 10) + WAV bounce of the loop.
- Old saves/drafts migrate to Lo-fi defaults.
- M1 = band engine + BPM/bars + Lo-fi + House + chord styles + band row + Variation + Drop (Itai listens). M2 = Trap,
  Neo-soul, Pop, Ambient + visuals + export. Batch D (review, ship) after M2.

## Contract (orchestrator writes first, B0; agents read only)
- `Groove = { style: StyleId; bpm: number (60..160); bars: 2|4; layers: {chords,arp,bass,drums: boolean};
  chordStyle: ChordStyleId; feel: 0|1|2|3; humanize: number }`; `GlassWindow.groove: Groove`. `ray.periodSec` stays in the type but
  is derived by `periodFor(groove)`; MAX period raised 12 s -> 16 s.
- `src/groove.ts` (mine): defaults, STYLES metadata, `periodFor`, `normalizeWindow` (runs BEFORE `windowIsValid`
  everywhere: draft load, gallery load, daily check, starters). `cloneWindow` and `saveDraft` must copy `groove`.
- `NoteEvent.layer: 'chords'|'arp'|'bass'|'drums'`; VoiceId adds kick, snare, hat, clap, sub, rhodes. Drum notes use GM
  drum numbers in `midi`.
- `computeChordHits(win)` exported from src/engine: `{ timeSec, rootMidi, pitchClasses, midis, paneId, area, z }`
  (dedupes same-slot hits, top z wins). `computeAll(win)` (src/band) = chords + arp + bass + drums, sorted, quantized.
  The audio engine, litAt/render and the video clip ALL consume `computeAll`.
- `DrawOptions.bandPulse?: { kick: number; bass: number; hat: number }`. `renderWindowOffline` exported from src/audio.

## Audio graph rules
- Two buses: chord/arp bus (110 Hz high-pass, reverb, glue compressor) and rhythm bus (kick, drums, sub bass: 30 Hz high-pass,
  fast limiter, light dry send). Master ceiling after both. The sub-120 Hz self-test checks the chord bus only.
- Voice budgets: chords/arp 24, bass 2 (mono), drums 14, total 40. Drum retrigger guard 15 ms keyed layer:pane:midi.
  Steal protection never drops a kick or bass note.
- Live BPM change keeps phase fraction; live `bars` change keeps beat position modulo the new period; on change reset
  `scheduledUntil` and cancel unstarted future voices.
- WAV: render 2 cycles offline, keep the second (seamless, reverb tail included).

## Jobs
| Job | Owner | Output |
|---|---|---|
| B0 | me | contract, `src/groove.ts`, migration wired into drafts/gallery/daily, new lo-fi starter |
| B1 Band engine | pro-orchestrator-neon | `src/band/**` + `computeChordHits`: slots, bass (Lo-fi + House), drums, arp, quantize + swing, feels, Drop, `computeAll`, tests |
| B2 Audio | pro-orchestrator-neon | `src/audio/**`: drum synths, sub + harmonic bass, Rhodes FM + pad, two buses, budgets, retrigger, live tempo/bars changes, band `lab.html`, offline tests |
| B3 UI | pro-orchestrator-neon | `src/ui/**`: band row, BPM/bars, chord style, Variation, Drop, next-bar toggles, first-tap starts band |
| M1 checkpoint | Itai listens | |
| B4 Styles | neon | Trap, Neo-soul, Pop, Ambient tables + tests |
| B5 Visuals | pro-orchestrator-neon | `src/render/**`: bezel kick pulse, bass glow, hat sparks, reduced-motion safe |
| B6 Export | pro-orchestrator-neon | `src/gallery/**`: Format 1 MIDI, WAV bounce, clip uses `computeAll` |

## M1 listening checklist
- Does the first 10 seconds after the first tap feel like a track? Does Variation change the feel in a musical way?
- Is the bass audible on phone/laptop speakers and not boomy? Do chord changes stay calm in a dense 12-pane window?
- Does Drop feel good? Do layer toggles land on the bar?
