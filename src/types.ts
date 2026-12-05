/**
 * Shared contract between engine, audio, render, ui, gallery and content.
 * Hand-written by the orchestrator; agy jobs READ this and must not edit it (ask for a change instead).
 * Coordinates live in a unit square: x, y in [0, 1], origin top-left. Angles are radians. Times are seconds.
 *
 * Ownership rules (read these):
 * - Engine owns the FINAL sounding pitch: NoteEvent.midi is exactly what plays. Audio never transposes.
 * - Panes are strictly back-to-front z-order: panes[0] is the bottom layer.
 * - One renderer: render/drawWindow draws to a Canvas 2D context for screen, PNG and video alike.
 */

export type Point = { x: number; y: number };

/** Chord-layer voices (glass colours map to these) plus band voices (drums, bass) used by the band layers. */
export type VoiceId = 'bell' | 'pad' | 'pluck' | 'rhodes' | 'kick' | 'snare' | 'hat' | 'clap' | 'sub';

/** Which musical layer a NoteEvent belongs to. Missing means 'chords'. */
export type Layer = 'chords' | 'arp' | 'bass' | 'drums';

/** One of the 8 fixed glass slots (c0..c7). Concrete values live in src/palette.ts. */
export type GlassColor = {
  id: string;
  name: string;
  hex: string;
  /** 0-based scale degree this colour plays (wraps across octaves inside the scale). */
  degree: number;
  voice: VoiceId;
};

export type Pane = {
  id: string;
  /** Closed simple polygon, 3..12 points, any winding. May be concave. */
  points: Point[];
  colorId: string;
};

/**
 * CHORD MODEL (v2): the window's key is a 7-note mode. Each glass colour is a CHORD, not a note:
 * c0..c6 = the diatonic chord on scale degree I..VII of the mode; c7 = a borrowed chord (modal interchange:
 * bVII in major/lydian/mixolydian, V (major) in minor/dorian/phrygian). A pane plays its colour's chord.
 * Pane centroid y picks the voicing/inversion (higher on the window = higher voicing).
 */
export type ScaleId = 'major' | 'minor' | 'dorian' | 'lydian' | 'mixolydian' | 'phrygian';

/** How many chord tones: triads, 7ths (4 notes) or 9ths (5 notes). */
export type Richness = 'triad' | 'seventh' | 'ninth';

/** Sweep only (radial mode was cut from v1). `angle` is the direction the ray travels. */
export type Ray = { periodSec: number; angle: number };

/**
 * BAND MODEL: a loop is `bars` bars of 4/4 at `bpm`. The ray sweeps the window once per loop, so
 * ray.periodSec is DERIVED (src/groove.ts periodFor) and kept in the type only for compatibility.
 * The band (bass, drums, arp) is generated from the window's chords; see docs/BAND_PLAN.md.
 */
export type StyleId = 'lofi' | 'house' | 'neosoul' | 'trap' | 'pop' | 'ambient';
export type ChordStyleId = 'block' | 'arpUp' | 'upDown' | 'outsideIn' | 'broken';

export type Groove = {
  style: StyleId;
  /** 60..160 */
  bpm: number;
  bars: 2 | 4;
  /** Layer toggles; the audio engine applies changes on the next bar. */
  layers: { chords: boolean; arp: boolean; bass: boolean; drums: boolean };
  chordStyle: ChordStyleId;
  /** 0..3: which of the style's 4 named feels (Variation steps through them). */
  feel: 0 | 1 | 2 | 3;
  /** Seed for deterministic micro-timing/velocity humanize. */
  humanize: number;
};

export type GlassWindow = {
  version: 1;
  panes: Pane[];
  scale: ScaleId;
  /** MIDI note of the key's tonic (e.g. 60 = C4). */
  root: number;
  richness: Richness;
  groove: Groove;
  /** periodSec is derived from groove (bars * 4 * 60 / bpm); angle is the sweep direction. */
  ray: Ray;
};

/** One chord hit by a pane after quantizing to the grid (before strum). Used by the band and the engine. */
export type ChordHit = {
  paneId: string;
  /** Quantized start in seconds within the loop. */
  timeSec: number;
  rootMidi: number;
  pitchClasses: number[];
  /** Voiced chord tones, ascending. */
  midis: number[];
  /** Pane area (unit square) and z index (higher = on top), for picking the most prominent pane per slot. */
  area: number;
  z: number;
  symbol: string;
};

/** Description of the chord a colour plays in a given window. */
export type ChordInfo = {
  colorId: string;
  /** Roman numeral with quality, e.g. 'Imaj7', 'ii7', 'V7', 'bVIImaj7'. */
  symbol: string;
  /** Concrete name in the window's key, e.g. 'Cmaj7', 'Dm7'. */
  name: string;
  /** Pitch classes 0..11, chord root first. */
  pitchClasses: number[];
};

/** One note triggered where the ray crosses one contiguous stretch of one pane. */
export type NoteEvent = {
  paneId: string;
  /** Seconds from the start of a ray cycle, 0 <= timeSec < ray.periodSec. */
  timeSec: number;
  durationSec: number;
  /** Final sounding MIDI note (one chord tone), voiced into [52, 84]. Nothing plays below E3. */
  midi: number;
  velocity: number; // 0..1
  voice: VoiceId;
  /** Roman-numeral symbol of the chord this tone belongs to (same for every tone of one chord hit). */
  chord?: string;
  /** Musical layer; missing means 'chords'. Drum events use General MIDI drum numbers in `midi` (kick 36, snare 38, clap 39, hat 42). */
  layer?: Layer;
};

/** Which panes are lit at a moment, for rendering. intensity 0..1 decays after a hit. */
export type RayHit = { paneId: string; intensity: number };

/** A window saved in the gallery. */
export type SavedWindow = {
  id: string;
  title: string;
  /** ISO timestamp. */
  savedAt: string;
  /** YYYY-MM-DD of the commission it answers, or null for free play. */
  commissionDate: string | null;
  window: GlassWindow;
};

/** A daily commission. Date is the player's LOCAL calendar date. */
export type Commission = {
  /** YYYY-MM-DD */
  date: string;
  title: string;
  blurb: string;
  scale: ScaleId;
  root: number;
  maxPanes: number;
  allowedColorIds: string[];
  shareCaption: string;
};

/* ---- function contracts (stubs exist so every job compiles from day one) ---- */

/** engine: all notes for one ray cycle, sorted by timeSec. Pure. */
export type ComputeNotes = (win: GlassWindow) => NoteEvent[];

/** band: every note of one loop: chords + arp + bass + drums, quantized and swung, sorted by timeSec. Pure. */
export type ComputeAll = (win: GlassWindow) => NoteEvent[];

/** engine: the chord a colour plays in this window. Pure. */
export type ChordFor = (win: GlassWindow, colorId: string) => ChordInfo;

/** engine: chord hits of one loop, grid-quantized, before strum; same-slot duplicates removed (top z wins). Pure. */
export type ComputeChordHits = (win: GlassWindow) => ChordHit[];

/** engine: other colours that can replace `colorId` in this window, best first (shared tones / same function). Pure. */
export type Substitutions = (win: GlassWindow, colorId: string) => string[];

/** engine: reharmonise the whole window: returns a copy with colours swapped for substitutions, deterministic per seed. */
export type Reharm = (win: GlassWindow, seed: number) => GlassWindow;

/** engine: panes lit at ray phase t in [0, periodSec), with decay from recent hits. Pure. */
export type LitAt = (win: GlassWindow, t: number) => RayHit[];

/** audio: plays notes on a Web Audio clock; the ray phase is derived from this same clock. */
export interface AudioEngine {
  /** Must be called from a user gesture. Resolves once the context is running. */
  unlock(): Promise<void>;
  setMuted(muted: boolean): void;
  /** Start looping the window from phase 0. Edits take effect via update() without a phase jump. */
  start(win: GlassWindow): void;
  update(win: GlassWindow): void;
  stop(): void;
  /** Current ray phase in [0, periodSec), from the audio clock. */
  phase(): number;
  /** Play one note now (used when tapping a swatch). */
  preview(midi: number, voice: VoiceId, velocity?: number): void;
  /** For video export: a stream of the master bus. */
  mediaStream(): MediaStream | null;
  /** Band cuts out for one bar then slams back in (starts at the next bar line). */
  drop(): void;
  /** Smoothed 0..1 energies of the band right now, for visuals (kick, bass, hat). Zero when stopped. */
  bandPulse(): BandPulse;
  /** Stop, remove listeners and close the audio context. The engine is unusable afterwards. */
  dispose(): void;
}

export type BandPulse = { kick: number; bass: number; hat: number };

export type DrawOptions = {
  width: number;
  height: number;
  hits: RayHit[];
  /** Ray position in [0, 1] along its travel direction, for drawing the beam. */
  rayPos: number;
  selectedPaneId?: string | null;
  /** Reduced motion: no flashes, static beam. */
  reducedMotion?: boolean;
  /** Band energies for the kick pulse / bass glow / hat sparks; omit for none. Ignored when reducedMotion. */
  bandPulse?: BandPulse;
};

/** render: draws the whole window to a Canvas 2D context. Deterministic given its inputs. */
export type DrawWindow = (ctx: CanvasRenderingContext2D, win: GlassWindow, opts: DrawOptions) => void;
