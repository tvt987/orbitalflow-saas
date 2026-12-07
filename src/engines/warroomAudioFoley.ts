/**
 * OrbitalFlow SaaS — Wave 19H Opt-In Procedural Web Audio War-Room Foley Engine
 *
 * Strictly zero external audio files or CDN URLs ($0, CSP-safe).
 * - Muted by default (`enabled = false`): allocates ZERO AudioContext until explicit user opt-in.
 * - Synthesizes refined engineering mission-control foley via pure Web Audio API:
 *   1. Quiet operations-room ambient bed (filtered dual harmonic hum + slow LFO air presence)
 *   2. Crisp sprint-deploy pipeline ticks (bandpassed micro-clicks on cadence & rotary edits)
 *   3. SLA alert chime (distinct dual-tone SRE telemetry alert on incident/500 circuit trip)
 *   4. Release-verified harmonic chord (warm major-9th confirmation on global rollout / recovery)
 * - Auto-silences immediately on `tvt:pause-bg-webgl`, `document.hidden`, Docs drawer open,
 *   user pause, or unmount (`dispose()`), with graceful no-op fallback if AudioContext is absent.
 */

import type { LivingWorldPhaseId } from './warRoomLivingWorldEngine';

export interface MinimalAudioParam {
  value: number;
  setValueAtTime?: (value: number, startTime: number) => void;
  linearRampToValueAtTime?: (value: number, endTime: number) => void;
  exponentialRampToValueAtTime?: (value: number, endTime: number) => void;
  setTargetAtTime?: (target: number, startTime: number, timeConstant: number) => void;
  cancelScheduledValues?: (cancelTime: number) => void;
}

export interface MinimalAudioNode {
  connect: (destination: unknown) => unknown;
  disconnect?: () => void;
}

export interface MinimalGainNode extends MinimalAudioNode {
  gain: MinimalAudioParam;
}

export interface MinimalOscillatorNode extends MinimalAudioNode {
  type: OscillatorType;
  frequency: MinimalAudioParam;
  start: (when?: number) => void;
  stop: (when?: number) => void;
}

export interface MinimalBiquadFilterNode extends MinimalAudioNode {
  type: BiquadFilterType;
  frequency: MinimalAudioParam;
  Q: MinimalAudioParam;
}

export interface MinimalAudioContext {
  readonly state: AudioContextState;
  readonly currentTime: number;
  readonly destination: unknown;
  createGain: () => MinimalGainNode;
  createOscillator: () => MinimalOscillatorNode;
  createBiquadFilter: () => MinimalBiquadFilterNode;
  resume: () => Promise<void> | void;
  suspend: () => Promise<void> | void;
  close: () => Promise<void> | void;
}

export type AudioContextFactory = () => MinimalAudioContext | null;

export interface WarRoomAudioFoleyOptions {
  /** Optional DI factory for deterministic unit tests. */
  audioContextFactory?: AudioContextFactory;
  /** Optional master gain ceiling (default 0.16 for quiet studio comfort). */
  masterVolume?: number;
  /** Minimum interval between pipeline ticks in seconds (default 0.09s). */
  tickCooldownSec?: number;
}

export interface WarRoomAudioFoleyState {
  supported: boolean;
  enabled: boolean;
  silenced: boolean;
  disposed: boolean;
  contextCreated: boolean;
  activePhase: LivingWorldPhaseId;
  cueCount: number;
}

export interface WarRoomAudioFoleyController {
  isSupported: () => boolean;
  isEnabled: () => boolean;
  isSilenced: () => boolean;
  isContextCreated: () => boolean;
  getState: () => WarRoomAudioFoleyState;
  setEnabled: (nextEnabled: boolean) => boolean;
  toggle: () => boolean;
  setSilenced: (nextSilenced: boolean) => void;
  playPipelineTick: (intensity?: number) => void;
  playSprintDispatchCue: () => void;
  playCanaryProbePing: () => void;
  playSlaAlert: () => void;
  playReleaseVerifiedChord: () => void;
  playPhaseTransition: (phase: LivingWorldPhaseId) => void;
  stepCadence: (dtSec: number, phase: LivingWorldPhaseId, circuitTripped: boolean) => void;
  dispose: () => void;
}

interface AmbientBedRig {
  bedGain: MinimalGainNode;
  bedFilter: MinimalBiquadFilterNode;
  oscBase: MinimalOscillatorNode;
  oscFifth: MinimalOscillatorNode;
  lfoOsc: MinimalOscillatorNode;
  lfoGain: MinimalGainNode;
}

const DEFAULT_MASTER_VOLUME = 0.16;
const DEFAULT_TICK_COOLDOWN_SEC = 0.09;

const PHASE_BED_CUTOFF_HZ: Record<LivingWorldPhaseId, number> = {
  sprint_dispatch: 220,
  canary_probe: 265,
  incident_auto_heal: 310,
  global_rollout: 245,
};

const PHASE_TICK_CADENCE_SEC: Record<LivingWorldPhaseId, number> = {
  sprint_dispatch: 1.45,
  canary_probe: 1.15,
  incident_auto_heal: 0.92,
  global_rollout: 1.85,
};

function resolveNativeAudioContextConstructor(): (new () => MinimalAudioContext) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: new () => MinimalAudioContext;
    webkitAudioContext?: new () => MinimalAudioContext;
  };
  const Ctor = win.AudioContext ?? win.webkitAudioContext;
  return typeof Ctor === 'function' ? Ctor : null;
}

export function isWebAudioSupported(): boolean {
  return resolveNativeAudioContextConstructor() !== null;
}

function defaultAudioContextFactory(): MinimalAudioContext | null {
  const Ctor = resolveNativeAudioContextConstructor();
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function safeSetParam(param: MinimalAudioParam, value: number, atTime: number): void {
  if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(value, atTime);
  } else {
    param.value = value;
  }
}

function safeRampTarget(
  param: MinimalAudioParam,
  target: number,
  atTime: number,
  timeConstant: number
): void {
  if (typeof param.cancelScheduledValues === 'function') {
    param.cancelScheduledValues(atTime);
  }
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(target, atTime, timeConstant);
  } else if (typeof param.linearRampToValueAtTime === 'function') {
    param.linearRampToValueAtTime(target, atTime + timeConstant * 3);
  } else {
    param.value = target;
  }
}

function safeExponentialRamp(param: MinimalAudioParam, target: number, endTime: number): void {
  const clampedTarget = Math.max(0.0001, target);
  if (typeof param.exponentialRampToValueAtTime === 'function') {
    param.exponentialRampToValueAtTime(clampedTarget, endTime);
  } else if (typeof param.linearRampToValueAtTime === 'function') {
    param.linearRampToValueAtTime(clampedTarget, endTime);
  } else {
    param.value = clampedTarget;
  }
}

function safeLinearRamp(param: MinimalAudioParam, target: number, endTime: number): void {
  if (typeof param.linearRampToValueAtTime === 'function') {
    param.linearRampToValueAtTime(target, endTime);
  } else {
    param.value = target;
  }
}

function safeCallAsync(fn: (() => Promise<void> | void) | undefined): void {
  if (typeof fn !== 'function') return;
  try {
    const result = fn();
    if (result && typeof (result as Promise<void>).catch === 'function') {
      (result as Promise<void>).catch(() => undefined);
    }
  } catch {
    // Graceful no-op in restricted browser/headless contexts
  }
}

export function createWarRoomAudioFoley(
  options: WarRoomAudioFoleyOptions = {}
): WarRoomAudioFoleyController {
  const hasCustomFactory = typeof options.audioContextFactory === 'function';
  const contextFactory: AudioContextFactory =
    options.audioContextFactory ?? defaultAudioContextFactory;
  const masterVolume = Math.max(0.02, Math.min(0.4, options.masterVolume ?? DEFAULT_MASTER_VOLUME));
  const tickCooldownSec = Math.max(0.03, options.tickCooldownSec ?? DEFAULT_TICK_COOLDOWN_SEC);

  let ctx: MinimalAudioContext | null = null;
  let masterGain: MinimalGainNode | null = null;
  let bedRig: AmbientBedRig | null = null;

  let enabled = false;
  let silenced = false;
  let disposed = false;
  let activePhase: LivingWorldPhaseId = 'sprint_dispatch';
  let cueCount = 0;
  let lastTickAtSec = -10;
  let cadenceAccumulatorSec = 0;

  const checkSupported = (): boolean => {
    if (disposed) return false;
    return hasCustomFactory ? true : isWebAudioSupported();
  };

  const canEmitAudio = (): boolean => !disposed && enabled && !silenced && ctx !== null && masterGain !== null;

  const ensureContextAndBed = (): boolean => {
    if (disposed) return false;
    if (ctx && masterGain) return true;

    const created = contextFactory();
    if (!created) return false;

    try {
      const mGain = created.createGain();
      const now = created.currentTime;
      safeSetParam(mGain.gain, 0.0001, now);
      mGain.connect(created.destination);

      // Quiet operations-room ambient console bed (warm lowpass-filtered fifth hum + slow LFO)
      const bedFilter = created.createBiquadFilter();
      bedFilter.type = 'lowpass';
      safeSetParam(bedFilter.frequency, PHASE_BED_CUTOFF_HZ[activePhase], now);
      safeSetParam(bedFilter.Q, 0.75, now);

      const bedGain = created.createGain();
      safeSetParam(bedGain.gain, 0.24, now);

      const oscBase = created.createOscillator();
      oscBase.type = 'sine';
      safeSetParam(oscBase.frequency, 74, now);
      const baseGain = created.createGain();
      safeSetParam(baseGain.gain, 0.075, now);

      const oscFifth = created.createOscillator();
      oscFifth.type = 'triangle';
      safeSetParam(oscFifth.frequency, 111, now);
      const fifthGain = created.createGain();
      safeSetParam(fifthGain.gain, 0.038, now);

      const lfoOsc = created.createOscillator();
      lfoOsc.type = 'sine';
      safeSetParam(lfoOsc.frequency, 0.14, now);
      const lfoGain = created.createGain();
      safeSetParam(lfoGain.gain, 18, now);

      oscBase.connect(baseGain);
      baseGain.connect(bedFilter);
      oscFifth.connect(fifthGain);
      fifthGain.connect(bedFilter);

      lfoOsc.connect(lfoGain);
      lfoGain.connect(bedFilter.frequency);

      bedFilter.connect(bedGain);
      bedGain.connect(mGain);

      oscBase.start(now);
      oscFifth.start(now);
      lfoOsc.start(now);

      ctx = created;
      masterGain = mGain;
      bedRig = {
        bedGain,
        bedFilter,
        oscBase,
        oscFifth,
        lfoOsc,
        lfoGain,
      };
      return true;
    } catch {
      safeCallAsync(() => created.close());
      ctx = null;
      masterGain = null;
      bedRig = null;
      return false;
    }
  };

  const syncGainAndSuspend = (): void => {
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    const shouldSound = !disposed && enabled && !silenced;
    if (shouldSound) {
      safeCallAsync(() => ctx?.resume());
      safeRampTarget(masterGain.gain, masterVolume, now, 0.045);
    } else {
      safeRampTarget(masterGain.gain, 0.0001, now, 0.015);
      safeCallAsync(() => ctx?.suspend());
    }
  };

  const tuneAmbientBedForPhase = (phase: LivingWorldPhaseId): void => {
    activePhase = phase;
    if (!ctx || !bedRig) return;
    const now = ctx.currentTime;
    safeRampTarget(bedRig.bedFilter.frequency, PHASE_BED_CUTOFF_HZ[phase], now, 0.18);
  };

  const triggerEnvelopeTone = (params: {
    type: OscillatorType;
    startFreq: number;
    endFreq?: number;
    startDelaySec?: number;
    attackSec: number;
    durationSec: number;
    peakGain: number;
    filterType?: BiquadFilterType;
    filterFreq?: number;
    filterQ?: number;
  }): void => {
    if (!canEmitAudio() || !ctx || !masterGain) return;
    try {
      const startTime = ctx.currentTime + (params.startDelaySec ?? 0);
      const stopTime = startTime + params.durationSec + 0.03;

      const osc = ctx.createOscillator();
      osc.type = params.type;
      safeSetParam(osc.frequency, params.startFreq, startTime);
      if (params.endFreq !== undefined && params.endFreq !== params.startFreq) {
        safeExponentialRamp(osc.frequency, params.endFreq, startTime + params.durationSec);
      }

      const env = ctx.createGain();
      safeSetParam(env.gain, 0.0001, startTime);
      safeLinearRamp(env.gain, params.peakGain, startTime + params.attackSec);
      safeExponentialRamp(env.gain, 0.0001, startTime + params.durationSec);

      if (params.filterType && params.filterFreq) {
        const filter = ctx.createBiquadFilter();
        filter.type = params.filterType;
        safeSetParam(filter.frequency, params.filterFreq, startTime);
        safeSetParam(filter.Q, params.filterQ ?? 1.2, startTime);
        osc.connect(filter);
        filter.connect(env);
      } else {
        osc.connect(env);
      }

      env.connect(masterGain);
      osc.start(startTime);
      osc.stop(stopTime);
    } catch {
      // Safe no-op if audio node scheduling fails on degraded drivers
    }
  };

  const playPipelineTick = (intensity: number = 1): void => {
    if (!canEmitAudio() || !ctx) return;
    const now = ctx.currentTime;
    if (now - lastTickAtSec < tickCooldownSec) return;
    lastTickAtSec = now;
    cueCount += 1;

    const scale = Math.max(0.45, Math.min(1.25, intensity));
    triggerEnvelopeTone({
      type: 'triangle',
      startFreq: 1460 * (0.94 + scale * 0.06),
      endFreq: 860,
      attackSec: 0.004,
      durationSec: 0.042,
      peakGain: 0.28 * scale,
      filterType: 'bandpass',
      filterFreq: 1680,
      filterQ: 2.0,
    });
  };

  const playSprintDispatchCue = (): void => {
    if (!canEmitAudio()) return;
    cueCount += 1;
    // Crisp ascending two-step sprint queue confirmation (C5 -> E5)
    triggerEnvelopeTone({
      type: 'triangle',
      startFreq: 523.25,
      endFreq: 528,
      startDelaySec: 0,
      attackSec: 0.008,
      durationSec: 0.11,
      peakGain: 0.24,
      filterType: 'lowpass',
      filterFreq: 2100,
    });
    triggerEnvelopeTone({
      type: 'sine',
      startFreq: 659.25,
      startDelaySec: 0.075,
      attackSec: 0.01,
      durationSec: 0.16,
      peakGain: 0.26,
      filterType: 'lowpass',
      filterFreq: 2400,
    });
  };

  const playCanaryProbePing = (): void => {
    if (!canEmitAudio()) return;
    cueCount += 1;
    // Clean telemetry sonar ping (E5 -> B5 fifth sweep)
    triggerEnvelopeTone({
      type: 'sine',
      startFreq: 659.25,
      endFreq: 987.77,
      attackSec: 0.012,
      durationSec: 0.22,
      peakGain: 0.24,
      filterType: 'lowpass',
      filterFreq: 2600,
    });
    triggerEnvelopeTone({
      type: 'triangle',
      startFreq: 1318.5,
      startDelaySec: 0.06,
      attackSec: 0.006,
      durationSec: 0.14,
      peakGain: 0.11,
      filterType: 'bandpass',
      filterFreq: 1900,
      filterQ: 1.8,
    });
  };

  const playSlaAlert = (): void => {
    if (!canEmitAudio()) return;
    cueCount += 1;
    // Distinct dual-pulse SRE SLA warning chime (A5 -> Eb5 telemetry pager)
    triggerEnvelopeTone({
      type: 'triangle',
      startFreq: 880,
      endFreq: 840,
      startDelaySec: 0,
      attackSec: 0.008,
      durationSec: 0.125,
      peakGain: 0.34,
      filterType: 'lowpass',
      filterFreq: 2200,
    });
    triggerEnvelopeTone({
      type: 'triangle',
      startFreq: 622.25,
      endFreq: 595,
      startDelaySec: 0.135,
      attackSec: 0.008,
      durationSec: 0.18,
      peakGain: 0.36,
      filterType: 'lowpass',
      filterFreq: 2000,
    });
  };

  const playReleaseVerifiedChord = (): void => {
    if (!canEmitAudio()) return;
    cueCount += 1;
    // Warm major-9th harmonic chord (C4-E4-G4-B4-D5) confirming green global rollout
    const chordHz = [261.63, 329.63, 392.0, 493.88, 587.33];
    chordHz.forEach((freq, idx) => {
      triggerEnvelopeTone({
        type: idx < 2 ? 'sine' : 'triangle',
        startFreq: freq,
        startDelaySec: idx * 0.034,
        attackSec: 0.032,
        durationSec: 0.58 - idx * 0.03,
        peakGain: idx === 0 ? 0.18 : 0.13,
        filterType: 'lowpass',
        filterFreq: 2400,
      });
    });
  };

  const playPhaseTransition = (phase: LivingWorldPhaseId): void => {
    tuneAmbientBedForPhase(phase);
    cadenceAccumulatorSec = 0;
    if (!canEmitAudio()) return;

    switch (phase) {
      case 'sprint_dispatch':
        playSprintDispatchCue();
        break;
      case 'canary_probe':
        playCanaryProbePing();
        break;
      case 'incident_auto_heal':
        playSlaAlert();
        break;
      case 'global_rollout':
        playReleaseVerifiedChord();
        break;
    }
  };

  const stepCadence = (
    dtSec: number,
    phase: LivingWorldPhaseId,
    circuitTripped: boolean
  ): void => {
    if (!canEmitAudio() || !Number.isFinite(dtSec) || dtSec <= 0) return;
    cadenceAccumulatorSec += Math.min(dtSec, 0.05);
    const interval = circuitTripped ? 0.78 : PHASE_TICK_CADENCE_SEC[phase];
    if (cadenceAccumulatorSec >= interval) {
      cadenceAccumulatorSec = 0;
      playPipelineTick(circuitTripped ? 1.15 : 0.78);
    }
  };

  const setEnabled = (nextEnabled: boolean): boolean => {
    if (disposed) return false;
    if (!nextEnabled) {
      enabled = false;
      syncGainAndSuspend();
      return false;
    }

    const ready = ensureContextAndBed();
    if (!ready) {
      enabled = false;
      return false;
    }

    enabled = true;
    cadenceAccumulatorSec = 0;
    syncGainAndSuspend();
    if (!silenced) {
      playPipelineTick(0.95);
    }
    return true;
  };

  const toggle = (): boolean => setEnabled(!enabled);

  const setSilenced = (nextSilenced: boolean): void => {
    if (disposed) return;
    if (silenced === nextSilenced) return;
    silenced = nextSilenced;
    syncGainAndSuspend();
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    enabled = false;
    silenced = true;

    if (bedRig) {
      try {
        bedRig.oscBase.stop();
      } catch {
        // Ignore already-stopped oscillator
      }
      try {
        bedRig.oscFifth.stop();
      } catch {
        // Ignore already-stopped oscillator
      }
      try {
        bedRig.lfoOsc.stop();
      } catch {
        // Ignore already-stopped oscillator
      }
      bedRig.oscBase.disconnect?.();
      bedRig.oscFifth.disconnect?.();
      bedRig.lfoOsc.disconnect?.();
      bedRig.lfoGain.disconnect?.();
      bedRig.bedFilter.disconnect?.();
      bedRig.bedGain.disconnect?.();
      bedRig = null;
    }

    if (masterGain) {
      masterGain.disconnect?.();
      masterGain = null;
    }

    if (ctx) {
      const targetCtx = ctx;
      ctx = null;
      safeCallAsync(() => targetCtx.close());
    }
  };

  return {
    isSupported: checkSupported,
    isEnabled: () => enabled && !disposed,
    isSilenced: () => silenced,
    isContextCreated: () => ctx !== null,
    getState: () => ({
      supported: checkSupported(),
      enabled: enabled && !disposed,
      silenced,
      disposed,
      contextCreated: ctx !== null,
      activePhase,
      cueCount,
    }),
    setEnabled,
    toggle,
    setSilenced,
    playPipelineTick,
    playSprintDispatchCue,
    playCanaryProbePing,
    playSlaAlert,
    playReleaseVerifiedChord,
    playPhaseTransition,
    stepCadence,
    dispose,
  };
}
