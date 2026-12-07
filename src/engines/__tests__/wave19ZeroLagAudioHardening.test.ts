import { describe, expect, it, vi } from 'vitest';
import viteCfg from '../../../vite.config.ts?raw';
import indexHtml from '../../../index.html?raw';
import appSource from '../../App.tsx?raw';
import warRoomSource from '../../components/WarRoomLiveStage.tsx?raw';
import monteCarloSource from '../../components/MonteCarloForecastView.tsx?raw';
import billingSource from '../../components/BillingUsageView.tsx?raw';
import flagsSource from '../../components/FeatureFlagsExperimentLab.tsx?raw';
import sprintSource from '../../components/SprintBoardGanttView.tsx?raw';
import audioSource from '../warroomAudioFoley.ts?raw';
import {
  type MinimalAudioContext,
  type MinimalBiquadFilterNode,
  type MinimalGainNode,
  type MinimalOscillatorNode,
  createWarRoomAudioFoley,
} from '../warroomAudioFoley';

const ALL_PROD_SOURCES = import.meta.glob(
  ['../../**/*.ts', '../../**/*.tsx', '../../**/*.css', '!../../**/*.test.ts', '!../../**/__tests__/**'],
  { query: '?raw', import: 'default', eager: true }
) as Record<string, string>;

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function createFakeAudioContext() {
  let state: AudioContextState = 'suspended';
  let currentTime = 1.0;

  const oscillators: Array<{
    node: MinimalOscillatorNode;
    started: boolean;
    stopped: boolean;
  }> = [];
  const gains: MinimalGainNode[] = [];
  const filters: MinimalBiquadFilterNode[] = [];

  const resume = vi.fn(() => {
    state = 'running';
    return Promise.resolve();
  });
  const suspend = vi.fn(() => {
    state = 'suspended';
    return Promise.resolve();
  });
  const close = vi.fn(() => {
    state = 'closed';
    return Promise.resolve();
  });

  const makeParam = (initial = 0) => ({
    value: initial,
    setValueAtTime: vi.fn((v: number) => {
      param.value = v;
    }),
    linearRampToValueAtTime: vi.fn((v: number) => {
      param.value = v;
    }),
    exponentialRampToValueAtTime: vi.fn((v: number) => {
      param.value = v;
    }),
    setTargetAtTime: vi.fn((v: number) => {
      param.value = v;
    }),
    cancelScheduledValues: vi.fn(),
  });
  let param = makeParam(0);

  const ctx: MinimalAudioContext = {
    get state() {
      return state;
    },
    get currentTime() {
      return currentTime;
    },
    destination: { kind: 'destination' },
    createGain: () => {
      param = makeParam(1);
      const gainNode: MinimalGainNode = {
        gain: param,
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(gainNode);
      return gainNode;
    },
    createOscillator: () => {
      const entry = {
        started: false,
        stopped: false,
        node: null as unknown as MinimalOscillatorNode,
      };
      const freqParam = makeParam(440);
      entry.node = {
        type: 'sine',
        frequency: freqParam,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(() => {
          entry.started = true;
        }),
        stop: vi.fn(() => {
          entry.stopped = true;
        }),
      };
      oscillators.push(entry);
      return entry.node;
    },
    createBiquadFilter: () => {
      const fNode: MinimalBiquadFilterNode = {
        type: 'lowpass',
        frequency: makeParam(350),
        Q: makeParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(fNode);
      return fNode;
    },
    resume,
    suspend,
    close,
  };

  return {
    ctx,
    oscillators,
    gains,
    filters,
    resume,
    suspend,
    close,
    advanceTime: (sec: number) => {
      currentTime += sec;
    },
  };
}

describe('Wave 19H — Opt-In Procedural Web Audio War-Room Foley', () => {
  it('starts muted by default and allocates ZERO AudioContext before explicit user opt-in', () => {
    const factory = vi.fn(() => createFakeAudioContext().ctx);
    const foley = createWarRoomAudioFoley({ audioContextFactory: factory });

    expect(foley.isEnabled()).toBe(false);
    expect(foley.isContextCreated()).toBe(false);

    // Calling every cue method while muted must remain a silent no-op with 0 AudioContext creation
    foley.playPipelineTick();
    foley.playSprintDispatchCue();
    foley.playCanaryProbePing();
    foley.playSlaAlert();
    foley.playReleaseVerifiedChord();
    foley.playPhaseTransition('incident_auto_heal');
    foley.stepCadence(0.05, 'sprint_dispatch', false);

    expect(factory).not.toHaveBeenCalled();
    expect(foley.isContextCreated()).toBe(false);
    expect(foley.getState().cueCount).toBe(0);
  });

  it('creates AudioContext lazily on opt-in, synthesizes operations bed + phase cues, and obeys tick cooldown', () => {
    const fake = createFakeAudioContext();
    const factory = vi.fn(() => fake.ctx);
    const foley = createWarRoomAudioFoley({
      audioContextFactory: factory,
      tickCooldownSec: 0.1,
    });

    const on = foley.toggle();
    expect(on).toBe(true);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(foley.isContextCreated()).toBe(true);
    expect(fake.resume).toHaveBeenCalledTimes(1);
    // Operations-room ambient bed (base + fifth + LFO) + 1 opt-in confirmation tick
    expect(fake.oscillators.length).toBeGreaterThanOrEqual(4);
    expect(fake.filters.length).toBeGreaterThanOrEqual(1);

    // Cooldown suppresses duplicate rapid ticks within 100ms
    const cuesAfterEnable = foley.getState().cueCount;
    foley.playPipelineTick(1.0);
    expect(foley.getState().cueCount).toBe(cuesAfterEnable);

    fake.advanceTime(0.15);
    foley.playPipelineTick(0.9);
    expect(foley.getState().cueCount).toBe(cuesAfterEnable + 1);

    // Phase transition router fires distinct mission-control cues for all 4 Living World phases
    const beforePhases = fake.oscillators.length;
    foley.playPhaseTransition('sprint_dispatch');
    foley.playPhaseTransition('canary_probe');
    foley.playPhaseTransition('incident_auto_heal');
    foley.playPhaseTransition('global_rollout');
    // 2 + 2 + 2 + 5 = 11 cue oscillators across the 4 phases
    expect(fake.oscillators.length - beforePhases).toBe(11);
    expect(foley.getState().activePhase).toBe('global_rollout');
  });

  it('auto-silences immediately on host pause/hidden/docs open and cleanly disposes all nodes on unmount', () => {
    const fake = createFakeAudioContext();
    const foley = createWarRoomAudioFoley({ audioContextFactory: () => fake.ctx });

    foley.setEnabled(true);
    expect(fake.ctx.state).toBe('running');

    // Simulates tvt:pause-bg-webgl / document.hidden / Docs drawer open
    foley.setSilenced(true);
    expect(foley.isSilenced()).toBe(true);
    expect(fake.suspend).toHaveBeenCalled();
    const cuesWhileSilenced = foley.getState().cueCount;
    fake.advanceTime(0.5);
    foley.playSlaAlert();
    foley.stepCadence(0.05, 'incident_auto_heal', true);
    expect(foley.getState().cueCount).toBe(cuesWhileSilenced);

    // Resume when Docs drawer closes / tab visible again
    foley.setSilenced(false);
    expect(foley.isSilenced()).toBe(false);
    expect(fake.ctx.state).toBe('running');
    foley.playReleaseVerifiedChord();
    expect(foley.getState().cueCount).toBe(cuesWhileSilenced + 1);

    // Unmount cleanup is thorough and idempotent
    foley.dispose();
    foley.dispose();
    expect(foley.isEnabled()).toBe(false);
    expect(foley.isContextCreated()).toBe(false);
    expect(fake.close).toHaveBeenCalledTimes(1);
    expect(fake.oscillators[0].stopped).toBe(true);
    expect(fake.oscillators[1].stopped).toBe(true);
    expect(fake.oscillators[2].stopped).toBe(true);
    expect(foley.setEnabled(true)).toBe(false);
  });

  it('falls back safely as a no-op when AudioContext is absent', () => {
    const foley = createWarRoomAudioFoley({ audioContextFactory: () => null });
    expect(foley.setEnabled(true)).toBe(false);
    expect(foley.isEnabled()).toBe(false);
    expect(foley.isContextCreated()).toBe(false);
    expect(() => {
      foley.playPipelineTick();
      foley.playSlaAlert();
      foley.playReleaseVerifiedChord();
      foley.playPhaseTransition('global_rollout');
      foley.stepCadence(0.05, 'global_rollout', false);
      foley.setSilenced(true);
      foley.dispose();
    }).not.toThrow();
  });
});

describe('Wave 19H — Lean T=0 Bundle Preload, Zero-Lag Concurrency & Hygiene Guards', () => {
  it('excludes lazy ProjectDocsDrawer and heavy workbench/stage chunks from modulePreload and keeps preload-helper in react-vendor', () => {
    expect(viteCfg).toContain('modulePreload');
    expect(viteCfg).toContain('resolveDependencies');
    expect(viteCfg).toContain("dep.includes('ProjectDocsDrawer')");
    expect(viteCfg).toContain("dep.includes('workbench-deep')");
    expect(viteCfg).toContain("dep.includes('warroom-stage')");
    expect(viteCfg).toContain("id.includes('vite/preload-helper')");
    expect(viteCfg).toContain("return 'react-vendor'");
    expect(viteCfg).toContain("return 'app-core'");
  });

  it('uses React 19 startTransition & useDeferredValue across hot SaaS workflow/billing/telemetry/slider views', () => {
    for (const [label, src] of [
      ['App.tsx', appSource],
      ['WarRoomLiveStage.tsx', warRoomSource],
      ['MonteCarloForecastView.tsx', monteCarloSource],
      ['BillingUsageView.tsx', billingSource],
      ['FeatureFlagsExperimentLab.tsx', flagsSource],
      ['SprintBoardGanttView.tsx', sprintSource],
    ] as const) {
      expect(src, `${label} must use useDeferredValue`).toContain('useDeferredValue');
      expect(src, `${label} must use startTransition`).toContain('startTransition');
    }
  });

  it('wires DPR <= 2 clamp, tvt:pause-bg-webgl, document.hidden, bilingual Sound pill, and zero external audio URLs', () => {
    expect(warRoomSource).toContain('Math.min(2, nativeDpr, effectiveMaxDpr)');
    expect(warRoomSource).toContain('tvt:pause-bg-webgl');
    expect(warRoomSource).toContain('document.hidden');
    expect(warRoomSource).toContain('data-testid="btn-warroom-sound"');
    expect(warRoomSource).toContain('Sound: OFF');
    expect(warRoomSource).toContain('Sound: ON');
    expect(warRoomSource).toContain('Âm Thanh: TẮT');
    expect(warRoomSource).toContain('Âm Thanh: BẬT');
    expect(audioSource).not.toMatch(/https?:\/\/|\.(mp3|wav|ogg|m4a)\b/i);
  });

  it('enforces zero backdrop-filter, zero UI emojis, and strict CSP across all production files', () => {
    const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    const entries = Object.entries(ALL_PROD_SOURCES);
    expect(entries.length).toBeGreaterThanOrEqual(20);

    for (const [rel, raw] of entries) {
      const code = stripComments(raw);
      expect(code, `${rel} must not contain backdrop-filter or backdrop-blur`).not.toMatch(
        /backdrop-filter|backdrop-blur/i
      );
      expect(emojiRe.test(raw), `${rel} must not contain Unicode emojis or dingbats`).toBe(false);
    }
    expect(emojiRe.test(indexHtml)).toBe(false);
    expect(indexHtml).toContain("default-src 'self'");
  });
});
