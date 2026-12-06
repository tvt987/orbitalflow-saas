/**
 * OrbitalFlow SaaS — Wave 18 Living World & Mission Control Choreography Engine
 *
 * Pure deterministic state machine and kinematics engine driving:
 * 1. Four interactive SaaS Mission Control War Room choreography phases:
 *    - `sprint_dispatch`: VP of Engineering queueing prioritized epics, pods launching into build lane
 *    - `canary_probe`: Telemetry drones scanning live p99 latency & error budgets across regions
 *    - `incident_auto_heal`: AI Ops Specialist isolating hot-spot node, healing drone rerouting traffic
 *    - `global_rollout`: Synchronized multi-region green deployment wave & SLA confirmation
 * 2. Expressive human operator kinematics (VP Maya Lin & AI Ops Specialist Kai Sato):
 *    blinking, breathing, eye gaze tracking, typing cadence, gesturing arm elevation, and mood.
 * 3. Autonomous Workflow Courier Pods / CI-CD Deployment Drones traversing Build -> Canary ->
 *    Multi-Region gates, telemetry scan cones, and luminous incident auto-heal arc beams.
 * 4. Multi-region rollout telemetry (`US-EAST`, `EU-WEST`, `AP-SOUTH`) + rAF lifecycle gating.
 */

import type { Locale } from '../i18n/translations';
import { MAX_FRAME_DT_SEC } from './studioMotion';

export type LivingWorldPhaseId =
  | 'sprint_dispatch'
  | 'canary_probe'
  | 'incident_auto_heal'
  | 'global_rollout';

export const LIVING_WORLD_PHASE_ORDER: readonly LivingWorldPhaseId[] = [
  'sprint_dispatch',
  'canary_probe',
  'incident_auto_heal',
  'global_rollout',
] as const;

export const DEFAULT_PHASE_DWELL_SEC = 8.5;

export interface LivingWorldPhaseSpec {
  id: LivingWorldPhaseId;
  index: number;
  code: string;
  labelEn: string;
  labelVi: string;
  summaryEn: string;
  summaryVi: string;
  accentHex: string;
  accentDarkHex: string;
  directorStatusEn: string;
  directorStatusVi: string;
  opsStatusEn: string;
  opsStatusVi: string;
  targetRolloutWave: number; // 0..1
  hotspotActive: boolean;
  scanBeamActive: boolean;
  healBeamActive: boolean;
  globalWaveActive: boolean;
}

export const LIVING_WORLD_PHASES: Record<LivingWorldPhaseId, LivingWorldPhaseSpec> = {
  sprint_dispatch: {
    id: 'sprint_dispatch',
    index: 0,
    code: '01',
    labelEn: 'Sprint Dispatch',
    labelVi: 'Điều phối Sprint',
    summaryEn: 'Release Director queueing critical epics; CI-CD pods launching into Build lane',
    summaryVi: 'Giám đốc phát hành xếp hàng epic ưu tiên; pod CI-CD phóng vào luồng Build',
    accentHex: '#4F46E5',
    accentDarkHex: '#818CF8',
    directorStatusEn: 'QUEUING 4 EPICS',
    directorStatusVi: 'XẾP 4 EPIC MỚI',
    opsStatusEn: 'BUILD LANE ARMED',
    opsStatusVi: 'LUỒNG BUILD SẴN SÀNG',
    targetRolloutWave: 0.32,
    hotspotActive: false,
    scanBeamActive: false,
    healBeamActive: false,
    globalWaveActive: false,
  },
  canary_probe: {
    id: 'canary_probe',
    index: 1,
    code: '02',
    labelEn: 'Canary Probe',
    labelVi: 'Thăm dò Canary',
    summaryEn: 'Telemetry drones sweeping p99 latency & error budgets across edge regions',
    summaryVi: 'Drone đo đạc quét độ trễ p99 và ngân sách lỗi trên các cụm khu vực',
    accentHex: '#7C3AED',
    accentDarkHex: '#A78BFA',
    directorStatusEn: 'AUDITING p99 BUDGET',
    directorStatusVi: 'KIỂM TOÁN p99',
    opsStatusEn: 'SCANNING 3 REGIONS',
    opsStatusVi: 'QUÉT 3 KHU VỰC',
    targetRolloutWave: 0.58,
    hotspotActive: false,
    scanBeamActive: true,
    healBeamActive: false,
    globalWaveActive: false,
  },
  incident_auto_heal: {
    id: 'incident_auto_heal',
    index: 2,
    code: '03',
    labelEn: 'Incident Auto-Heal',
    labelVi: 'Tự phục hồi Sự cố',
    summaryEn: 'AI Ops isolating tenant hot-spot; healing drone firing recovery arc & rerouting',
    summaryVi: 'AI Ops cô lập điểm nóng; drone phục hồi bắn tia tái tạo và chuyển hướng lưu lượng',
    accentHex: '#D97706',
    accentDarkHex: '#FBBF24',
    directorStatusEn: 'ISOLATING BLAST',
    directorStatusVi: 'CÔ LẬP ẢNH HƯỞNG',
    opsStatusEn: 'HEAL ARC ACTIVE',
    opsStatusVi: 'TIA PHỤC HỒI BẬT',
    targetRolloutWave: 0.44,
    hotspotActive: true,
    scanBeamActive: false,
    healBeamActive: true,
    globalWaveActive: false,
  },
  global_rollout: {
    id: 'global_rollout',
    index: 3,
    code: '04',
    labelEn: 'Global Rollout',
    labelVi: 'Phát hành Toàn cầu',
    summaryEn: 'Synchronized multi-region green deployment wave & 99.99% SLA confirmation',
    summaryVi: 'Sóng phát hành xanh đồng bộ đa khu vực và xác nhận SLA 99.99%',
    accentHex: '#059669',
    accentDarkHex: '#34D399',
    directorStatusEn: 'SLA 99.99% LOCK',
    directorStatusVi: 'KHÓA SLA 99.99%',
    opsStatusEn: 'ALL REGIONS GREEN',
    opsStatusVi: 'TOÀN BỘ XANH',
    targetRolloutWave: 1.0,
    hotspotActive: false,
    scanBeamActive: false,
    healBeamActive: false,
    globalWaveActive: true,
  },
};

export function getPhaseLabel(phase: LivingWorldPhaseId, locale: Locale): string {
  const spec = LIVING_WORLD_PHASES[phase];
  return locale === 'vi' ? spec.labelVi : spec.labelEn;
}

export function getPhaseSummary(phase: LivingWorldPhaseId, locale: Locale): string {
  const spec = LIVING_WORLD_PHASES[phase];
  return locale === 'vi' ? spec.summaryVi : spec.summaryEn;
}

export interface LivingWorldDirectorState {
  phase: LivingWorldPhaseId;
  autoCycle: boolean;
  phaseElapsedSec: number;
  totalElapsedSec: number;
  phaseDwellSec: number;
  transitionBlend: number; // 0..1 smooth blend into current phase
  cycleCount: number;
}

export function createInitialLivingWorldState(
  initialPhase: LivingWorldPhaseId = 'sprint_dispatch',
  autoCycle: boolean = true,
  phaseDwellSec: number = DEFAULT_PHASE_DWELL_SEC
): LivingWorldDirectorState {
  return {
    phase: initialPhase,
    autoCycle,
    phaseElapsedSec: 0,
    totalElapsedSec: 0,
    phaseDwellSec: Math.max(2, phaseDwellSec),
    transitionBlend: 1,
    cycleCount: 0,
  };
}

export function getNextLivingWorldPhase(current: LivingWorldPhaseId): LivingWorldPhaseId {
  const idx = LIVING_WORLD_PHASE_ORDER.indexOf(current);
  const nextIdx = (idx + 1) % LIVING_WORLD_PHASE_ORDER.length;
  return LIVING_WORLD_PHASE_ORDER[nextIdx];
}

export function selectLivingWorldPhase(
  state: LivingWorldDirectorState,
  nextPhase: LivingWorldPhaseId,
  options?: { disableAutoCycle?: boolean }
): LivingWorldDirectorState {
  const nextAutoCycle =
    options?.disableAutoCycle !== undefined ? !options.disableAutoCycle : state.autoCycle;
  if (state.phase === nextPhase && state.autoCycle === nextAutoCycle) {
    return {
      ...state,
      phaseElapsedSec: 0,
      transitionBlend: 0.35,
    };
  }
  return {
    ...state,
    phase: nextPhase,
    autoCycle: nextAutoCycle,
    phaseElapsedSec: 0,
    transitionBlend: 0,
  };
}

export function toggleLivingWorldAutoCycle(
  state: LivingWorldDirectorState
): LivingWorldDirectorState {
  return {
    ...state,
    autoCycle: !state.autoCycle,
    phaseElapsedSec: 0,
  };
}

/**
 * Advances the Living World Director by `rawDtSec` (clamped to MAX_FRAME_DT_SEC = 0.05s).
 * Returns next immutable state; when `paused` or `reducedMotion` is true, keeps phase stable.
 */
export function advanceLivingWorldState(
  state: LivingWorldDirectorState,
  rawDtSec: number,
  options?: { paused?: boolean; reducedMotion?: boolean }
): LivingWorldDirectorState {
  if (options?.paused) return state;
  const clampedDt =
    Number.isFinite(rawDtSec) && rawDtSec > 0 ? Math.min(rawDtSec, MAX_FRAME_DT_SEC) : 0;
  if (clampedDt === 0) return state;

  const motionScale = options?.reducedMotion ? 0.25 : 1.0;
  const dt = clampedDt * motionScale;
  const nextTotal = state.totalElapsedSec + dt;
  const nextBlend = Math.min(1, state.transitionBlend + clampedDt * 2.8);

  if (!state.autoCycle || options?.reducedMotion) {
    return {
      ...state,
      phaseElapsedSec: state.phaseElapsedSec + dt,
      totalElapsedSec: nextTotal,
      transitionBlend: nextBlend,
    };
  }

  const nextPhaseElapsed = state.phaseElapsedSec + dt;
  if (nextPhaseElapsed >= state.phaseDwellSec) {
    const nextPhase = getNextLivingWorldPhase(state.phase);
    const wrappedCycle = nextPhase === LIVING_WORLD_PHASE_ORDER[0] ? state.cycleCount + 1 : state.cycleCount;
    return {
      ...state,
      phase: nextPhase,
      phaseElapsedSec: nextPhaseElapsed - state.phaseDwellSec,
      totalElapsedSec: nextTotal,
      transitionBlend: 0,
      cycleCount: wrappedCycle,
    };
  }

  return {
    ...state,
    phaseElapsedSec: nextPhaseElapsed,
    totalElapsedSec: nextTotal,
    transitionBlend: nextBlend,
  };
}

/**
 * Unified rAF gate checking document visibility, IntersectionObserver, user pause,
 * host `tvt:pause-bg-webgl` event, and prefers-reduced-motion.
 */
export function shouldStepLivingWorld(params: {
  isDocumentHidden: boolean;
  isIntersecting: boolean;
  isUserPaused: boolean;
  isHostBgPaused: boolean;
  prefersReducedMotion: boolean;
}): boolean {
  return (
    !params.isDocumentHidden &&
    params.isIntersecting &&
    !params.isUserPaused &&
    !params.isHostBgPaused &&
    !params.prefersReducedMotion
  );
}

// ============================================================================
// HUMAN OPERATOR KINEMATICS (VP OF ENGINEERING + AI OPS CO-PILOT SPECIALIST)
// ============================================================================

export type OperatorExpression = 'confident' | 'focused' | 'alert' | 'celebrate';

export interface OperatorPose {
  breathOffsetY: number; // px (-1.5 .. 1.5)
  headTiltRad: number; // rad (-0.09 .. 0.09)
  blinkClosed: number; // 0 = open, 1 = closed
  gazeX: number; // -1..1
  gazeY: number; // -1..1
  leftHandBob: number; // typing / console tap
  rightHandBob: number; // typing or gesture wave
  gestureArmLift: number; // 0 = console rest, 1 = high holographic gesture
  gesturePointX: number; // -1..1 horizontal sweep
  expression: OperatorExpression;
  uplinkPulse: number; // 0..1 intensity of console hologram emission
}

export interface WarRoomOperatorsPose {
  director: OperatorPose; // Seated VP of Engineering (Maya)
  opsSpecialist: OperatorPose; // AI Ops Co-Pilot Specialist (Kai)
}

function computeNaturalBlink(tSec: number, periodSec: number, phaseOffset: number): number {
  const cycle = ((tSec + phaseOffset) % periodSec + periodSec) % periodSec;
  const blinkDur = 0.16;
  if (cycle > blinkDur) return 0;
  return Math.sin((cycle / blinkDur) * Math.PI);
}

export function computeOperatorsPose(
  elapsedSec: number,
  phase: LivingWorldPhaseId,
  circuitTripped: boolean
): WarRoomOperatorsPose {
  const effectiveAlert = circuitTripped || phase === 'incident_auto_heal';
  const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;

  // Seated VP of Engineering (Maya) — left console wing
  const dirTypingSpeed = phase === 'sprint_dispatch' ? 11.5 : effectiveAlert ? 13.5 : 6.2;
  const dirTypingAmp = phase === 'sprint_dispatch' ? 1.0 : effectiveAlert ? 0.92 : 0.45;
  const director: OperatorPose = {
    breathOffsetY: Math.sin(t * 1.85) * 1.25,
    headTiltRad:
      phase === 'sprint_dispatch'
        ? Math.sin(t * 1.4) * 0.045
        : effectiveAlert
          ? -0.04 + Math.sin(t * 2.6) * 0.025
          : phase === 'global_rollout'
            ? 0.03 + Math.sin(t * 1.2) * 0.03
            : Math.sin(t * 1.1) * 0.035,
    blinkClosed: computeNaturalBlink(t, 3.7, 0.8),
    gazeX:
      phase === 'sprint_dispatch'
        ? -0.25 + Math.sin(t * 1.1) * 0.35
        : effectiveAlert
          ? 0.65
          : phase === 'canary_probe'
            ? 0.45 + Math.sin(t * 1.5) * 0.25
            : 0.3,
    gazeY: phase === 'sprint_dispatch' ? 0.25 : effectiveAlert ? -0.35 : -0.15,
    leftHandBob: Math.sin(t * dirTypingSpeed) * dirTypingAmp,
    rightHandBob: Math.sin(t * dirTypingSpeed + 1.9) * dirTypingAmp,
    gestureArmLift: phase === 'global_rollout' ? 0.62 + Math.sin(t * 2.2) * 0.1 : effectiveAlert ? 0.3 : 0.08,
    gesturePointX: Math.sin(t * 1.6) * 0.35,
    expression: effectiveAlert
      ? 'alert'
      : phase === 'global_rollout'
        ? 'celebrate'
        : phase === 'canary_probe'
          ? 'focused'
          : 'confident',
    uplinkPulse:
      phase === 'sprint_dispatch'
        ? 0.72 + 0.28 * Math.sin(t * 4.4)
        : effectiveAlert
          ? 0.85 + 0.15 * Math.sin(t * 6.5)
          : 0.45 + 0.15 * Math.sin(t * 2.2),
  };

  // AI Ops Co-Pilot Specialist (Kai) — right console wing, gesturing toward velocity & recovery waves
  const opsGestureLift = effectiveAlert
    ? 0.92 + Math.sin(t * 3.8) * 0.08
    : phase === 'canary_probe'
      ? 0.72 + Math.sin(t * 2.2) * 0.12
      : phase === 'global_rollout'
        ? 0.82 + Math.sin(t * 2.0) * 0.1
        : 0.42 + Math.sin(t * 1.7) * 0.14;

  const opsSpecialist: OperatorPose = {
    breathOffsetY: Math.sin(t * 1.62 + 1.4) * 1.35,
    headTiltRad: effectiveAlert
      ? 0.055 + Math.sin(t * 2.9) * 0.03
      : -0.02 + Math.sin(t * 1.35 + 0.9) * 0.04,
    blinkClosed: computeNaturalBlink(t, 4.3, 2.3),
    gazeX: effectiveAlert ? -0.55 : phase === 'canary_probe' ? -0.35 + Math.sin(t * 1.8) * 0.4 : -0.45,
    gazeY: effectiveAlert ? -0.45 : phase === 'global_rollout' ? -0.3 : -0.1,
    leftHandBob: Math.sin(t * 5.2 + 0.6) * 0.55,
    rightHandBob: Math.sin(t * 2.8) * 0.85,
    gestureArmLift: opsGestureLift,
    gesturePointX: Math.sin(t * (effectiveAlert ? 3.1 : 1.7)) * 0.65,
    expression: effectiveAlert
      ? 'alert'
      : phase === 'global_rollout'
        ? 'celebrate'
        : 'focused',
    uplinkPulse: effectiveAlert
      ? 0.92 + 0.08 * Math.sin(t * 7.2)
      : phase === 'canary_probe'
        ? 0.78 + 0.22 * Math.sin(t * 4.0)
        : 0.55 + 0.2 * Math.sin(t * 2.6),
  };

  return { director, opsSpecialist };
}

// ============================================================================
// AUTONOMOUS WORKFLOW COURIER PODS & CI-CD DEPLOYMENT DRONES
// ============================================================================

export type DroneRole = 'courier_pod' | 'telemetry_probe' | 'heal_drone' | 'rollout_escort';
export type PipelineGateId = 'launch_pad' | 'build_gate' | 'canary_gate' | 'region_gate';

export interface DeploymentDroneSnapshot {
  id: string;
  code: string;
  role: DroneRole;
  lane: 'trunk' | 'canary' | 'stable' | 'hover_probe' | 'heal_intercept';
  progress: number; // 0..1 normalized along active trajectory
  bobOffsetPx: number;
  tiltRad: number;
  activeGate: PipelineGateId;
  scanConeActive: boolean;
  healBeamActive: boolean;
  accentHex: string;
}

export interface MultiRegionTelemetry {
  id: 'us-east' | 'eu-west' | 'ap-south';
  label: string;
  p99Ms: number;
  rolloutPct: number;
  status: 'nominal' | 'probing' | 'hotspot' | 'green_wave';
  waveHighlight: number; // 0..1
}

export function computeDeploymentDrones(
  elapsedSec: number,
  phase: LivingWorldPhaseId,
  circuitTripped: boolean
): DeploymentDroneSnapshot[] {
  const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  const isHealMode = phase === 'incident_auto_heal' || circuitTripped;

  const wrap01 = (v: number) => ((v % 1) + 1) % 1;
  const gateForProgress = (p: number): PipelineGateId => {
    if (p < 0.16) return 'launch_pad';
    if (p < 0.45) return 'build_gate';
    if (p < 0.76) return 'canary_gate';
    return 'region_gate';
  };

  const p1 = wrap01(t * (phase === 'sprint_dispatch' ? 0.24 : 0.17) + 0.12);
  const p2 = wrap01(t * (phase === 'sprint_dispatch' ? 0.22 : 0.16) + 0.62);
  const p3 = wrap01(t * (phase === 'canary_probe' ? 0.20 : 0.15) + 0.44);
  const p4 = wrap01(t * (phase === 'global_rollout' ? 0.25 : 0.18) + 0.84);

  const drones: DeploymentDroneSnapshot[] = [
    {
      id: 'pod-epic-01',
      code: phase === 'sprint_dispatch' ? 'EPIC-1' : phase === 'global_rollout' ? 'REL-US' : 'CI-01',
      role: phase === 'global_rollout' ? 'rollout_escort' : 'courier_pod',
      lane: isHealMode ? 'stable' : 'canary',
      progress: p1,
      bobOffsetPx: Math.sin(t * 4.2) * 3.2,
      tiltRad: Math.cos(t * 4.2) * 0.08,
      activeGate: gateForProgress(p1),
      scanConeActive: phase === 'canary_probe',
      healBeamActive: false,
      accentHex: phase === 'global_rollout' ? '#10B981' : '#6366F1',
    },
    {
      id: 'pod-epic-02',
      code: phase === 'sprint_dispatch' ? 'EPIC-2' : phase === 'global_rollout' ? 'REL-EU' : 'CI-02',
      role: phase === 'global_rollout' ? 'rollout_escort' : 'courier_pod',
      lane: 'stable',
      progress: p2,
      bobOffsetPx: Math.sin(t * 3.8 + 1.6) * 3.0,
      tiltRad: Math.cos(t * 3.8 + 1.6) * 0.07,
      activeGate: gateForProgress(p2),
      scanConeActive: false,
      healBeamActive: false,
      accentHex: '#10B981',
    },
    {
      id: 'drone-probe-03',
      code: phase === 'canary_probe' ? 'PROBE' : isHealMode ? 'SCAN' : 'SYNC',
      role: 'telemetry_probe',
      lane: phase === 'canary_probe' ? 'hover_probe' : 'canary',
      progress: p3,
      bobOffsetPx: Math.sin(t * 5.0 + 0.9) * 3.8,
      tiltRad: Math.sin(t * 2.4) * 0.11,
      activeGate: phase === 'canary_probe' ? 'canary_gate' : gateForProgress(p3),
      scanConeActive: phase === 'canary_probe' || phase === 'sprint_dispatch',
      healBeamActive: false,
      accentHex: '#8B5CF6',
    },
    {
      id: 'drone-heal-04',
      code: isHealMode ? 'HEAL-X' : phase === 'global_rollout' ? 'REL-AP' : 'GUARD',
      role: isHealMode ? 'heal_drone' : phase === 'global_rollout' ? 'rollout_escort' : 'courier_pod',
      lane: isHealMode ? 'heal_intercept' : phase === 'global_rollout' ? 'canary' : 'stable',
      progress: isHealMode ? 0.5 + Math.sin(t * 2.4) * 0.12 : p4,
      bobOffsetPx: Math.sin(t * 5.6 + 2.2) * 2.8,
      tiltRad: isHealMode ? -0.14 + Math.sin(t * 5.2) * 0.06 : Math.cos(t * 3.5) * 0.06,
      activeGate: isHealMode ? 'canary_gate' : gateForProgress(p4),
      scanConeActive: false,
      healBeamActive: isHealMode,
      accentHex: isHealMode ? '#F59E0B' : '#0EA5E9',
    },
  ];

  return drones;
}

export function computeMultiRegionTelemetry(
  elapsedSec: number,
  phase: LivingWorldPhaseId,
  baseCanaryPct: number,
  circuitTripped: boolean
): MultiRegionTelemetry[] {
  const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
  const wavePos = ((t * 0.55) % 1.4) - 0.2;
  const regions: readonly { id: 'us-east' | 'eu-west' | 'ap-south'; label: string; slot: number; baseP99: number }[] = [
    { id: 'us-east', label: 'US-EAST', slot: 0.18, baseP99: 28 },
    { id: 'eu-west', label: 'EU-WEST', slot: 0.5, baseP99: 34 },
    { id: 'ap-south', label: 'AP-SOUTH', slot: 0.82, baseP99: 31 },
  ];

  return regions.map((r, idx) => {
    const dist = Math.abs(wavePos - r.slot);
    const waveHighlight = Math.max(0, 1 - dist * 3.2);
    const jitter = Math.round(Math.sin(t * 2.1 + idx * 1.7) * 2);

    if (circuitTripped || (phase === 'incident_auto_heal' && r.id === 'eu-west')) {
      return {
        id: r.id,
        label: r.label,
        p99Ms: r.id === 'eu-west' || circuitTripped ? 148 + jitter * 6 : r.baseP99 + 9 + jitter,
        rolloutPct: circuitTripped ? 0 : Math.max(10, Math.round(baseCanaryPct * 0.45)),
        status: r.id === 'eu-west' || circuitTripped ? 'hotspot' : 'nominal',
        waveHighlight: r.id === 'eu-west' ? 0.65 + 0.35 * Math.sin(t * 7.5) : 0.25,
      };
    }

    if (phase === 'global_rollout') {
      const greenPct = Math.min(100, Math.round(82 + waveHighlight * 18));
      return {
        id: r.id,
        label: r.label,
        p99Ms: Math.max(21, r.baseP99 - 4 + jitter),
        rolloutPct: greenPct,
        status: 'green_wave',
        waveHighlight: Math.max(0.55, waveHighlight),
      };
    }

    if (phase === 'canary_probe') {
      return {
        id: r.id,
        label: r.label,
        p99Ms: r.baseP99 + 3 + jitter,
        rolloutPct: Math.max(20, Math.min(85, Math.round(baseCanaryPct + idx * 8))),
        status: 'probing',
        waveHighlight,
      };
    }

    return {
      id: r.id,
      label: r.label,
      p99Ms: r.baseP99 + jitter,
      rolloutPct: Math.max(15, baseCanaryPct),
      status: 'nominal',
      waveHighlight: waveHighlight * 0.5,
    };
  });
}
