import { periodFor } from '../groove';
import type { AudioEngine, BandPulse, GlassWindow, Groove, Layer, NoteEvent, VoiceId } from '../types';
import {
  ALL_VOICE_IDS,
  ARP_WET_SEND,
  DUCK_ATTACK_SEC,
  DUCK_DB,
  DUCK_RECOVERY_SEC,
  MASTER_CEILING_GAIN,
  MASTER_HIGHPASS_HZ,
  MASTER_HIGHPASS_Q,
  MASTER_LOWSHELF_DB,
  MASTER_LOWSHELF_HZ,
  PAD_ATTACK_SEC,
  PAD_CHORD_ATTACK_SEC,
  RHYTHM_COMP_ATTACK_SEC,
  RHYTHM_COMP_KNEE,
  RHYTHM_COMP_RATIO,
  RHYTHM_COMP_RELEASE_SEC,
  RHYTHM_COMP_THRESHOLD,
  RHYTHM_HIGHPASS_HZ,
  RHYTHM_HIGHPASS_Q,
  RHYTHM_REVERB_DAMPING_HZ,
  RHYTHM_REVERB_DECAY_SEC,
  RHYTHM_REVERB_PREDELAY_SEC,
  RHYTHM_WET_SCALE,
  WET_SEND_LEVELS,
  clamp,
  createSoftLimiterCurve,
  dbToGain,
  generateReverbImpulseData,
} from './math';
import {
  BASS_MONO_CUT_RELEASE_SEC,
  DropState,
  INITIAL_DROP_STATE,
  LAYER_BUDGETS,
  LAYER_BUDGET_BASS,
  LOOKAHEAD_SEC,
  MAX_VOICES,
  PULSE_BASS_RELEASE_SEC,
  PULSE_HAT_DECAY_SEC,
  PULSE_KICK_DECAY_SEC,
  PulseEvent,
  SCHEDULER_INTERVAL_MS,
  TrackedVoice,
  barDurationSec,
  barIndexAt,
  barStartTime,
  budgetGroupFor,
  collectScheduledNotes,
  computeBandPulse,
  computePhase,
  dropRoleForBar,
  isLayerAllowedInDrop,
  pruneDropState,
  queueDrop,
  reanchorCycleStartForGroove,
  retriggerKey,
  selectVoiceToSteal,
  shouldAllowRetrigger,
} from './scheduler';
import { VoiceDestinations, VoiceHandle, playRiser, playVoice } from './voices';

export type AudioEngineDeps = {
  computeNotes: (win: GlassWindow) => NoteEvent[];
  ctx?: AudioContext | BaseAudioContext;
  /** When true the master bus is not connected to the speakers (stream capture only). */
  silentOutput?: boolean;
};

export interface AudioLabControls {
  setVoiceGain(voice: VoiceId, gain: number): void;
  setReverbWet(scale: number): void;
  setBassFilterBypass(bypassed: boolean): void;
  isBassFilterBypassed(): boolean;
  getMasterPeak(): number;
  getActiveVoiceCount(): number;
  getPeakVoiceCount(): number;
  scheduleWindowOffline(
    win: GlassWindow,
    startSec: number,
    endSec: number,
  ): { scheduled: { event: NoteEvent; startTime: number }[]; peakVoices: number };
  dispose(): void;
}

type ActiveVoice = TrackedVoice & {
  handle: VoiceHandle;
};

type ActiveRiser = {
  startTime: number;
  endTime: number;
  handle: VoiceHandle;
};

type TriggerOptions = {
  isChord?: boolean;
  layer?: Layer;
  gainScale?: number;
};

type NavigatorWithAudioSession = Navigator & {
  audioSession?: {
    type: string;
  };
};

type AudioContextWithMediaStream = BaseAudioContext & {
  createMediaStreamDestination?: () => MediaStreamAudioDestinationNode;
  resume?: () => Promise<void>;
};

const PREVIEW_DURATIONS: Readonly<Record<VoiceId, number>> = {
  pad: 1.0,
  pluck: 0.7,
  bell: 1.2,
  rhodes: 0.9,
  kick: 0.25,
  snare: 0.18,
  clap: 0.22,
  hat: 0.04,
  sub: 0.6,
};

const CHORD_BUS_VOICES: ReadonlySet<VoiceId> = new Set(['pad', 'pluck', 'bell', 'rhodes']);

function createDefaultAudioContext(): AudioContext {
  const g = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (!Ctor) {
    throw new Error('Web Audio API is not available in this environment.');
  }
  return new Ctor();
}

function createVoiceGainMap(
  ctx: BaseAudioContext,
  initialValue: (voice: VoiceId) => number,
): Record<VoiceId, GainNode> {
  const map = {} as Record<VoiceId, GainNode>;
  for (let i = 0; i < ALL_VOICE_IDS.length; i++) {
    const v = ALL_VOICE_IDS[i];
    const g = ctx.createGain();
    g.gain.value = initialValue(v);
    map[v] = g;
  }
  return map;
}

function createInitialMixGains(): Record<VoiceId, number> {
  const map = {} as Record<VoiceId, number>;
  for (let i = 0; i < ALL_VOICE_IDS.length; i++) {
    map[ALL_VOICE_IDS[i]] = 1;
  }
  return map;
}

function findImpactBassMidi(notes: readonly NoteEvent[], rootMidi: number): number {
  for (let i = 0; i < notes.length; i++) {
    const ev = notes[i];
    if ((ev.layer === 'bass' || ev.voice === 'sub') && ev.timeSec < 0.25) {
      return ev.midi;
    }
  }
  for (let i = 0; i < notes.length; i++) {
    const ev = notes[i];
    if (ev.layer === 'bass' || ev.voice === 'sub') {
      return ev.midi;
    }
  }
  const pc = ((Math.round(rootMidi) % 12) + 12) % 12;
  return 33 + ((pc - (33 % 12) + 12) % 12);
}

export function createAudioEngineWithLabControls(
  deps: AudioEngineDeps,
): AudioEngine & AudioLabControls {
  let ctx: BaseAudioContext | null = deps.ctx ?? null;
  let graphInitialized = false;

  let voiceDryGains: Record<VoiceId, GainNode> | null = null;
  let voiceWetGains: Record<VoiceId, GainNode> | null = null;
  let arpWetGain: GainNode | null = null;
  let reverbWetMasterGain: GainNode | null = null;
  let convolver: ConvolverNode | null = null;
  let preEqBus: GainNode | null = null;
  let highPassFilter: BiquadFilterNode | null = null;
  let lowShelfFilter: BiquadFilterNode | null = null;
  let eqActiveGain: GainNode | null = null;
  let eqBypassGain: GainNode | null = null;
  let chordDuckGain: GainNode | null = null;
  let chordCompressor: DynamicsCompressorNode | null = null;

  let rhythmPreBus: GainNode | null = null;
  let rhythmHighPassFilter: BiquadFilterNode | null = null;
  let rhythmCompressor: DynamicsCompressorNode | null = null;
  let rhythmWetMasterGain: GainNode | null = null;
  let rhythmConvolver: ConvolverNode | null = null;

  let masterSumBus: GainNode | null = null;
  let limiter: WaveShaperNode | null = null;
  let masterGain: GainNode | null = null;
  let mediaStreamDest: MediaStreamAudioDestinationNode | null = null;
  let analyser: AnalyserNode | null = null;
  let analyserBuffer: Float32Array<ArrayBuffer> | null = null;

  let muted = false;
  let bassFilterBypassed = false;
  const voiceMixGains: Record<VoiceId, number> = createInitialMixGains();
  let reverbWetScale = 1;

  let running = false;
  let currentWin: GlassWindow | null = null;
  let currentNotes: NoteEvent[] = [];
  let cycleStart = 0;
  let scheduledUntil = 0;
  let timerId: ReturnType<typeof setInterval> | null = null;

  let nextVoiceId = 1;
  const activeVoices: ActiveVoice[] = [];
  const activeRisers: ActiveRiser[] = [];
  const lastTriggerByNote = new Map<string, number>();
  const pulseEvents: PulseEvent[] = [];
  const barLayerSnapshots = new Map<number, Groove['layers']>();
  let dropState: DropState = INITIAL_DROP_STATE;
  let riserScheduledForBar: number | null = null;
  let impactScheduledForBar: number | null = null;
  let lastImpactBassTime: number | null = null;
  let peakVoiceCount = 0;

  let visibilityListener: (() => void) | null = null;

  const ensureGraph = (): BaseAudioContext => {
    if (!ctx) {
      ctx = createDefaultAudioContext();
    }
    if (graphInitialized) {
      return ctx;
    }
    graphInitialized = true;

    // Chord / Arp bus processing
    const chordComp = ctx.createDynamicsCompressor();
    chordComp.threshold.value = -14;
    chordComp.ratio.value = 4;
    chordComp.knee.value = 12;
    chordComp.attack.value = 0.003;
    chordComp.release.value = 0.18;

    const wetMaster = ctx.createGain();
    wetMaster.gain.value = reverbWetScale;

    const conv = ctx.createConvolver();
    conv.normalize = false;
    const irData = generateReverbImpulseData(ctx.sampleRate);
    const irBuffer = ctx.createBuffer(2, irData.length, ctx.sampleRate);
    irBuffer.copyToChannel(irData.left, 0);
    irBuffer.copyToChannel(irData.right, 1);
    conv.buffer = irBuffer;

    // Rhythm bus processing
    const rPre = ctx.createGain();
    rPre.gain.value = 1;

    const rHpf = ctx.createBiquadFilter();
    rHpf.type = 'highpass';
    rHpf.frequency.value = RHYTHM_HIGHPASS_HZ;
    rHpf.Q.value = RHYTHM_HIGHPASS_Q;

    const rComp = ctx.createDynamicsCompressor();
    rComp.threshold.value = RHYTHM_COMP_THRESHOLD;
    rComp.ratio.value = RHYTHM_COMP_RATIO;
    rComp.knee.value = RHYTHM_COMP_KNEE;
    rComp.attack.value = RHYTHM_COMP_ATTACK_SEC;
    rComp.release.value = RHYTHM_COMP_RELEASE_SEC;

    const rWetMaster = ctx.createGain();
    rWetMaster.gain.value = reverbWetScale * RHYTHM_WET_SCALE;

    const rConv = ctx.createConvolver();
    rConv.normalize = false;
    const rIrData = generateReverbImpulseData(ctx.sampleRate, {
      decaySec: RHYTHM_REVERB_DECAY_SEC,
      preDelaySec: RHYTHM_REVERB_PREDELAY_SEC,
      dampingHz: RHYTHM_REVERB_DAMPING_HZ,
      seed: 0x13579bdf,
    });
    const rIrBuffer = ctx.createBuffer(2, rIrData.length, ctx.sampleRate);
    rIrBuffer.copyToChannel(rIrData.left, 0);
    rIrBuffer.copyToChannel(rIrData.right, 1);
    rConv.buffer = rIrBuffer;

    const dryGains = createVoiceGainMap(ctx, (v) => voiceMixGains[v]);
    const wetGains = createVoiceGainMap(ctx, (v) => WET_SEND_LEVELS[v] * voiceMixGains[v]);

    const arpWet = ctx.createGain();
    arpWet.gain.value = ARP_WET_SEND;

    const preEq = ctx.createGain();
    preEq.gain.value = 1;

    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = MASTER_HIGHPASS_HZ;
    hpf.Q.value = MASTER_HIGHPASS_Q;

    const shelf = ctx.createBiquadFilter();
    shelf.type = 'lowshelf';
    shelf.frequency.value = MASTER_LOWSHELF_HZ;
    shelf.gain.value = MASTER_LOWSHELF_DB;

    const eqActive = ctx.createGain();
    eqActive.gain.value = bassFilterBypassed ? 0 : 1;

    const eqBypass = ctx.createGain();
    eqBypass.gain.value = bassFilterBypassed ? 1 : 0;

    const duckGain = ctx.createGain();
    duckGain.gain.value = 1;

    const sumBus = ctx.createGain();
    sumBus.gain.value = 1;

    // Route chord voices -> chordPreEqBus & chord reverb
    const chordVoiceList: readonly VoiceId[] = ['pad', 'pluck', 'bell', 'rhodes'];
    for (let i = 0; i < chordVoiceList.length; i++) {
      const v = chordVoiceList[i];
      dryGains[v].connect(preEq);
      wetGains[v].connect(wetMaster);
    }
    arpWet.connect(wetMaster);
    wetMaster.connect(conv);
    conv.connect(preEq);

    preEq.connect(hpf);
    hpf.connect(shelf);
    shelf.connect(eqActive);
    eqActive.connect(duckGain);

    preEq.connect(eqBypass);
    eqBypass.connect(duckGain);

    duckGain.connect(chordComp);
    chordComp.connect(sumBus);

    // Route rhythm voices -> rhythmPreBus & light snare/clap reverb
    const rhythmVoiceList: readonly VoiceId[] = ['kick', 'snare', 'clap', 'hat', 'sub'];
    for (let i = 0; i < rhythmVoiceList.length; i++) {
      const v = rhythmVoiceList[i];
      dryGains[v].connect(rPre);
    }
    wetGains.snare.connect(rWetMaster);
    wetGains.clap.connect(rWetMaster);
    rWetMaster.connect(rConv);
    rConv.connect(sumBus);

    rPre.connect(rHpf);
    rHpf.connect(rComp);
    rComp.connect(sumBus);

    const lim = ctx.createWaveShaper();
    lim.curve = createSoftLimiterCurve();
    lim.oversample = 'none';

    const master = ctx.createGain();
    master.gain.value = muted ? 0 : MASTER_CEILING_GAIN;

    sumBus.connect(lim);
    lim.connect(master);
    if (!deps.silentOutput) master.connect(ctx.destination);

    const extCtx = ctx as AudioContextWithMediaStream;
    if (typeof extCtx.createMediaStreamDestination === 'function') {
      mediaStreamDest = extCtx.createMediaStreamDestination();
      master.connect(mediaStreamDest);
    }

    if (typeof ctx.createAnalyser === 'function') {
      analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyserBuffer = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      master.connect(analyser);
    }

    voiceDryGains = dryGains;
    voiceWetGains = wetGains;
    arpWetGain = arpWet;
    reverbWetMasterGain = wetMaster;
    convolver = conv;
    preEqBus = preEq;
    highPassFilter = hpf;
    lowShelfFilter = shelf;
    eqActiveGain = eqActive;
    eqBypassGain = eqBypass;
    chordDuckGain = duckGain;
    chordCompressor = chordComp;

    rhythmPreBus = rPre;
    rhythmHighPassFilter = rHpf;
    rhythmCompressor = rComp;
    rhythmWetMasterGain = rWetMaster;
    rhythmConvolver = rConv;

    masterSumBus = sumBus;
    limiter = lim;
    masterGain = master;

    return ctx;
  };

  if (deps.ctx) {
    ensureGraph();
  }

  const pruneFinished = (atTime: number): void => {
    for (let i = activeVoices.length - 1; i >= 0; i--) {
      if (activeVoices[i].endTime <= atTime) {
        activeVoices.splice(i, 1);
      }
    }
    for (let i = activeRisers.length - 1; i >= 0; i--) {
      if (activeRisers[i].endTime <= atTime) {
        activeRisers.splice(i, 1);
      }
    }
    lastTriggerByNote.forEach((time, key) => {
      if (time < atTime - 2) lastTriggerByNote.delete(key);
    });
    const maxPulseAge = Math.max(PULSE_KICK_DECAY_SEC, PULSE_HAT_DECAY_SEC, PULSE_BASS_RELEASE_SEC);
    for (let i = pulseEvents.length - 1; i >= 0; i--) {
      if (pulseEvents[i].endTime + maxPulseAge < atTime) {
        pulseEvents.splice(i, 1);
      }
    }
  };

  const resolveDestinations = (voice: VoiceId, layer?: Layer): VoiceDestinations | null => {
    if (!voiceDryGains || !voiceWetGains) return null;
    const isChordBus =
      layer === 'chords' ||
      layer === 'arp' ||
      (layer === undefined && CHORD_BUS_VOICES.has(voice));

    if (isChordBus) {
      const dry = CHORD_BUS_VOICES.has(voice) ? voiceDryGains[voice] : (preEqBus ?? voiceDryGains[voice]);
      const wet =
        layer === 'arp'
          ? (arpWetGain ?? voiceWetGains[voice])
          : CHORD_BUS_VOICES.has(voice)
            ? voiceWetGains[voice]
            : undefined;
      return { dry, wet };
    }

    const dry = !CHORD_BUS_VOICES.has(voice) ? voiceDryGains[voice] : (rhythmPreBus ?? voiceDryGains[voice]);
    const wet = voice === 'snare' || voice === 'clap' ? voiceWetGains[voice] : undefined;
    return { dry, wet };
  };

  const scheduleDuck = (startTime: number): void => {
    if (DUCK_DB <= 0 || !chordDuckGain) return;
    const duckLinear = dbToGain(-DUCK_DB);
    chordDuckGain.gain.setValueAtTime(1, startTime);
    chordDuckGain.gain.linearRampToValueAtTime(duckLinear, startTime + DUCK_ATTACK_SEC);
    chordDuckGain.gain.linearRampToValueAtTime(1, startTime + DUCK_ATTACK_SEC + DUCK_RECOVERY_SEC);
  };

  const recordPulse = (voice: VoiceId, layer: Layer | undefined, startTime: number, endTime: number, velocity: number): void => {
    if (voice === 'kick') {
      pulseEvents.push({
        kind: 'kick',
        startTime,
        endTime: startTime + PULSE_KICK_DECAY_SEC,
        velocity,
      });
    } else if (layer === 'bass' || voice === 'sub') {
      pulseEvents.push({
        kind: 'bass',
        startTime,
        endTime,
        velocity,
      });
    } else if (voice === 'hat') {
      pulseEvents.push({
        kind: 'hat',
        startTime,
        endTime: startTime + PULSE_HAT_DECAY_SEC,
        velocity,
      });
    }
  };

  const triggerVoice = (
    voice: VoiceId,
    midi: number,
    velocity: number,
    startTime: number,
    durationSec: number,
    opts?: TriggerOptions,
  ): boolean => {
    const audioCtx = ensureGraph();
    const dest = resolveDestinations(voice, opts?.layer);
    if (!dest) return false;

    pruneFinished(startTime);

    const group = budgetGroupFor(opts?.layer, voice);

    if (group === 'bass') {
      // Mono bass: cut any sounding bass note with a 5 ms release and trim its pulse hold.
      for (let i = activeVoices.length - 1; i >= 0; i--) {
        const av = activeVoices[i];
        if (budgetGroupFor(av.layer, av.voice) !== 'bass') continue;
        if (av.endTime > startTime) {
          av.handle.stop(startTime, BASS_MONO_CUT_RELEASE_SEC);
          av.endTime = Math.min(av.endTime, startTime + BASS_MONO_CUT_RELEASE_SEC + 0.004);
        }
      }
      for (let i = pulseEvents.length - 1; i >= 0; i--) {
        if (pulseEvents[i].kind === 'bass' && pulseEvents[i].endTime > startTime) {
          pulseEvents[i].endTime = startTime;
        }
      }
      // Enforce bass budget (cap 2 during overlap release).
      let bassCount = activeVoices.filter((v) => budgetGroupFor(v.layer, v.voice) === 'bass').length;
      while (bassCount >= LAYER_BUDGET_BASS) {
        const oldestIdx = activeVoices.findIndex((v) => budgetGroupFor(v.layer, v.voice) === 'bass');
        if (oldestIdx < 0) break;
        const [removed] = activeVoices.splice(oldestIdx, 1);
        removed.handle.stop(startTime);
        bassCount--;
      }
    } else {
      const budget = LAYER_BUDGETS[group];
      while (true) {
        const groupVoices = activeVoices.filter((v) => budgetGroupFor(v.layer, v.voice) === group);
        if (groupVoices.length < budget) break;
        const victim = selectVoiceToSteal(groupVoices, startTime);
        if (!victim) return false;
        const idx = activeVoices.indexOf(victim);
        if (idx >= 0) activeVoices.splice(idx, 1);
        victim.handle.stop(startTime);
      }
    }

    while (activeVoices.length >= MAX_VOICES) {
      const victim = selectVoiceToSteal(activeVoices, startTime);
      if (!victim) return false;
      const idx = activeVoices.indexOf(victim);
      if (idx >= 0) activeVoices.splice(idx, 1);
      victim.handle.stop(startTime);
    }

    const attackSec =
      voice === 'pad' ? (opts?.isChord ? PAD_CHORD_ATTACK_SEC : PAD_ATTACK_SEC) : undefined;
    const handle = playVoice(audioCtx, dest, voice, midi, velocity, startTime, durationSec, {
      isChord: opts?.isChord,
      gainScale: opts?.gainScale,
    });

    activeVoices.push({
      id: nextVoiceId++,
      voice,
      layer: opts?.layer,
      startTime,
      endTime: handle.endTime,
      durationSec,
      velocity: clamp(velocity * (opts?.gainScale ?? 1), 0, 1),
      attackSec,
      handle,
    });

    if (voice === 'kick') {
      scheduleDuck(startTime);
    }
    recordPulse(voice, opts?.layer, startTime, handle.endTime, clamp(velocity * (opts?.gainScale ?? 1), 0, 1));

    if (activeVoices.length > peakVoiceCount) {
      peakVoiceCount = activeVoices.length;
    }
    return true;
  };

  const stopAllRisers = (atTime: number): void => {
    for (let i = 0; i < activeRisers.length; i++) {
      activeRisers[i].handle.stop(atTime);
    }
    activeRisers.length = 0;
  };

  const stopAllVoices = (atTime: number): void => {
    for (let i = 0; i < activeVoices.length; i++) {
      activeVoices[i].handle.stop(atTime);
    }
    activeVoices.length = 0;
    stopAllRisers(atTime);
  };

  const cancelUnstartedAfter = (cutoffTime: number): void => {
    for (let i = activeVoices.length - 1; i >= 0; i--) {
      if (activeVoices[i].startTime > cutoffTime + 1e-6) {
        activeVoices[i].handle.stop(cutoffTime);
        activeVoices.splice(i, 1);
      }
    }
    for (let i = activeRisers.length - 1; i >= 0; i--) {
      if (activeRisers[i].startTime > cutoffTime + 1e-6) {
        activeRisers[i].handle.stop(cutoffTime);
        activeRisers.splice(i, 1);
      }
    }
    for (let i = pulseEvents.length - 1; i >= 0; i--) {
      if (pulseEvents[i].startTime > cutoffTime + 1e-6) {
        pulseEvents.splice(i, 1);
      }
    }
    lastTriggerByNote.forEach((time, key) => {
      if (time > cutoffTime + 1e-6) {
        lastTriggerByNote.delete(key);
      }
    });
  };

  const getLayersForBar = (barIdx: number): Groove['layers'] => {
    const existing = barLayerSnapshots.get(barIdx);
    if (existing) return existing;
    const snap: Groove['layers'] = currentWin
      ? { ...currentWin.groove.layers }
      : { chords: true, arp: true, bass: true, drums: true };
    barLayerSnapshots.set(barIdx, snap);
    barLayerSnapshots.forEach((_, k) => {
      if (k < barIdx - 4) {
        barLayerSnapshots.delete(k);
      }
    });
    return snap;
  };

  const scheduleDropExtras = (
    audioCtx: BaseAudioContext,
    win: GlassWindow,
    barSec: number,
    windowStart: number,
    windowEnd: number,
  ): void => {
    if (dropState.dropBar !== null && riserScheduledForBar !== dropState.dropBar) {
      const dropStart = barStartTime(dropState.dropBar, cycleStart, barSec);
      if (dropStart >= windowStart - 1e-6 && dropStart < windowEnd && preEqBus) {
        const riserHandle = playRiser(
          audioCtx,
          { dry: preEqBus, wet: arpWetGain ?? undefined },
          Math.max(dropStart, audioCtx.currentTime),
          barSec,
        );
        activeRisers.push({
          startTime: dropStart,
          endTime: riserHandle.endTime,
          handle: riserHandle,
        });
        riserScheduledForBar = dropState.dropBar;
      }
    }

    if (dropState.impactBar !== null && impactScheduledForBar !== dropState.impactBar) {
      const impactTime = barStartTime(dropState.impactBar, cycleStart, barSec);
      if (impactTime >= windowStart - 1e-6 && impactTime < windowEnd) {
        const layersSnap = getLayersForBar(dropState.impactBar);
        if (layersSnap.drums) {
          if (triggerVoice('kick', 36, 0.95, impactTime, 0.25, { layer: 'drums', gainScale: 1.25 })) {
            lastTriggerByNote.set(retriggerKey('band:drums', 36, 'drums'), impactTime);
          }
          if (triggerVoice('clap', 39, 0.9, impactTime, 0.22, { layer: 'drums', gainScale: 1.25 })) {
            lastTriggerByNote.set(retriggerKey('band:drums', 39, 'drums'), impactTime);
          }
        }
        if (layersSnap.bass) {
          const bassMidi = findImpactBassMidi(currentNotes, win.root);
          const bassDur = Math.min(0.5, barSec * 0.25);
          if (triggerVoice('sub', bassMidi, 0.85, impactTime, bassDur, { layer: 'bass', gainScale: 1.25 })) {
            lastTriggerByNote.set(retriggerKey('band:bass', bassMidi, 'bass'), impactTime);
            lastImpactBassTime = impactTime;
          }
        }
        impactScheduledForBar = dropState.impactBar;
      }
    }
  };

  const tick = (): void => {
    if (!running || !currentWin || !ctx) return;
    const now = ctx.currentTime;
    pruneFinished(now);

    const period = periodFor(currentWin.groove);
    const barSec = barDurationSec(currentWin.groove.bpm);
    const curBar = barIndexAt(now, cycleStart, barSec);
    dropState = pruneDropState(dropState, curBar);

    const horizon = now + LOOKAHEAD_SEC;
    if (scheduledUntil < now) {
      scheduledUntil = now;
    }
    if (horizon <= scheduledUntil) return;

    // Pre-snapshot every bar intersecting the current lookahead slice so bar boundaries are deterministic.
    const firstBar = barIndexAt(scheduledUntil, cycleStart, barSec);
    const lastBar = barIndexAt(horizon - 1e-9, cycleStart, barSec);
    for (let b = firstBar; b <= lastBar; b++) {
      getLayersForBar(b);
    }

    scheduleDropExtras(ctx, currentWin, barSec, scheduledUntil, horizon);

    const toSchedule = collectScheduledNotes(
      currentNotes,
      cycleStart,
      period,
      scheduledUntil,
      horizon,
    );

    for (let i = 0; i < toSchedule.length; i++) {
      const { event, startTime } = toSchedule[i];
      const layer: Layer = event.layer ?? 'chords';
      const barIdx = barIndexAt(startTime, cycleStart, barSec);
      const layersSnap = getLayersForBar(barIdx);

      if (!layersSnap[layer]) {
        continue;
      }
      const role = dropRoleForBar(dropState, barIdx);
      if (!isLayerAllowedInDrop(layer, role)) {
        continue;
      }
      if (layer === 'bass' && lastImpactBassTime !== null && Math.abs(startTime - lastImpactBassTime) < 0.02) {
        continue;
      }
      if (!shouldAllowRetrigger(lastTriggerByNote, event.paneId, event.midi, startTime, undefined, layer)) {
        continue;
      }
      if (
        triggerVoice(event.voice, event.midi, event.velocity, startTime, event.durationSec, {
          isChord: Boolean(event.chord) && layer === 'chords',
          layer,
        })
      ) {
        lastTriggerByNote.set(retriggerKey(event.paneId, event.midi, layer), startTime);
      }
    }

    scheduledUntil = horizon;
  };

  const attachVisibilityListener = (): void => {
    if (visibilityListener || typeof document === 'undefined') return;
    visibilityListener = () => {
      if (document.hidden || !ctx) return;
      const state = ctx.state as string;
      if (state === 'suspended' || state === 'interrupted') {
        const ext = ctx as AudioContextWithMediaStream;
        if (typeof ext.resume === 'function') {
          void ext.resume().catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', visibilityListener);
  };

  const unlock = async (): Promise<void> => {
    const audioCtx = ensureGraph();
    attachVisibilityListener();

    if (typeof navigator !== 'undefined') {
      const nav = navigator as NavigatorWithAudioSession;
      if (nav.audioSession) {
        try {
          nav.audioSession.type = 'playback';
        } catch {
          // Ignore unsupported audioSession assignment
        }
      }
    }

    // Play a 1-sample silent buffer to unlock iOS/mobile Web Audio output.
    try {
      const silent = audioCtx.createBuffer(1, 1, audioCtx.sampleRate);
      const src = audioCtx.createBufferSource();
      src.buffer = silent;
      src.connect(audioCtx.destination);
      src.onended = () => {
        try {
          src.disconnect();
        } catch {
          // Ignore
        }
      };
      src.start(audioCtx.currentTime);
    } catch {
      // Ignore if context does not allow buffer playback before resume
    }

    const ext = audioCtx as AudioContextWithMediaStream;
    if (typeof ext.resume === 'function' && (audioCtx.state as string) !== 'running') {
      await ext.resume();
    }
  };

  const setMuted = (nextMuted: boolean): void => {
    muted = nextMuted;
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    const target = muted ? 0 : MASTER_CEILING_GAIN;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.linearRampToValueAtTime(target, now + 0.02);
  };

  const resumeIfNeeded = (audioCtx: BaseAudioContext): void => {
    const ext = audioCtx as AudioContextWithMediaStream;
    if ((audioCtx.state as string) !== 'running' && typeof ext.resume === 'function') {
      void ext.resume().catch(() => {});
    }
  };

  const start = (win: GlassWindow): void => {
    const audioCtx = ensureGraph();
    resumeIfNeeded(audioCtx);
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
    stopAllVoices(audioCtx.currentTime);
    lastTriggerByNote.clear();
    pulseEvents.length = 0;
    barLayerSnapshots.clear();
    dropState = INITIAL_DROP_STATE;
    riserScheduledForBar = null;
    impactScheduledForBar = null;
    lastImpactBassTime = null;

    currentWin = win;
    currentNotes = deps.computeNotes(win);
    cycleStart = audioCtx.currentTime;
    scheduledUntil = cycleStart;
    barLayerSnapshots.set(0, { ...win.groove.layers });
    running = true;

    tick();
    timerId = setInterval(tick, SCHEDULER_INTERVAL_MS);
  };

  const update = (win: GlassWindow): void => {
    currentNotes = deps.computeNotes(win);
    if (!running || !currentWin || !ctx) {
      currentWin = win;
      return;
    }

    const now = ctx.currentTime;
    const oldGroove = currentWin.groove;
    const newGroove = win.groove;
    const tempoOrBarsChanged =
      newGroove.bpm !== oldGroove.bpm || newGroove.bars !== oldGroove.bars;

    if (tempoOrBarsChanged) {
      const oldBarSec = barDurationSec(oldGroove.bpm);
      const oldBar = barIndexAt(now, cycleStart, oldBarSec);
      const oldBarSnap = barLayerSnapshots.get(oldBar) ?? { ...oldGroove.layers };
      const dropOffset = dropState.dropBar !== null ? dropState.dropBar - oldBar : null;
      const impactOffset = dropState.impactBar !== null ? dropState.impactBar - oldBar : null;

      cancelUnstartedAfter(now);
      cycleStart = reanchorCycleStartForGroove(now, cycleStart, oldGroove, newGroove);
      scheduledUntil = now;

      const newBarSec = barDurationSec(newGroove.bpm);
      const newBar = barIndexAt(now, cycleStart, newBarSec);
      barLayerSnapshots.clear();
      barLayerSnapshots.set(newBar, oldBarSnap);

      if (dropOffset !== null && impactOffset !== null && impactOffset >= 0) {
        dropState = {
          dropBar: newBar + dropOffset,
          impactBar: newBar + impactOffset,
        };
        // Bar indices were re-anchored: the old risers/flags no longer line up with the new bar grid.
        stopAllRisers(now);
        riserScheduledForBar = null;
        impactScheduledForBar = null;
      } else {
        stopAllRisers(now);
        dropState = INITIAL_DROP_STATE;
        riserScheduledForBar = null;
        impactScheduledForBar = null;
      }

      currentWin = win;
      tick();
      return;
    }

    const layersChanged = (Object.keys(newGroove.layers) as Layer[]).some(
      (k) => newGroove.layers[k] !== oldGroove.layers[k],
    );
    currentWin = win;
    if (layersChanged) {
      // A toggle takes effect at the next bar line: drop snapshots and unstarted notes from there on.
      const barSec = barDurationSec(newGroove.bpm);
      const curBar = barIndexAt(now, cycleStart, barSec);
      barLayerSnapshots.forEach((_, k) => {
        if (k > curBar) barLayerSnapshots.delete(k);
      });
      const nextBarStart = barStartTime(curBar + 1, cycleStart, barSec);
      if (scheduledUntil > nextBarStart) {
        cancelUnstartedAfter(nextBarStart - 1e-6);
        scheduledUntil = Math.max(now, nextBarStart);
      }
    }
    // Keep already-scheduled lookahead window intact; layer toggles take effect at next bar boundary.
    scheduledUntil = clamp(scheduledUntil, now, now + LOOKAHEAD_SEC);
    tick();
  };

  const stop = (): void => {
    running = false;
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
    if (ctx) {
      stopAllVoices(ctx.currentTime);
    } else {
      activeVoices.length = 0;
      activeRisers.length = 0;
    }
    lastTriggerByNote.clear();
    pulseEvents.length = 0;
    barLayerSnapshots.clear();
    dropState = INITIAL_DROP_STATE;
    riserScheduledForBar = null;
    impactScheduledForBar = null;
    lastImpactBassTime = null;
  };

  const phase = (): number => {
    if (!running || !currentWin || !ctx) return 0;
    return computePhase(ctx.currentTime, cycleStart, periodFor(currentWin.groove));
  };

  const drop = (): void => {
    if (!running || !currentWin || !ctx) return;
    const now = ctx.currentTime;
    const barSec = barDurationSec(currentWin.groove.bpm);
    const curBar = barIndexAt(now, cycleStart, barSec);
    const nextState = queueDrop(dropState, curBar);
    if (nextState.dropBar === dropState.dropBar) return;

    dropState = nextState;
    if (dropState.dropBar !== null) {
      const dropStart = barStartTime(dropState.dropBar, cycleStart, barSec);
      if (scheduledUntil > dropStart) {
        cancelUnstartedAfter(dropStart - 1e-6);
        scheduledUntil = Math.max(now, dropStart);
      }
      tick();
    }
  };

  const bandPulse = (): BandPulse => {
    if (!running || muted || !ctx) {
      return { kick: 0, bass: 0, hat: 0 };
    }
    return computeBandPulse(pulseEvents, ctx.currentTime);
  };

  const preview = (midi: number, voice: VoiceId, velocity = 0.7): void => {
    const audioCtx = ensureGraph();
    resumeIfNeeded(audioCtx);
    triggerVoice(voice, midi, velocity, audioCtx.currentTime, PREVIEW_DURATIONS[voice]);
  };

  const mediaStream = (): MediaStream | null => {
    if (!graphInitialized) {
      try {
        ensureGraph();
      } catch {
        return null;
      }
    }
    return mediaStreamDest?.stream ?? null;
  };

  const setVoiceGain = (voice: VoiceId, gain: number): void => {
    const g = clamp(gain, 0, 2);
    voiceMixGains[voice] = g;
    if (!ctx || !voiceDryGains || !voiceWetGains) return;
    const now = ctx.currentTime;
    voiceDryGains[voice].gain.setTargetAtTime(g, now, 0.015);
    voiceWetGains[voice].gain.setTargetAtTime(WET_SEND_LEVELS[voice] * g, now, 0.015);
  };

  const setReverbWet = (scale: number): void => {
    reverbWetScale = clamp(scale, 0, 2.5);
    if (!ctx) return;
    const now = ctx.currentTime;
    if (reverbWetMasterGain) {
      reverbWetMasterGain.gain.setTargetAtTime(reverbWetScale, now, 0.015);
    }
    if (rhythmWetMasterGain) {
      rhythmWetMasterGain.gain.setTargetAtTime(reverbWetScale * RHYTHM_WET_SCALE, now, 0.015);
    }
  };

  const setBassFilterBypass = (bypassed: boolean): void => {
    bassFilterBypassed = bypassed;
    if (!ctx || !eqActiveGain || !eqBypassGain) return;
    const now = ctx.currentTime;
    eqActiveGain.gain.setTargetAtTime(bypassed ? 0 : 1, now, 0.015);
    eqBypassGain.gain.setTargetAtTime(bypassed ? 1 : 0, now, 0.015);
  };

  const isBassFilterBypassed = (): boolean => bassFilterBypassed;

  const getMasterPeak = (): number => {
    if (!analyser || !analyserBuffer) return 0;
    analyser.getFloatTimeDomainData(analyserBuffer);
    let peak = 0;
    for (let i = 0; i < analyserBuffer.length; i++) {
      const a = Math.abs(analyserBuffer[i]);
      if (a > peak) peak = a;
    }
    return peak;
  };

  const getActiveVoiceCount = (): number => {
    if (!ctx) return 0;
    pruneFinished(ctx.currentTime);
    return activeVoices.length;
  };

  const getPeakVoiceCount = (): number => peakVoiceCount;

  const scheduleWindowOffline = (
    win: GlassWindow,
    startSec: number,
    endSec: number,
  ): { scheduled: { event: NoteEvent; startTime: number }[]; peakVoices: number } => {
    ensureGraph();
    activeVoices.length = 0;
    activeRisers.length = 0;
    lastTriggerByNote.clear();
    pulseEvents.length = 0;
    peakVoiceCount = 0;

    const notes = deps.computeNotes(win).filter((ev) => win.groove.layers[ev.layer ?? 'chords']);
    const period = periodFor(win.groove);
    const occurrences = collectScheduledNotes(notes, 0, period, startSec, endSec);
    const scheduled: { event: NoteEvent; startTime: number }[] = [];

    for (let i = 0; i < occurrences.length; i++) {
      const { event, startTime } = occurrences[i];
      const layer: Layer = event.layer ?? 'chords';
      if (!shouldAllowRetrigger(lastTriggerByNote, event.paneId, event.midi, startTime, undefined, layer)) {
        continue;
      }
      if (
        triggerVoice(event.voice, event.midi, event.velocity, startTime, event.durationSec, {
          isChord: Boolean(event.chord) && layer === 'chords',
          layer,
        })
      ) {
        lastTriggerByNote.set(retriggerKey(event.paneId, event.midi, layer), startTime);
        scheduled.push({ event, startTime });
      }
    }

    return { scheduled, peakVoices: peakVoiceCount };
  };

  const dispose = (): void => {
    stop();
    if (visibilityListener && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', visibilityListener);
      visibilityListener = null;
    }
    const nodes: (AudioNode | null)[] = [
      ...(voiceDryGains ? Object.values(voiceDryGains) : []),
      ...(voiceWetGains ? Object.values(voiceWetGains) : []),
      arpWetGain,
      reverbWetMasterGain,
      convolver,
      preEqBus,
      highPassFilter,
      lowShelfFilter,
      eqActiveGain,
      eqBypassGain,
      chordDuckGain,
      chordCompressor,
      rhythmPreBus,
      rhythmHighPassFilter,
      rhythmCompressor,
      rhythmWetMasterGain,
      rhythmConvolver,
      masterSumBus,
      limiter,
      masterGain,
      mediaStreamDest,
      analyser,
    ];
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!node) continue;
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    // Only close a context this engine created itself.
    if (!deps.ctx && ctx) {
      const closable = ctx as BaseAudioContext & { close?: () => Promise<void> };
      if (typeof closable.close === 'function' && (ctx.state as string) !== 'closed') {
        void closable.close().catch(() => {});
      }
    }
  };

  return {
    unlock,
    setMuted,
    start,
    update,
    stop,
    phase,
    preview,
    mediaStream,
    drop,
    bandPulse,
    setVoiceGain,
    setReverbWet,
    setBassFilterBypass,
    isBassFilterBypassed,
    getMasterPeak,
    getActiveVoiceCount,
    getPeakVoiceCount,
    scheduleWindowOffline,
    dispose,
  };
}

export function createAudioEngine(deps: AudioEngineDeps): AudioEngine {
  const {
    unlock,
    setMuted,
    start,
    update,
    stop,
    phase,
    preview,
    mediaStream,
    drop,
    bandPulse,
    dispose,
  } = createAudioEngineWithLabControls(deps);

  return {
    unlock,
    setMuted,
    start,
    update,
    stop,
    phase,
    preview,
    mediaStream,
    drop,
    bandPulse,
    dispose,
  };
}
