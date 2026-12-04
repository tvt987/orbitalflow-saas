import { describe, expect, it } from 'vitest';
import {
  MAX_FRAME_DT_SEC,
  MODULE_TAB_ORDER,
  TELEMETRY_INTERVAL_MS,
  clampFrameDelta,
  computeDampFactor,
  createFpsTelemetryTracker,
  formatFpsTelemetry,
  isEditableKeyboardTarget,
  resolveOrbitalShortcut,
  shouldRunRafLoop,
} from '../studioMotion';

describe('Wave 9 Studio Motion & rAF Lifecycle (orbitalflow-saas)', () => {
  it('clamps frame delta to <= 0.05s and resets cleanly after tab wake', () => {
    expect(clampFrameDelta(2000, 0)).toBe(0);
    expect(clampFrameDelta(2008.33, 2000)).toBeCloseTo(0.00833, 4);
    expect(clampFrameDelta(9000, 2000)).toBe(MAX_FRAME_DT_SEC);
  });

  it('maintains frame-rate-independent damping at 60Hz and 120Hz', () => {
    const step60 = 1 - computeDampFactor(11, 1 / 60);
    const twoSteps120 = Math.pow(1 - computeDampFactor(11, 1 / 120), 2);
    expect(twoSteps120).toBeCloseTo(step60, 8);
  });

  it('pauses rAF on document.hidden, off-screen IntersectionObserver, or user pause', () => {
    expect(shouldRunRafLoop(false, true, false)).toBe(true);
    expect(shouldRunRafLoop(true, true, false)).toBe(false);
    expect(shouldRunRafLoop(false, false, false)).toBe(false);
    expect(shouldRunRafLoop(false, true, true)).toBe(false);
  });

  it('throttles FPS telemetry to >= 500ms windows without 60Hz React re-renders', () => {
    const tracker = createFpsTelemetryTracker(TELEMETRY_INTERVAL_MS);
    expect(tracker.sample(0)).toBeNull();
    let result = null;
    for (let i = 1; i <= 29; i += 1) {
      result = tracker.sample(i * 16.67);
    }
    expect(result).toBeNull();
    const emitted = tracker.sample(31 * 16.67);
    expect(emitted).not.toBeNull();
    expect(emitted!.label).toMatch(/^\d+ FPS · \d+\.\dms$/);
    expect(formatFpsTelemetry(0, 0, true)).toBe('PAUSED · 0.0ms');
  });

  it('maps 1-9 module tabs, Space, R, L, ? while preserving Ctrl+K / Ctrl+Z and input safety', () => {
    expect(MODULE_TAB_ORDER).toHaveLength(9);
    const main = { tagName: 'MAIN', isContentEditable: false } as unknown as EventTarget;
    expect(resolveOrbitalShortcut({ key: '1', target: main })).toEqual({ type: 'select_module', index: 0 });
    expect(resolveOrbitalShortcut({ key: '9', target: main })).toEqual({ type: 'select_module', index: 8 });
    expect(resolveOrbitalShortcut({ key: ' ', code: 'Space', target: main })).toEqual({ type: 'toggle_play_pause' });
    expect(resolveOrbitalShortcut({ key: 'R', target: main })).toEqual({ type: 'reset_view' });
    expect(resolveOrbitalShortcut({ key: 'l', target: main })).toEqual({ type: 'toggle_locale' });
    expect(resolveOrbitalShortcut({ key: '?', target: main })).toEqual({ type: 'toggle_help' });

    const input = { tagName: 'INPUT', isContentEditable: false } as unknown as EventTarget;
    expect(isEditableKeyboardTarget(input)).toBe(true);
    expect(resolveOrbitalShortcut({ key: 'r', target: input })).toBeNull();
    expect(resolveOrbitalShortcut({ key: 'k', ctrlKey: true, target: main })).toBeNull();
    expect(resolveOrbitalShortcut({ key: 'z', ctrlKey: true, target: main })).toBeNull();
  });
});
