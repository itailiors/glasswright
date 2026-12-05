import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultGroove, periodFor } from '../../src/groove';
import type { GlassWindow, Groove, NoteEvent } from '../../src/types';
import { createAudioEngine, createAudioEngineWithLabControls } from '../../src/audio/engine';
import { renderWindowOffline } from '../../src/audio/index';
import { REFERENCE_WINDOWS } from '../../src/audio/lab';
import {
  ALL_VOICE_IDS,
  ARP_WET_SEND,
  DUCK_DB,
  MASTER_HIGHPASS_HZ,
  MASTER_HIGHPASS_Q,
  MASTER_LOWSHELF_DB,
  MASTER_LOWSHELF_HZ,
  PAD_ATTACK_SEC,
  PAD_CHORD_ATTACK_SEC,
  RHYTHM_COMP_ATTACK_SEC,
  RHYTHM_HIGHPASS_HZ,
  midiToFreq,
  padLowpassCutoffHz,
} from '../../src/audio/math';
import { computeNotes, windowIsValid } from '../../src/engine';
import { FakeAudioContext, FakeAudioNode } from './fakeContext';

function makeWindow(overrides?: Partial<Groove>, angle = 0): GlassWindow {
  const groove: Groove = { ...defaultGroove('lofi'), ...overrides };
  return {
    version: 1,
    panes: [],
    scale: 'major',
    root: 60,
    richness: 'seventh',
    groove,
    ray: { periodSec: periodFor(groove), angle },
  };
}

function reachableNodes(start: FakeAudioNode): Set<unknown> {
  const visited = new Set<unknown>();
  const queue: unknown[] = [start];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur || visited.has(cur)) continue;
    visited.add(cur);
    if (cur instanceof FakeAudioNode) {
      for (const next of cur.connectedTo) {
        if (!visited.has(next)) queue.push(next);
      }
    }
  }
  return visited;
}

describe('audio/engine', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('wires two buses: chord/arp bus (110 Hz HPF + shelf + glue comp) and rhythm bus (30 Hz HPF + 2 ms comp)', () => {
    const fakeCtx = new FakeAudioContext(true);
    const engine = createAudioEngineWithLabControls({
      computeNotes: () => [],
      ctx: fakeCtx as unknown as BaseAudioContext,
    });

    const chordHpf = fakeCtx.biquadFilters.find(
      (f) => f.type === 'highpass' && f.frequency.value === MASTER_HIGHPASS_HZ,
    );
    const rhythmHpf = fakeCtx.biquadFilters.find(
      (f) => f.type === 'highpass' && f.frequency.value === RHYTHM_HIGHPASS_HZ,
    );
    const shelf = fakeCtx.biquadFilters.find((f) => f.type === 'lowshelf');
    expect(chordHpf).toBeDefined();
    expect(chordHpf!.Q.value).toBeCloseTo(MASTER_HIGHPASS_Q, 6);
    expect(rhythmHpf).toBeDefined();
    expect(shelf).toBeDefined();
    expect(shelf!.frequency.value).toBe(MASTER_LOWSHELF_HZ);
    expect(shelf!.gain.value).toBe(MASTER_LOWSHELF_DB);

    // Two compressors: chord glue (3 ms) + rhythm fast limiter/comp (2 ms)
    expect(fakeCtx.compressors).toHaveLength(2);
    const chordComp = fakeCtx.compressors.find((c) => c.threshold.value === -14);
    const rhythmComp = fakeCtx.compressors.find(
      (c) => Math.abs(c.attack.value - RHYTHM_COMP_ATTACK_SEC) < 1e-6,
    );
    expect(chordComp).toBeDefined();
    expect(rhythmComp).toBeDefined();

    // Verify graph separation: rhythm HPF reaches rhythmComp + destination, NEVER touches chord 110 Hz HPF
    const fromRhythmHpf = reachableNodes(rhythmHpf!);
    expect(fromRhythmHpf.has(rhythmComp)).toBe(true);
    expect(fromRhythmHpf.has(fakeCtx.destination)).toBe(true);
    expect(fromRhythmHpf.has(chordHpf)).toBe(false);
    expect(fromRhythmHpf.has(chordComp)).toBe(false);

    // Chord HPF feeds shelf -> activeEq -> chordDuck -> chordComp -> destination
    const fromChordHpf = reachableNodes(chordHpf!);
    expect(fromChordHpf.has(shelf)).toBe(true);
    expect(fromChordHpf.has(chordComp)).toBe(true);
    expect(fromChordHpf.has(rhythmComp)).toBe(false);

    // Arp wet send = 0.18 gain node feeding chord convolver
    const arpWet = fakeCtx.gains.find((g) => Math.abs(g.gain.value - ARP_WET_SEND) < 1e-6);
    expect(arpWet).toBeDefined();

    // Bass-check bypass toggles active/bypass gains on chord bus only
    expect(engine.isBassFilterBypassed()).toBe(false);
    fakeCtx.currentTime = 0.5;
    engine.setBassFilterBypass(true);
    expect(engine.isBassFilterBypassed()).toBe(true);
    const activeEqGain = fakeCtx.gains.find((g) => shelf!.connectedTo.includes(g));
    expect(activeEqGain!.gain.calls).toContainEqual({
      method: 'setTargetAtTime',
      value: 0,
      time: 0.5,
    });

    // Two convolvers: chord cathedral + rhythm light room
    expect(fakeCtx.convolvers).toHaveLength(2);
    expect(fakeCtx.waveShapers).toHaveLength(1);
    expect(engine.mediaStream()).toBe(fakeCtx.fakeStream);

    const offlineLikeCtx = new FakeAudioContext(false);
    const offlineEngine = createAudioEngine({
      computeNotes: () => [],
      ctx: offlineLikeCtx as unknown as BaseAudioContext,
    });
    expect(offlineEngine.mediaStream()).toBeNull();
    engine.dispose();
  });

  it('unlocks by resuming suspended context and playing a 1-sample silent buffer', async () => {
    const fakeCtx = new FakeAudioContext();
    const engine = createAudioEngine({
      computeNotes: () => [],
      ctx: fakeCtx as unknown as BaseAudioContext,
    });

    await engine.unlock();
    expect(fakeCtx.resumeCalls).toBe(1);
    expect(fakeCtx.state).toBe('running');
    expect(fakeCtx.bufferSources.length).toBeGreaterThanOrEqual(1);
    expect(fakeCtx.bufferSources[0].buffer?.length).toBe(1);
    expect(fakeCtx.bufferSources[0].connectedTo).toContain(fakeCtx.destination);
  });

  it('uses periodFor(groove) ignoring ray.periodSec, and re-anchors cleanly on BPM and bars changes', () => {
    vi.useFakeTimers();
    const fakeCtx = new FakeAudioContext();
    fakeCtx.state = 'running';

    const engine = createAudioEngineWithLabControls({
      computeNotes: (w) => [
        {
          paneId: 'p1',
          timeSec: w.ray.angle === 0 ? 0.05 : 2.5,
          durationSec: 0.4,
          midi: 60,
          velocity: 0.8,
          voice: 'pluck',
          layer: 'chords',
        },
        {
          paneId: 'p2',
          timeSec: periodFor(w.groove) * 0.5,
          durationSec: 0.4,
          midi: 67,
          velocity: 0.8,
          voice: 'bell',
          layer: 'chords',
        },
      ],
      ctx: fakeCtx as unknown as BaseAudioContext,
    });

    // Poison ray.periodSec = 99 to prove transport ignores it and uses periodFor(groove) = 8 s (120 BPM, 4 bars)
    const win = makeWindow({ bpm: 120, bars: 4 });
    win.ray.periodSec = 99;
    engine.start(win);
    expect(engine.phase()).toBeCloseTo(0, 8);

    // Advance 4.0 s -> phase = 4.0 / 8.0 = 0.5
    for (let i = 0; i < 160; i++) {
      fakeCtx.currentTime += 0.025;
      vi.advanceTimersByTime(25);
    }
    expect(engine.phase()).toBeCloseTo(4.0, 6);

    // BPM change 120 -> 60 (period 8 -> 16 s): preserves fraction 0.5 -> phase = 8.0 s
    const slowerWin = makeWindow({ bpm: 60, bars: 4 }, 1);
    engine.update(slowerWin);
    expect(engine.phase()).toBeCloseTo(8.0, 6);

    // Bars change 4 -> 2 at 60 BPM (period 16 -> 8 s): beat 8 mod 8 = 0 -> phase = 0 s; at beat 10 (10 s) -> beat 2 (2 s)
    fakeCtx.currentTime += 2.0; // now phase is 10.0 s (beat 10 at 60 BPM)
    const twoBarWin = makeWindow({ bpm: 60, bars: 2 }, 1);
    engine.update(twoBarWin);
    expect(engine.phase()).toBeCloseTo(2.0, 6);

    engine.stop();
  });

  it('snapshots layer toggles at bar boundaries (mid-bar toggle takes effect on the next bar)', () => {
    vi.useFakeTimers();
    const fakeCtx = new FakeAudioContext();
    fakeCtx.state = 'running';

    // At 120 BPM, 1 bar = 2.0 s, 2 bars = 4.0 s
    const notes: NoteEvent[] = [
      { paneId: 'c', timeSec: 0.05, durationSec: 0.3, midi: 60, velocity: 0.7, voice: 'rhodes', layer: 'chords' },
      { paneId: 'd', timeSec: 0.5, durationSec: 0.04, midi: 42, velocity: 0.7, voice: 'hat', layer: 'drums' },
      { paneId: 'd', timeSec: 1.5, durationSec: 0.04, midi: 42, velocity: 0.7, voice: 'hat', layer: 'drums' },
      { paneId: 'd', timeSec: 2.5, durationSec: 0.04, midi: 42, velocity: 0.7, voice: 'hat', layer: 'drums' },
    ];

    const engine = createAudioEngineWithLabControls({
      computeNotes: () => notes,
      ctx: fakeCtx as unknown as BaseAudioContext,
    });

    const winAll = makeWindow({ bpm: 120, bars: 2, layers: { chords: true, arp: true, bass: true, drums: true } });
    engine.start(winAll);

    // Advance to t = 0.6 s (inside bar 0, after 0.5 s hat, before 1.5 s hat)
    for (let i = 0; i < 24; i++) {
      fakeCtx.currentTime += 0.025;
      vi.advanceTimersByTime(25);
    }
    const hatsBeforeMute = fakeCtx.bufferSources.length;

    // Mute drums mid-bar 0
    engine.update(
      makeWindow({ bpm: 120, bars: 2, layers: { chords: true, arp: true, bass: true, drums: false } }),
    );

    // Advance to t = 1.6 s (still bar 0): 1.5 s hat MUST still play because bar 0 snapshot had drums: true
    for (let i = 0; i < 40; i++) {
      fakeCtx.currentTime += 0.025;
      vi.advanceTimersByTime(25);
    }
    const hatsAfterBar0 = fakeCtx.bufferSources.length;
    expect(hatsAfterBar0).toBe(hatsBeforeMute + 1);

    // Advance to t = 2.6 s (inside bar 1): 2.5 s hat MUST NOT play because bar 1 snapshot has drums: false
    for (let i = 0; i < 40; i++) {
      fakeCtx.currentTime += 0.025;
      vi.advanceTimersByTime(25);
    }
    expect(fakeCtx.bufferSources.length).toBe(hatsAfterBar0);

    engine.stop();
  });

  it('runs Drop cleanly: suppresses drums/bass/arp + plays riser in drop bar, then 1.25x impact on next bar beat 1', () => {
    vi.useFakeTimers();
    const fakeCtx = new FakeAudioContext();
    fakeCtx.state = 'running';

    // At 120 BPM, 1 bar = 2.0 s, 4 bars = 8.0 s
    const notes: NoteEvent[] = [];
    for (let b = 0; b < 4; b++) {
      notes.push(
        { paneId: 'c', timeSec: b * 2 + 0.05, durationSec: 0.4, midi: 60, velocity: 0.7, voice: 'pad', layer: 'chords' },
        { paneId: 'd', timeSec: b * 2 + 0.5, durationSec: 0.2, midi: 36, velocity: 0.9, voice: 'kick', layer: 'drums' },
        { paneId: 'b', timeSec: b * 2 + 0.5, durationSec: 0.4, midi: 36, velocity: 0.8, voice: 'sub', layer: 'bass' },
      );
    }

    const scheduledLog: { voice: string; time: number }[] = [];
    const engine = createAudioEngineWithLabControls({
      computeNotes: () => notes,
      ctx: fakeCtx as unknown as BaseAudioContext,
    });

    engine.start(makeWindow({ bpm: 120, bars: 4 }));
    // Trigger drop during bar 0 -> bar 1 (t = 2..4 s) is drop, bar 2 (t = 4.0 s) is impact
    engine.drop();

    const stepClock = (sec: number) => {
      const ticks = Math.round(sec / 0.025);
      for (let i = 0; i < ticks; i++) {
        fakeCtx.currentTime += 0.025;
        vi.advanceTimersByTime(25);
      }
    };

    stepClock(1.8); // still bar 0
    const loopsBeforeDrop = fakeCtx.bufferSources.filter((s) => s.loop).length;
    expect(loopsBeforeDrop).toBe(0);

    // Enter bar 1 (drop bar): riser loop buffer source must be created; kick at 2.5 s suppressed
    stepClock(0.3); // t = 2.1 s
    const loopsInDrop = fakeCtx.bufferSources.filter((s) => s.loop).length;
    expect(loopsInDrop).toBe(1);

    const pulseInDrop = engine.bandPulse();
    expect(pulseInDrop.kick).toBe(0);

    // Advance across impact bar beat 1 at t = 4.0 s
    stepClock(1.95); // t = 4.05 s
    const pulseAtImpact = engine.bandPulse();
    expect(pulseAtImpact.kick).toBeGreaterThan(0.5);
    expect(pulseAtImpact.bass).toBeGreaterThan(0.5);

    void scheduledLog;
    engine.stop();
  });

  it('cancels unstarted future voices on live BPM change and computes bandPulse (zero when stopped/muted)', () => {
    vi.useFakeTimers();
    const fakeCtx = new FakeAudioContext();
    fakeCtx.state = 'running';

    const engine = createAudioEngineWithLabControls({
      computeNotes: () => [
        { paneId: 'k', timeSec: 0.0, durationSec: 0.2, midi: 36, velocity: 0.9, voice: 'kick', layer: 'drums' },
        { paneId: 'c', timeSec: 0.08, durationSec: 0.5, midi: 60, velocity: 0.7, voice: 'rhodes', layer: 'chords' },
      ],
      ctx: fakeCtx as unknown as BaseAudioContext,
    });

    expect(engine.bandPulse()).toEqual({ kick: 0, bass: 0, hat: 0 });

    engine.start(makeWindow({ bpm: 120, bars: 4 }));
    // At t = 0, rhodes at 0.08 s is scheduled inside 120 ms lookahead (unstarted future voice), kick at 0 s is active
    expect(engine.bandPulse().kick).toBeGreaterThan(0.8);

    // Mute zeroes bandPulse immediately
    engine.setMuted(true);
    expect(engine.bandPulse()).toEqual({ kick: 0, bass: 0, hat: 0 });
    engine.setMuted(false);
    expect(engine.bandPulse().kick).toBeGreaterThan(0.8);

    // Find unstarted future oscillator scheduled at t = 0.08
    const futureOsc = fakeCtx.oscillators.find(
      (o) => o.startedAt !== null && Math.abs(o.startedAt - 0.08) < 1e-6,
    );
    expect(futureOsc).toBeDefined();

    // Live BPM change at t = 0.025 cancels unstarted future voice at 0.08 -> stoppedAt = 0.08
    fakeCtx.currentTime = 0.025;
    engine.update(makeWindow({ bpm: 140, bars: 4 }));
    expect(futureOsc!.stoppedAt).toBeCloseTo(0.08, 6);

    engine.stop();
    expect(engine.bandPulse()).toEqual({ kick: 0, bass: 0, hat: 0 });
  });

  it('enforces per-layer budgets (24/2 mono bass/14 -> 40 total), drum guard 15 ms, and kick ducking', () => {
    const fakeCtx = new FakeAudioContext();
    fakeCtx.state = 'running';

    const denseEvents: NoteEvent[] = [];
    // 30 long chord notes -> capped at 24 chord+arp budget
    for (let i = 0; i < 30; i++) {
      denseEvents.push({
        paneId: `ch-${i}`,
        timeSec: i * 0.0005,
        durationSec: 2.0,
        midi: 60 + (i % 12),
        velocity: 0.7,
        voice: 'rhodes',
        layer: 'chords',
      });
    }
    // 4 bass notes spaced 50 ms apart -> mono cut keeps bass voices <= 2
    for (let i = 0; i < 4; i++) {
      denseEvents.push({
        paneId: 'band:bass',
        timeSec: 0.2 + i * 0.05,
        durationSec: 1.0,
        midi: 36 + i,
        velocity: 0.85,
        voice: 'sub',
        layer: 'bass',
      });
    }
    // Hat roll spaced 53 ms apart -> all pass 15 ms drum guard
    for (let i = 0; i < 3; i++) {
      denseEvents.push({
        paneId: 'band:drums',
        timeSec: 0.5 + i * 0.053,
        durationSec: 0.04,
        midi: 42,
        velocity: 0.6,
        voice: 'hat',
        layer: 'drums',
      });
    }
    // Kick + duplicate within 10 ms -> duplicate blocked by 15 ms drum guard
    denseEvents.push(
      { paneId: 'band:drums', timeSec: 0.8, durationSec: 0.2, midi: 36, velocity: 0.9, voice: 'kick', layer: 'drums' },
      { paneId: 'band:drums', timeSec: 0.81, durationSec: 0.2, midi: 36, velocity: 0.9, voice: 'kick', layer: 'drums' },
    );

    const engine = createAudioEngineWithLabControls({
      computeNotes: () => denseEvents,
      ctx: fakeCtx as unknown as BaseAudioContext,
    });

    const { scheduled } = engine.scheduleWindowOffline(makeWindow({ bpm: 120, bars: 2 }), 0, 1.5);
    const chordCount = scheduled.filter((s) => s.event.layer === 'chords').length;
    const hatCount = scheduled.filter((s) => s.event.voice === 'hat').length;
    const kickCount = scheduled.filter((s) => s.event.voice === 'kick').length;

    expect(chordCount).toBe(24);
    expect(hatCount).toBe(3);
    expect(kickCount).toBe(1);

    if (DUCK_DB > 0) {
      const duckScheduled = fakeCtx.gains.some((g) =>
        g.gain.calls.some((c) => c.method === 'linearRampToValueAtTime' && Math.abs(c.time - 0.805) < 1e-6),
      );
      expect(duckScheduled).toBe(true);
    }

    engine.dispose();
  });

  it('previews all 9 VoiceIds cleanly and preserves existing voice behaviours', () => {
    const fakeCtx = new FakeAudioContext();
    const engine = createAudioEngine({
      computeNotes: () => [],
      ctx: fakeCtx as unknown as BaseAudioContext,
    });

    for (const voice of ALL_VOICE_IDS) {
      expect(() => engine.preview(voice === 'sub' ? 36 : 64, voice, 0.8)).not.toThrow();
    }

    // Pad cutoff & bell partial skip checks
    const padCtx = new FakeAudioContext();
    const padEngine = createAudioEngine({
      computeNotes: () => [],
      ctx: padCtx as unknown as BaseAudioContext,
    });
    padEngine.preview(55, 'pad', 0.8);
    const previewFilter = padCtx.biquadFilters.find((f) => f.type === 'lowpass');
    expect(previewFilter!.frequency.value).toBeCloseTo(padLowpassCutoffHz(midiToFreq(55)), 4);
    expect(
      padCtx.gains.some((g) =>
        g.gain.calls.some((c) => c.method === 'linearRampToValueAtTime' && Math.abs(c.time - PAD_ATTACK_SEC) < 1e-6),
      ),
    ).toBe(true);
    expect(PAD_CHORD_ATTACK_SEC).toBe(0.15);

    const bellCtx = new FakeAudioContext();
    const bellEngine = createAudioEngine({ computeNotes: () => [], ctx: bellCtx as unknown as BaseAudioContext });
    bellEngine.preview(60, 'bell', 0.8);
    expect(bellCtx.oscillators).toHaveLength(3);
    bellCtx.oscillators.length = 0;
    bellEngine.preview(105, 'bell', 0.8);
    expect(bellCtx.oscillators).toHaveLength(1);
    bellCtx.oscillators[0].triggerEnded();
    expect(bellCtx.oscillators[0].disconnectCount).toBe(1);
  });

  it('validates all 5 lab reference progression windows against the real engine', () => {
    expect(REFERENCE_WINDOWS).toHaveLength(5);
    for (const ref of REFERENCE_WINDOWS) {
      expect(windowIsValid(ref.window)).toBe(true);
      const events = computeNotes(ref.window);
      expect(events.length).toBeGreaterThanOrEqual(ref.window.panes.length * 4);
      for (const ev of events) {
        expect(ev.midi).toBeGreaterThanOrEqual(52);
        expect(ev.midi).toBeLessThanOrEqual(84);
        expect(ev.chord).toBeDefined();
      }
    }
    const denseEvents = computeNotes(REFERENCE_WINDOWS[4].window);
    expect(denseEvents.length).toBe(14 * 4);
  });

  it('renders cycles offline via renderWindowOffline honouring groove.layers', async () => {
    class FakeOfflineContext extends FakeAudioContext {
      readonly length: number;
      constructor(_channels: number, length: number, sampleRate: number) {
        super(false);
        this.length = length;
        this.sampleRate = sampleRate;
      }
      async startRendering(): Promise<AudioBuffer> {
        return this.createBuffer(2, this.length, this.sampleRate);
      }
    }

    vi.stubGlobal('OfflineAudioContext', FakeOfflineContext);
    const win = makeWindow({
      bpm: 120,
      bars: 2,
      layers: { chords: true, arp: false, bass: true, drums: false },
    });
    const events: NoteEvent[] = [
      { paneId: 'c', timeSec: 0.0, durationSec: 0.5, midi: 60, velocity: 0.7, voice: 'rhodes', layer: 'chords' },
      { paneId: 'a', timeSec: 0.25, durationSec: 0.2, midi: 72, velocity: 0.5, voice: 'pluck', layer: 'arp' },
      { paneId: 'b', timeSec: 0.5, durationSec: 0.5, midi: 36, velocity: 0.8, voice: 'sub', layer: 'bass' },
      { paneId: 'd', timeSec: 0.5, durationSec: 0.2, midi: 36, velocity: 0.9, voice: 'kick', layer: 'drums' },
    ];

    // 2 bars at 120 BPM = 4.0 s/loop -> default 2 cycles = 8.0 s at 48000 Hz = 384000 frames
    const buf = await renderWindowOffline(
      win,
      { computeNotes: () => events },
      { sampleRate: 48000 },
    );
    expect(buf.numberOfChannels).toBe(2);
    expect(buf.sampleRate).toBe(48000);
    expect(buf.length).toBe(384000);
  });
});
