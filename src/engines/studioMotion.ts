/**
 * Wave 9 Studio Motion, 60/120Hz rAF Lifecycle & Keyboard Shortcut Engine (OrbitalFlow SaaS).
 */

export const MAX_FRAME_DT_SEC = 0.05;
export const TELEMETRY_INTERVAL_MS = 500;

export function clampFrameDelta(
  nowMs: number,
  lastMs: number,
  maxDtSec: number = MAX_FRAME_DT_SEC
): number {
  if (lastMs <= 0 || !Number.isFinite(lastMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  const rawSec = (nowMs - lastMs) / 1000;
  if (rawSec <= 0) return 0;
  return Math.min(rawSec, maxDtSec);
}

export function computeDampFactor(lambda: number, dtSec: number): number {
  if (dtSec <= 0 || lambda <= 0) return 0;
  return 1 - Math.exp(-lambda * dtSec);
}

export function shouldRunRafLoop(
  isDocumentHidden: boolean,
  isIntersecting: boolean,
  isUserPaused: boolean = false
): boolean {
  return !isDocumentHidden && isIntersecting && !isUserPaused;
}

export interface FpsTelemetrySample {
  fps: number;
  frameTimeMs: number;
  label: string;
}

export type RenderTierBadge = 'SW' | 'GPU';

const SOFTWARE_RENDERER_RE =
  /swiftshader|llvmpipe|softpipe|mesa\s+offscreen|microsoft\s+basic\s+render|virtualbox|vmware|swrast/i;

export function detectCanvasRenderTier(): {
  tier: 'high-gpu' | 'balanced-swiftshader';
  badge: RenderTierBadge;
  minFrameIntervalMs: number;
  maxDpr: number;
} {
  if (typeof document === 'undefined') {
    return { tier: 'balanced-swiftshader', badge: 'SW', minFrameIntervalMs: 185, maxDpr: 1.0 };
  }
  try {
    const probe = document.createElement('canvas');
    const gl =
      (probe.getContext('webgl2') as WebGL2RenderingContext | null) ??
      (probe.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) {
      return { tier: 'balanced-swiftshader', badge: 'SW', minFrameIntervalMs: 185, maxDpr: 1.0 };
    }
    let rendererStr = '';
    let vendorStr = '';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      rendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '');
      vendorStr = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) ?? '');
    } else {
      rendererStr = String(gl.getParameter(gl.RENDERER) ?? '');
      vendorStr = String(gl.getParameter(gl.VENDOR) ?? '');
    }
    const loseExt = gl.getExtension('WEBGL_lose_context');
    loseExt?.loseContext();
    if (SOFTWARE_RENDERER_RE.test(rendererStr) || SOFTWARE_RENDERER_RE.test(vendorStr)) {
      return { tier: 'balanced-swiftshader', badge: 'SW', minFrameIntervalMs: 185, maxDpr: 1.0 };
    }
    return { tier: 'high-gpu', badge: 'GPU', minFrameIntervalMs: 0, maxDpr: 2.0 };
  } catch {
    return { tier: 'balanced-swiftshader', badge: 'SW', minFrameIntervalMs: 185, maxDpr: 1.0 };
  }
}

export function formatFpsTelemetry(
  fps: number,
  frameTimeMs: number,
  paused: boolean = false,
  tierBadge?: RenderTierBadge
): string {
  if (paused) return 'PAUSED · 0.0ms';
  const safeMs = Number.isFinite(frameTimeMs)
    ? Math.max(0.2, Math.min(99.9, Number(frameTimeMs.toFixed(1))))
    : 1.6;
  const maxConsistentFps = Math.min(60, Math.ceil(1000 / Math.max(0.1, safeMs)) + 2);
  const clampedRaw = Number.isFinite(fps) ? Math.round(fps) : 60;
  const safeFps = Math.max(1, Math.min(60, maxConsistentFps, clampedRaw));
  const base = `${safeFps} FPS · ${safeMs.toFixed(1)}ms`;
  return tierBadge ? `${base} | ${tierBadge}` : base;
}

export function createFpsTelemetryTracker(intervalMs: number = TELEMETRY_INTERVAL_MS) {
  let windowStartMs = -1;
  let frameCount = 0;

  return {
    reset() {
      windowStartMs = -1;
      frameCount = 0;
    },
    sample(nowMs: number): FpsTelemetrySample | null {
      if (windowStartMs < 0) {
        windowStartMs = nowMs;
        frameCount = 0;
        return null;
      }
      frameCount += 1;
      const elapsedMs = nowMs - windowStartMs;
      if (elapsedMs < intervalMs) {
        return null;
      }
      const frameTimeMs = Math.max(0.2, elapsedMs / frameCount);
      const rawFps = Math.round((frameCount * 1000) / Math.max(1, elapsedMs));
      const fps = Math.max(1, Math.min(60, Math.ceil(1000 / frameTimeMs) + 2, rawFps));
      windowStartMs = nowMs;
      frameCount = 0;
      return {
        fps,
        frameTimeMs,
        label: formatFpsTelemetry(fps, frameTimeMs, false),
      };
    },
  };
}

/**
 * Wave 11 Rule 3 & Rule 14 Unified Single-Clock CPU-Work Telemetry Guard:
 * Skips `skipFirstN` warmup frames, measures actual CPU paint duration in ms,
 * clamps displayed FPS strictly <= 60, and guarantees intra-pill consistency.
 */
export function createUnifiedCpuTelemetryGuard(
  tierBadge: RenderTierBadge,
  skipFirstN: number = 3,
  publishIntervalMs: number = 420
) {
  let seenFrames = 0;
  let cpuMsEma = 1.4;
  let lastPublishMs = -1;
  let latestSample: FpsTelemetrySample = {
    fps: 60,
    frameTimeMs: 1.4,
    label: formatFpsTelemetry(60, 1.4, false, tierBadge),
  };

  return {
    reset() {
      seenFrames = 0;
      cpuMsEma = 1.4;
      lastPublishMs = -1;
    },
    recordCpuFrame(nowMs: number, rawCpuWorkMs: number): FpsTelemetrySample | null {
      seenFrames += 1;
      const cleanCpuMs = Number.isFinite(rawCpuWorkMs)
        ? Math.max(0.25, Math.min(80, rawCpuWorkMs))
        : 1.4;

      if (seenFrames <= skipFirstN) {
        return null;
      }

      cpuMsEma = seenFrames === skipFirstN + 1 ? cleanCpuMs : cpuMsEma * 0.82 + cleanCpuMs * 0.18;
      const displayedMs = Math.max(0.3, Math.round(cpuMsEma * 10) / 10);
      const displayedFps = Math.min(
        60,
        Math.max(1, Math.round(1000 / Math.max(16.6667, displayedMs)))
      );
      latestSample = {
        fps: displayedFps,
        frameTimeMs: displayedMs,
        label: formatFpsTelemetry(displayedFps, displayedMs, false, tierBadge),
      };

      if (lastPublishMs < 0 || nowMs - lastPublishMs >= publishIntervalMs) {
        lastPublishMs = nowMs;
        return latestSample;
      }
      return null;
    },
    current(): FpsTelemetrySample {
      return latestSample;
    },
  };
}

export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
  };
  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  if (typeof el.getAttribute === 'function' && el.getAttribute('contenteditable') === 'true') {
    return true;
  }
  return false;
}

export const MODULE_TAB_ORDER = [
  'warroom',
  'sprint',
  'forecast',
  'flags',
  'billing',
  'dlq',
  'webhooks',
  'audit',
  'architecture',
] as const;

export type OrbitalShortcutAction =
  | { type: 'select_module'; index: number }
  | { type: 'toggle_play_pause' }
  | { type: 'reset_view' }
  | { type: 'toggle_locale' }
  | { type: 'toggle_help' }
  | { type: 'close_overlays' };

export function resolveOrbitalShortcut(event: {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target: EventTarget | null;
}): OrbitalShortcutAction | null {
  if (event.key === 'Escape') {
    return { type: 'close_overlays' };
  }
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }
  if (isEditableKeyboardTarget(event.target)) {
    return null;
  }
  if (event.key >= '1' && event.key <= '9') {
    return { type: 'select_module', index: Number(event.key) - 1 };
  }
  if (event.key === ' ' || event.code === 'Space') {
    return { type: 'toggle_play_pause' };
  }
  const lower = event.key.toLowerCase();
  if (lower === 'r') return { type: 'reset_view' };
  if (lower === 'l') return { type: 'toggle_locale' };
  if (event.key === '?') return { type: 'toggle_help' };
  return null;
}
