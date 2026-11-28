/**
 * OrbitalFlow v5.0 — Live Multiplayer Engineering War-Room Engine
 *
 * Pure deterministic simulation & scheduling engine powering:
 * 1. Canary Rollout Traffic Pipe & Auto-Rollback Circuit Breaker State Machine
 *    with strict RBAC authorization (Admin / Owner / Engineer allowed; Viewer -> 403 FORBIDDEN).
 * 2. Direct-Manipulation Interactive Gantt Critical-Path Graph (dragTaskShift,
 *    resizeTaskDuration, toggleDependency with DAG cycle detection, live downstream
 *    cascade, ES/EF/LS/LF, slackDays, and 500-run Mulberry32 Monte Carlo P50/P85/P95 impact).
 * 3. Live Multiplayer Teammate Presence Cursor Choreography (Sarah · Staff FE,
 *    Minh · SRE Lead + BroadcastChannel real tab peers).
 */

import {
  DEFAULT_FORECAST_BASELINES_BY_ORG,
  FALLBACK_HISTORICAL_THROUGHPUTS,
  type MonteCarloForecastResult,
  computeRemainingBacklogPoints,
  createMulberry32,
  runMonteCarloSprintForecast,
} from './monteCarloSprintEngine';
import {
  type PolicyEvaluation,
  type RbacRole,
  evaluatePolicy,
  formatHttp403GuardMessage,
  getRoleDisplayLabel,
} from './rbacEngine';
import {
  type CpmNode,
  type CpmScheduleResult,
  type GanttDependencyEdge,
  type SprintTask,
  computeCpmSchedule,
  computeGanttDependencyEdges,
  wouldCreateCycle,
} from './sprintGanttEngine';

// ============================================================================
// 1. CANARY ROLLOUT TRAFFIC PIPE & AUTO-ROLLBACK CIRCUIT BREAKER
// ============================================================================

export type CanaryCircuitState =
  | 'CLOSED_HEALTHY'
  | 'DEGRADED_WARN'
  | 'OPEN_AUTO_ROLLED_BACK';

export type TrafficCluster = 'stable' | 'canary';
export type PacketOutcome = 'ok' | 'error_500';

export interface CanaryPipeState {
  orgId: string;
  serviceName: string;
  stableVersion: string;
  canaryVersion: string;
  rolloutPct: number;
  preRollbackPct: number;
  rps: number;
  stableRps: number;
  canaryRps: number;
  stableErrorPct: number;
  canaryErrorPct: number;
  stableP99Ms: number;
  canaryP99Ms: number;
  warnThresholdPct: number;
  autoRollbackThresholdPct: number;
  circuitState: CanaryCircuitState;
  spikeInjected: boolean;
  rollbackCount: number;
  lastEventMessage: string;
  lastTransitionAtIso: string;
}

export interface WarRoomMutationAuth {
  role: RbacRole;
  actorTenantId: string;
  resourceTenantId: string;
}

export interface CanaryMutationResult {
  ok: boolean;
  httpStatus: 200 | 403 | 409;
  reason?: 'OK' | 'RBAC_DENIED' | 'CIRCUIT_BREAKER_OPEN';
  state: CanaryPipeState;
  policy?: PolicyEvaluation;
  auditAction: string;
  auditDetail: string;
}

export interface RoutedTrafficPacket {
  cluster: TrafficCluster;
  outcome: PacketOutcome;
  latencyMs: number;
}

export interface CanaryBatchTelemetry {
  total: number;
  stableCount: number;
  canaryCount: number;
  stableErrors: number;
  canaryErrors: number;
  observedCanarySharePct: number;
  observedCanaryErrorPct: number;
}

export interface OrgCanaryProfile {
  serviceName: string;
  stableVersion: string;
  canaryVersion: string;
  rps: number;
  defaultRolloutPct: number;
}

export const DEFAULT_CANARY_PROFILES_BY_ORG: Record<string, OrgCanaryProfile> = {
  'org-acme': {
    serviceName: 'edge-checkout-router',
    stableVersion: 'v2.4.12',
    canaryVersion: 'v2.5.0-rc4',
    rps: 4200,
    defaultRolloutPct: 25,
  },
  'org-nordic': {
    serviceName: 'fhir-ingest-edge',
    stableVersion: 'v2.4.8',
    canaryVersion: 'v2.5.0-rc2',
    rps: 3850,
    defaultRolloutPct: 20,
  },
  'org-pacific': {
    serviceName: 'pos-voucher-edge',
    stableVersion: 'v2.4.15',
    canaryVersion: 'v2.5.0-rc5',
    rps: 5400,
    defaultRolloutPct: 30,
  },
};

const FALLBACK_CANARY_PROFILE: OrgCanaryProfile = {
  serviceName: 'edge-api-gateway',
  stableVersion: 'v2.4.12',
  canaryVersion: 'v2.5.0-rc4',
  rps: 4200,
  defaultRolloutPct: 25,
};

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function deriveSplitRps(rps: number, rolloutPct: number): { stableRps: number; canaryRps: number } {
  const safeRps = Math.max(100, Math.round(rps));
  const pct = clampPct(rolloutPct);
  const canaryRps = Math.round((safeRps * pct) / 100);
  return {
    stableRps: safeRps - canaryRps,
    canaryRps,
  };
}

/**
 * Evaluates War-Room mutation authorization via the multi-tenant RBAC policy engine.
 * Owner, Admin, and Engineer (Member) are authorized; Billing Viewer (Viewer) and
 * cross-tenant actors receive deterministic HTTP 403 Forbidden.
 */
export function authorizeWarRoomMutation(auth: WarRoomMutationAuth): PolicyEvaluation {
  return evaluatePolicy({
    role: auth.role,
    capability: 'issue:write',
    actorTenantId: auth.actorTenantId,
    resourceTenantId: auth.resourceTenantId,
  });
}

export function createInitialCanaryPipeState(
  orgId: string,
  overrides?: Partial<CanaryPipeState>
): CanaryPipeState {
  const profile = DEFAULT_CANARY_PROFILES_BY_ORG[orgId] ?? FALLBACK_CANARY_PROFILE;
  const rps = overrides?.rps ?? profile.rps;
  const rolloutPct = clampPct(overrides?.rolloutPct ?? profile.defaultRolloutPct);
  const { stableRps, canaryRps } = deriveSplitRps(rps, rolloutPct);

  return {
    orgId,
    serviceName: overrides?.serviceName ?? profile.serviceName,
    stableVersion: overrides?.stableVersion ?? profile.stableVersion,
    canaryVersion: overrides?.canaryVersion ?? profile.canaryVersion,
    rolloutPct,
    preRollbackPct: overrides?.preRollbackPct ?? rolloutPct,
    rps,
    stableRps,
    canaryRps,
    stableErrorPct: overrides?.stableErrorPct ?? 0.04,
    canaryErrorPct: overrides?.canaryErrorPct ?? 0.08,
    stableP99Ms: overrides?.stableP99Ms ?? 34,
    canaryP99Ms: overrides?.canaryP99Ms ?? 31,
    warnThresholdPct: overrides?.warnThresholdPct ?? 1.0,
    autoRollbackThresholdPct: overrides?.autoRollbackThresholdPct ?? 2.5,
    circuitState: overrides?.circuitState ?? 'CLOSED_HEALTHY',
    spikeInjected: overrides?.spikeInjected ?? false,
    rollbackCount: overrides?.rollbackCount ?? 0,
    lastEventMessage:
      overrides?.lastEventMessage ??
      `Edge router nominal: ${100 - rolloutPct}% ${profile.stableVersion} Stable / ${rolloutPct}% ${profile.canaryVersion} Canary.`,
    lastTransitionAtIso: overrides?.lastTransitionAtIso ?? '2026-11-28T07:00:00.000Z',
  };
}

/**
 * Pure circuit-breaker evaluator:
 * - canaryErrorPct >= autoRollbackThresholdPct -> OPEN_AUTO_ROLLED_BACK (slams valve shut to 0%)
 * - canaryErrorPct >= warnThresholdPct         -> DEGRADED_WARN
 * - otherwise                                  -> CLOSED_HEALTHY
 */
export function evaluateCanaryCircuitBreaker(
  state: CanaryPipeState,
  nowIso = new Date().toISOString()
): CanaryPipeState {
  if (state.canaryErrorPct >= state.autoRollbackThresholdPct) {
    const alreadyOpen = state.circuitState === 'OPEN_AUTO_ROLLED_BACK';
    const rememberedPct =
      state.rolloutPct > 0 ? state.rolloutPct : state.preRollbackPct > 0 ? state.preRollbackPct : 25;
    const { stableRps, canaryRps } = deriveSplitRps(state.rps, 0);
    return {
      ...state,
      rolloutPct: 0,
      preRollbackPct: rememberedPct,
      stableRps,
      canaryRps,
      circuitState: 'OPEN_AUTO_ROLLED_BACK',
      rollbackCount: alreadyOpen ? state.rollbackCount : state.rollbackCount + 1,
      lastEventMessage: `AUTO-ROLLBACK TRIGGERED: Canary 5xx (${state.canaryErrorPct.toFixed(2)}%) exceeded ${state.autoRollbackThresholdPct.toFixed(1)}% SLA threshold — valve slammed from ${rememberedPct}% -> 0%.`,
      lastTransitionAtIso: nowIso,
    };
  }

  if (state.canaryErrorPct >= state.warnThresholdPct) {
    return {
      ...state,
      circuitState: 'DEGRADED_WARN',
      lastEventMessage: `DEGRADED WARNING: Canary 5xx elevated at ${state.canaryErrorPct.toFixed(2)}% (auto-rollback arms at ${state.autoRollbackThresholdPct.toFixed(1)}%).`,
      lastTransitionAtIso: nowIso,
    };
  }

  return {
    ...state,
    circuitState: 'CLOSED_HEALTHY',
    lastTransitionAtIso: nowIso,
  };
}

/**
 * Adjusts canary rollout percentage (0..100%) with strict RBAC & Circuit Breaker lock guards.
 */
export function setCanaryRolloutPct(
  state: CanaryPipeState,
  nextPct: number,
  auth: WarRoomMutationAuth,
  nowIso = new Date().toISOString()
): CanaryMutationResult {
  const policy = authorizeWarRoomMutation(auth);
  if (!policy.allowed) {
    const target = `canary:${state.serviceName}:rollout`;
    return {
      ok: false,
      httpStatus: 403,
      reason: 'RBAC_DENIED',
      state,
      policy,
      auditAction: 'warroom.canary.rollout_denied',
      auditDetail: formatHttp403GuardMessage(policy, target),
    };
  }

  const clamped = clampPct(nextPct);

  if (state.circuitState === 'OPEN_AUTO_ROLLED_BACK' && clamped > 0) {
    return {
      ok: false,
      httpStatus: 409,
      reason: 'CIRCUIT_BREAKER_OPEN',
      state,
      auditAction: 'warroom.canary.valve_locked',
      auditDetail: `Valve locked at 0% by Auto-Rollback Circuit Breaker (${state.canaryErrorPct.toFixed(2)}% 5xx). Click Reset Healthy to re-arm canary traffic.`,
    };
  }

  const { stableRps, canaryRps } = deriveSplitRps(state.rps, clamped);
  const nextState: CanaryPipeState = {
    ...state,
    rolloutPct: clamped,
    preRollbackPct: clamped > 0 ? clamped : state.preRollbackPct,
    stableRps,
    canaryRps,
    lastEventMessage: `Traffic split updated to ${100 - clamped}% ${state.stableVersion} Stable (${stableRps.toLocaleString()} RPS) / ${clamped}% ${state.canaryVersion} Canary (${canaryRps.toLocaleString()} RPS).`,
    lastTransitionAtIso: nowIso,
  };

  return {
    ok: true,
    httpStatus: 200,
    reason: 'OK',
    state: nextState,
    policy,
    auditAction: 'warroom.canary.rollout_updated',
    auditDetail: `${getRoleDisplayLabel(auth.role)} adjusted ${state.serviceName} canary rollout ${state.rolloutPct}% -> ${clamped}% (${canaryRps.toLocaleString()} RPS).`,
  };
}

/**
 * Phase-1 Burst Starter for the live 60fps canvas animation:
 * Sends crimson 500 error packets surging through the Canary pipe (DEGRADED_WARN)
 * right before `evaluateCanaryCircuitBreaker` slams the valve physically shut to 0%.
 */
export function startCanary500SpikeBurst(
  state: CanaryPipeState,
  auth: WarRoomMutationAuth,
  peakErrorPct = 6.8,
  nowIso = new Date().toISOString()
): CanaryMutationResult {
  const policy = authorizeWarRoomMutation(auth);
  if (!policy.allowed) {
    const target = `canary:${state.serviceName}:inject_500_spike`;
    return {
      ok: false,
      httpStatus: 403,
      reason: 'RBAC_DENIED',
      state,
      policy,
      auditAction: 'warroom.canary.spike_denied',
      auditDetail: formatHttp403GuardMessage(policy, target),
    };
  }

  const activeRollout = state.rolloutPct > 0 ? state.rolloutPct : state.preRollbackPct > 0 ? state.preRollbackPct : 35;
  const clampedPeak = Number(Math.max(state.autoRollbackThresholdPct + 0.5, Math.min(25, peakErrorPct)).toFixed(2));
  const { stableRps, canaryRps } = deriveSplitRps(state.rps, activeRollout);

  const burstState: CanaryPipeState = {
    ...state,
    rolloutPct: activeRollout,
    preRollbackPct: activeRollout,
    stableRps,
    canaryRps,
    canaryErrorPct: clampedPeak,
    canaryP99Ms: 418,
    spikeInjected: true,
    circuitState: 'DEGRADED_WARN',
    lastEventMessage: `500 SPIKE DETECTED on ${state.canaryVersion}: Error rate surged to ${clampedPeak.toFixed(2)}% (SLA cap ${state.autoRollbackThresholdPct.toFixed(1)}%) — tripping circuit breaker...`,
    lastTransitionAtIso: nowIso,
  };

  return {
    ok: true,
    httpStatus: 200,
    reason: 'OK',
    state: burstState,
    policy,
    auditAction: 'warroom.canary.spike_injected',
    auditDetail: `${getRoleDisplayLabel(auth.role)} injected HTTP 500 chaos spike (${clampedPeak.toFixed(2)}% 5xx) on ${state.serviceName} ${state.canaryVersion} at ${activeRollout}% rollout.`,
  };
}

/**
 * Atomic 500 Error Spike Injection -> Immediately evaluates & trips Auto-Rollback Circuit Breaker
 * slamming the Canary traffic valve shut to 0% and rerouting 100% of ingress to Stable v2.4.
 */
export function injectCanary500Spike(
  state: CanaryPipeState,
  auth: WarRoomMutationAuth,
  peakErrorPct = 6.8,
  nowIso = new Date().toISOString()
): CanaryMutationResult {
  const burst = startCanary500SpikeBurst(state, auth, peakErrorPct, nowIso);
  if (!burst.ok) return burst;

  const tripped = evaluateCanaryCircuitBreaker(burst.state, nowIso);
  return {
    ok: true,
    httpStatus: 200,
    reason: 'OK',
    state: tripped,
    policy: burst.policy,
    auditAction: 'warroom.canary.auto_rollback_triggered',
    auditDetail: `HTTP 500 spike (${tripped.canaryErrorPct.toFixed(2)}% > ${tripped.autoRollbackThresholdPct.toFixed(1)}% threshold) tripped Auto-Rollback Circuit Breaker on ${state.serviceName}: valve slammed ${tripped.preRollbackPct}% -> 0%, 100% traffic rerouted to ${state.stableVersion} Stable.`,
  };
}

/**
 * Re-arms the Circuit Breaker back to CLOSED_HEALTHY after a rollback or incident drill.
 */
export function resetCanaryCircuitHealthy(
  state: CanaryPipeState,
  auth: WarRoomMutationAuth,
  restoreRolloutPct?: number,
  nowIso = new Date().toISOString()
): CanaryMutationResult {
  const policy = authorizeWarRoomMutation(auth);
  if (!policy.allowed) {
    const target = `canary:${state.serviceName}:reset_healthy`;
    return {
      ok: false,
      httpStatus: 403,
      reason: 'RBAC_DENIED',
      state,
      policy,
      auditAction: 'warroom.canary.reset_denied',
      auditDetail: formatHttp403GuardMessage(policy, target),
    };
  }

  const nextPct = clampPct(
    restoreRolloutPct !== undefined
      ? restoreRolloutPct
      : state.preRollbackPct > 0
        ? state.preRollbackPct
        : 25
  );
  const { stableRps, canaryRps } = deriveSplitRps(state.rps, nextPct);

  const healthyState: CanaryPipeState = {
    ...state,
    rolloutPct: nextPct,
    preRollbackPct: nextPct,
    stableRps,
    canaryRps,
    canaryErrorPct: 0.08,
    canaryP99Ms: 31,
    circuitState: 'CLOSED_HEALTHY',
    spikeInjected: false,
    lastEventMessage: `Circuit breaker re-armed CLOSED_HEALTHY: ${state.canaryVersion} restored to ${nextPct}% (${canaryRps.toLocaleString()} RPS, 0.08% 5xx).`,
    lastTransitionAtIso: nowIso,
  };

  return {
    ok: true,
    httpStatus: 200,
    reason: 'OK',
    state: healthyState,
    policy,
    auditAction: 'warroom.canary.circuit_reset_healthy',
    auditDetail: `${getRoleDisplayLabel(auth.role)} reset ${state.serviceName} circuit breaker to CLOSED_HEALTHY (${nextPct}% canary rollout, 0.08% 5xx).`,
  };
}

/**
 * Deterministic single-packet edge traffic router.
 * Given two uniform random samples in [0, 1), routes to Stable or Canary cluster
 * and assigns OK vs HTTP 500 error outcome matching live telemetry percentages.
 */
export function routeCanaryPacket(
  state: CanaryPipeState,
  clusterSample: number,
  errorSample: number
): RoutedTrafficPacket {
  const uCluster = Math.max(0, Math.min(0.999999, clusterSample));
  const uError = Math.max(0, Math.min(0.999999, errorSample));
  const effectiveRollout =
    state.circuitState === 'OPEN_AUTO_ROLLED_BACK' ? 0 : clampPct(state.rolloutPct);

  const isCanary = uCluster * 100 < effectiveRollout;
  if (isCanary) {
    const isErr = uError * 100 < state.canaryErrorPct;
    return {
      cluster: 'canary',
      outcome: isErr ? 'error_500' : 'ok',
      latencyMs: isErr ? Math.round(state.canaryP99Ms * 1.15) : state.canaryP99Ms,
    };
  }

  const isErr = uError * 100 < state.stableErrorPct;
  return {
    cluster: 'stable',
    outcome: isErr ? 'error_500' : 'ok',
    latencyMs: isErr ? Math.round(state.stableP99Ms * 2.2) : state.stableP99Ms,
  };
}

/**
 * Simulates a deterministic batch of N routed edge packets using Mulberry32 PRNG.
 */
export function simulateCanaryTrafficBatch(
  state: CanaryPipeState,
  count: number,
  seed = 20261128
): CanaryBatchTelemetry {
  const n = Math.max(1, Math.round(count));
  const rng = createMulberry32(seed);
  let stableCount = 0;
  let canaryCount = 0;
  let stableErrors = 0;
  let canaryErrors = 0;

  for (let i = 0; i < n; i++) {
    const packet = routeCanaryPacket(state, rng(), rng());
    if (packet.cluster === 'canary') {
      canaryCount++;
      if (packet.outcome === 'error_500') canaryErrors++;
    } else {
      stableCount++;
      if (packet.outcome === 'error_500') stableErrors++;
    }
  }

  return {
    total: n,
    stableCount,
    canaryCount,
    stableErrors,
    canaryErrors,
    observedCanarySharePct: Number(((canaryCount / n) * 100).toFixed(2)),
    observedCanaryErrorPct:
      canaryCount > 0 ? Number(((canaryErrors / canaryCount) * 100).toFixed(2)) : 0,
  };
}

/**
 * Generates a crisp deterministic 32-point error rate sparkline for the Canvas HUD.
 */
export function buildCanaryErrorSparkline(state: CanaryPipeState, points = 32): number[] {
  const n = Math.max(8, points);
  const series: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const wave = Math.sin(i * 1.15) * 0.03;
    if (state.circuitState === 'OPEN_AUTO_ROLLED_BACK') {
      if (t < 0.48) {
        series.push(Number(Math.max(0.03, 0.08 + wave).toFixed(2)));
      } else if (t < 0.78) {
        const ramp = (t - 0.48) / 0.30;
        const val = 0.08 + ramp * (state.canaryErrorPct - 0.08) + Math.sin(i * 2.1) * 0.18;
        series.push(Number(Math.max(0.08, Math.min(state.canaryErrorPct + 0.4, val)).toFixed(2)));
      } else {
        // Slammed shut to 0% canary — residual error collapses immediately back to 0.04% stable baseline
        const decay = Math.max(0, 1 - (t - 0.78) / 0.16);
        series.push(Number(Math.max(0.04, 0.04 + decay * state.canaryErrorPct * 0.55).toFixed(2)));
      }
    } else if (state.circuitState === 'DEGRADED_WARN') {
      if (t < 0.6) {
        series.push(Number(Math.max(0.03, 0.09 + wave).toFixed(2)));
      } else {
        const ramp = (t - 0.6) / 0.4;
        series.push(Number((0.1 + ramp * (state.canaryErrorPct - 0.1)).toFixed(2)));
      }
    } else {
      series.push(Number(Math.max(0.03, state.canaryErrorPct + wave).toFixed(2)));
    }
  }
  return series;
}

// ============================================================================
// 2. INTERACTIVE DRAG-AND-WIRE GANTT CPM & MONTE CARLO DELIVERY COUPLING
// ============================================================================

export interface InteractiveCpmNode extends CpmNode {
  slackDays: number;
  startOffsetDays: number;
  assignee: string;
  storyPoints: number;
  priority: SprintTask['priority'];
}

export interface InteractiveCpmResult {
  hasCycle: boolean;
  cycleTaskIds: string[];
  projectDurationDays: number;
  nodes: InteractiveCpmNode[];
  nodeMap: Record<string, InteractiveCpmNode>;
  criticalPathIds: string[];
  criticalTaskCount: number;
  averageSlackDays: number;
  edges: GanttDependencyEdge[];
}

export interface TaskDragShiftResult {
  ok: boolean;
  httpStatus: 200 | 403 | 404;
  changed: boolean;
  tasks: SprintTask[];
  schedule: InteractiveCpmResult;
  shiftedTaskId: string;
  shiftedTaskKey: string;
  previousStart: number;
  newStart: number;
  cascadedTaskIds: string[];
  deltaProjectDays: number;
  policy?: PolicyEvaluation;
  message: string;
}

export interface ToggleDependencyResult {
  ok: boolean;
  httpStatus: 200 | 403 | 404 | 409;
  action: 'added' | 'removed' | 'cycle_blocked' | 'rbac_denied' | 'not_found';
  tasks: SprintTask[];
  schedule: InteractiveCpmResult;
  cycleTaskIds: string[];
  criticalPathChanged: boolean;
  policy?: PolicyEvaluation;
  message: string;
}

export interface WarRoomDeliveryImpact {
  baselineFinishDay: number;
  liveFinishDay: number;
  cpmSlipDays: number;
  slaTargetDay: number;
  forecast: MonteCarloForecastResult;
  baselineP85Days: number;
  p85DeltaDays: number;
  onTimeProbabilityPct: number;
  baselineOnTimeProbabilityPct: number;
  riskLevel: 'nominal' | 'elevated' | 'critical';
}

/**
 * Computes full Interactive CPM Schedule (ES/EF/LS/LF, slackDays, isCritical, edges)
 * honoring each task's horizontal drag constraint (`startOffsetDays`).
 */
export function computeInteractiveCpmSchedule(tasks: readonly SprintTask[]): InteractiveCpmResult {
  const base: CpmScheduleResult = computeCpmSchedule(tasks);
  if (base.hasCycle || base.nodes.length === 0) {
    return {
      hasCycle: base.hasCycle,
      cycleTaskIds: base.cycleTaskIds,
      projectDurationDays: base.projectDurationDays,
      nodes: [],
      nodeMap: {},
      criticalPathIds: [],
      criticalTaskCount: 0,
      averageSlackDays: 0,
      edges: [],
    };
  }

  const taskById = new Map<string, SprintTask>();
  for (const t of tasks) taskById.set(t.id, t);

  // Preserve original task list ordering for stable Gantt rows while keeping exact CPM timings
  const orderedNodes: InteractiveCpmNode[] = [];
  const nodeMap: Record<string, InteractiveCpmNode> = {};

  for (const t of tasks) {
    const cpmNode = base.nodeMap[t.id];
    if (!cpmNode) continue;
    const enriched: InteractiveCpmNode = {
      ...cpmNode,
      slackDays: cpmNode.totalFloat,
      startOffsetDays: Math.max(0, Math.round(t.startOffsetDays ?? 0)),
      assignee: t.assignee,
      storyPoints: t.storyPoints,
      priority: t.priority,
    };
    orderedNodes.push(enriched);
    nodeMap[t.id] = enriched;
  }

  // Recompute row-indexed edges matching orderedNodes row indices
  const orderedScheduleForEdges: CpmScheduleResult = {
    ...base,
    nodes: orderedNodes,
  };
  const edges = computeGanttDependencyEdges(orderedScheduleForEdges);

  return {
    hasCycle: false,
    cycleTaskIds: [],
    projectDurationDays: base.projectDurationDays,
    nodes: orderedNodes,
    nodeMap,
    criticalPathIds: base.criticalPathIds,
    criticalTaskCount: base.criticalTaskCount,
    averageSlackDays: base.averageSlackDays,
    edges,
  };
}

/**
 * Physically drags a task bar horizontally along the sprint timeline by `deltaDays`,
 * clamping safely against upstream dependency Early Finish (`depMaxEf`), cascading
 * all downstream dependent tasks automatically, and recomputing exact CPM Critical Path.
 */
export function dragTaskShift(
  tasks: readonly SprintTask[],
  taskId: string,
  deltaDays: number,
  auth?: WarRoomMutationAuth
): TaskDragShiftResult {
  const beforeSchedule = computeInteractiveCpmSchedule(tasks);
  const targetTask = tasks.find((t) => t.id === taskId);

  if (auth) {
    const policy = authorizeWarRoomMutation(auth);
    if (!policy.allowed) {
      const key = targetTask?.key ?? taskId;
      return {
        ok: false,
        httpStatus: 403,
        changed: false,
        tasks: [...tasks],
        schedule: beforeSchedule,
        shiftedTaskId: taskId,
        shiftedTaskKey: key,
        previousStart: beforeSchedule.nodeMap[taskId]?.earlyStart ?? 0,
        newStart: beforeSchedule.nodeMap[taskId]?.earlyStart ?? 0,
        cascadedTaskIds: [],
        deltaProjectDays: 0,
        policy,
        message: formatHttp403GuardMessage(policy, `gantt:${key}:shift`),
      };
    }
  }

  if (!targetTask) {
    return {
      ok: false,
      httpStatus: 404,
      changed: false,
      tasks: [...tasks],
      schedule: beforeSchedule,
      shiftedTaskId: taskId,
      shiftedTaskKey: taskId,
      previousStart: 0,
      newStart: 0,
      cascadedTaskIds: [],
      deltaProjectDays: 0,
      message: `Task "${taskId}" not found.`,
    };
  }

  const currentNode = beforeSchedule.nodeMap[taskId];
  const previousStart = currentNode?.earlyStart ?? 0;

  let depMaxEf = 0;
  for (const depId of targetTask.dependencies) {
    const depNode = beforeSchedule.nodeMap[depId];
    if (depNode && depNode.earlyFinish > depMaxEf) {
      depMaxEf = depNode.earlyFinish;
    }
  }

  const roundedDelta = Math.round(deltaDays);
  const desiredStart = Math.max(depMaxEf, Math.min(28, previousStart + roundedDelta));
  const nextOffset = desiredStart > depMaxEf ? desiredStart : 0;

  const nextTasks = tasks.map((item) =>
    item.id === taskId ? { ...item, startOffsetDays: nextOffset } : item
  );

  const afterSchedule = computeInteractiveCpmSchedule(nextTasks);
  const newStart = afterSchedule.nodeMap[taskId]?.earlyStart ?? previousStart;
  const changed = newStart !== previousStart || (targetTask.startOffsetDays ?? 0) !== nextOffset;

  const cascadedTaskIds: string[] = [];
  for (const node of afterSchedule.nodes) {
    if (node.taskId === taskId) continue;
    const prevNode = beforeSchedule.nodeMap[node.taskId];
    if (prevNode && prevNode.earlyStart !== node.earlyStart) {
      cascadedTaskIds.push(node.taskId);
    }
  }

  const deltaProjectDays = afterSchedule.projectDurationDays - beforeSchedule.projectDurationDays;
  const dir = newStart >= previousStart ? '+' : '';
  const deltaLabel = `${dir}${newStart - previousStart}d`;

  return {
    ok: true,
    httpStatus: 200,
    changed,
    tasks: nextTasks,
    schedule: afterSchedule,
    shiftedTaskId: taskId,
    shiftedTaskKey: targetTask.key,
    previousStart,
    newStart,
    cascadedTaskIds,
    deltaProjectDays,
    message: changed
      ? `Shifted ${targetTask.key} (${deltaLabel}: D${previousStart} -> D${newStart}); ${cascadedTaskIds.length} downstream task(s) cascaded; CPM sprint end D${afterSchedule.projectDurationDays}.`
      : `${targetTask.key} pinned at D${previousStart} (clamped by upstream dependencies).`,
  };
}

/**
 * Resizes a task bar's duration directly on the War-Room Gantt timeline.
 */
export function resizeTaskDuration(
  tasks: readonly SprintTask[],
  taskId: string,
  deltaDays: number,
  auth?: WarRoomMutationAuth
): TaskDragShiftResult {
  const beforeSchedule = computeInteractiveCpmSchedule(tasks);
  const targetTask = tasks.find((t) => t.id === taskId);

  if (auth) {
    const policy = authorizeWarRoomMutation(auth);
    if (!policy.allowed) {
      const key = targetTask?.key ?? taskId;
      return {
        ok: false,
        httpStatus: 403,
        changed: false,
        tasks: [...tasks],
        schedule: beforeSchedule,
        shiftedTaskId: taskId,
        shiftedTaskKey: key,
        previousStart: beforeSchedule.nodeMap[taskId]?.earlyStart ?? 0,
        newStart: beforeSchedule.nodeMap[taskId]?.earlyStart ?? 0,
        cascadedTaskIds: [],
        deltaProjectDays: 0,
        policy,
        message: formatHttp403GuardMessage(policy, `gantt:${key}:resize`),
      };
    }
  }

  if (!targetTask) {
    return {
      ok: false,
      httpStatus: 404,
      changed: false,
      tasks: [...tasks],
      schedule: beforeSchedule,
      shiftedTaskId: taskId,
      shiftedTaskKey: taskId,
      previousStart: 0,
      newStart: 0,
      cascadedTaskIds: [],
      deltaProjectDays: 0,
      message: `Task "${taskId}" not found.`,
    };
  }

  const nextDuration = Math.max(1, Math.min(20, Math.round(targetTask.durationDays + deltaDays)));
  const changed = nextDuration !== targetTask.durationDays;
  const nextTasks = tasks.map((item) =>
    item.id === taskId ? { ...item, durationDays: nextDuration } : item
  );
  const afterSchedule = computeInteractiveCpmSchedule(nextTasks);

  const cascadedTaskIds: string[] = [];
  for (const node of afterSchedule.nodes) {
    if (node.taskId === taskId) continue;
    const prevNode = beforeSchedule.nodeMap[node.taskId];
    if (prevNode && prevNode.earlyStart !== node.earlyStart) {
      cascadedTaskIds.push(node.taskId);
    }
  }

  return {
    ok: true,
    httpStatus: 200,
    changed,
    tasks: nextTasks,
    schedule: afterSchedule,
    shiftedTaskId: taskId,
    shiftedTaskKey: targetTask.key,
    previousStart: beforeSchedule.nodeMap[taskId]?.earlyStart ?? 0,
    newStart: afterSchedule.nodeMap[taskId]?.earlyStart ?? 0,
    cascadedTaskIds,
    deltaProjectDays: afterSchedule.projectDurationDays - beforeSchedule.projectDurationDays,
    message: changed
      ? `Resized ${targetTask.key} duration ${targetTask.durationDays}d -> ${nextDuration}d; CPM finish now D${afterSchedule.projectDurationDays}.`
      : `${targetTask.key} duration unchanged (${targetTask.durationDays}d).`,
  };
}

/**
 * Click-to-wire or unwire a directed dependency `fromId -> toId` (`toId` depends on `fromId`),
 * enforcing DAG acyclicity via Kahn's topological cycle detection and optional RBAC checks.
 */
export function toggleDependency(
  tasks: readonly SprintTask[],
  fromId: string,
  toId: string,
  auth?: WarRoomMutationAuth
): ToggleDependencyResult {
  const beforeSchedule = computeInteractiveCpmSchedule(tasks);

  if (auth) {
    const policy = authorizeWarRoomMutation(auth);
    if (!policy.allowed) {
      return {
        ok: false,
        httpStatus: 403,
        action: 'rbac_denied',
        tasks: [...tasks],
        schedule: beforeSchedule,
        cycleTaskIds: [],
        criticalPathChanged: false,
        policy,
        message: formatHttp403GuardMessage(policy, `gantt:dep:${fromId}->${toId}`),
      };
    }
  }

  const fromTask = tasks.find((t) => t.id === fromId);
  const toTask = tasks.find((t) => t.id === toId);

  if (!fromTask || !toTask) {
    return {
      ok: false,
      httpStatus: 404,
      action: 'not_found',
      tasks: [...tasks],
      schedule: beforeSchedule,
      cycleTaskIds: [],
      criticalPathChanged: false,
      message: 'Source or target task not found.',
    };
  }

  if (fromId === toId) {
    return {
      ok: false,
      httpStatus: 409,
      action: 'cycle_blocked',
      tasks: [...tasks],
      schedule: beforeSchedule,
      cycleTaskIds: [fromId],
      criticalPathChanged: false,
      message: `Cycle Blocked: ${fromTask.key} cannot depend on itself.`,
    };
  }

  const exists = toTask.dependencies.includes(fromId);
  if (exists) {
    const nextTasks = tasks.map((item) =>
      item.id === toId
        ? { ...item, dependencies: item.dependencies.filter((d) => d !== fromId) }
        : item
    );
    const afterSchedule = computeInteractiveCpmSchedule(nextTasks);
    const criticalPathChanged =
      beforeSchedule.criticalPathIds.join('>') !== afterSchedule.criticalPathIds.join('>');
    return {
      ok: true,
      httpStatus: 200,
      action: 'removed',
      tasks: nextTasks,
      schedule: afterSchedule,
      cycleTaskIds: [],
      criticalPathChanged,
      message: `Unwired dependency ${fromTask.key} -> ${toTask.key}; CPM finish D${afterSchedule.projectDurationDays}.`,
    };
  }

  // Test acyclicity before adding `fromId` as a dependency of `toId`
  if (wouldCreateCycle(tasks, toId, fromId)) {
    const simulated = tasks.map((item) =>
      item.id === toId ? { ...item, dependencies: [...item.dependencies, fromId] } : item
    );
    const cycleCheck = computeCpmSchedule(simulated);
    return {
      ok: false,
      httpStatus: 409,
      action: 'cycle_blocked',
      tasks: [...tasks],
      schedule: beforeSchedule,
      cycleTaskIds: cycleCheck.cycleTaskIds,
      criticalPathChanged: false,
      message: `Cycle Blocked: wiring ${fromTask.key} -> ${toTask.key} would form a circular DAG dependency.`,
    };
  }

  const nextTasks = tasks.map((item) =>
    item.id === toId
      ? { ...item, dependencies: [...new Set([...item.dependencies, fromId])] }
      : item
  );
  const afterSchedule = computeInteractiveCpmSchedule(nextTasks);
  const criticalPathChanged =
    beforeSchedule.criticalPathIds.join('>') !== afterSchedule.criticalPathIds.join('>');

  return {
    ok: true,
    httpStatus: 200,
    action: 'added',
    tasks: nextTasks,
    schedule: afterSchedule,
    cycleTaskIds: [],
    criticalPathChanged,
    message: `Wired dependency ${fromTask.key} -> ${toTask.key}; CPM sprint finish D${afterSchedule.projectDurationDays}.`,
  };
}

/**
 * Couples the live Interactive Gantt CPM schedule directly to the deterministic
 * 500-run Mulberry32 Monte Carlo Sprint Forecast engine (<2ms).
 * Any critical-path slip or dependency shock immediately updates P50/P85/P95 and
 * On-Time SLA confidence probability.
 */
export function computeWarRoomDeliveryImpact(
  orgId: string,
  tasks: readonly SprintTask[],
  baselineTasks: readonly SprintTask[]
): WarRoomDeliveryImpact {
  const baselineCpm = computeInteractiveCpmSchedule(baselineTasks);
  const liveCpm = computeInteractiveCpmSchedule(tasks);

  const baselineFinishDay = Math.max(1, baselineCpm.projectDurationDays);
  const liveFinishDay = Math.max(1, liveCpm.projectDurationDays);
  const cpmSlipDays = liveFinishDay - baselineFinishDay;
  const slaTargetDay = baselineFinishDay;

  const orgBaseline = DEFAULT_FORECAST_BASELINES_BY_ORG[orgId] ?? {
    historicalThroughputs: FALLBACK_HISTORICAL_THROUGHPUTS,
    queuedRoadmapPoints: 100,
    startDateIso: '2026-11-30',
    defaultSeed: 20261128,
  };

  const baseBacklog = computeRemainingBacklogPoints(baselineTasks, orgBaseline.queuedRoadmapPoints);
  const liveBacklog = computeRemainingBacklogPoints(tasks, orgBaseline.queuedRoadmapPoints);

  const baselineForecast = runMonteCarloSprintForecast({
    remainingStoryPoints: baseBacklog.totalBacklogPoints,
    historicalThroughputs: orgBaseline.historicalThroughputs,
    scopeCreepPercent: 0,
    teamCapacityPercent: 0,
    iterations: 500,
    sprintLengthDays: 14,
    seed: orgBaseline.defaultSeed,
    startDateIso: orgBaseline.startDateIso,
  });

  // Translate live CPM critical-path slip into realistic schedule drag & effective capacity pressure
  const slipScopeDragPct = cpmSlipDays > 0 ? Math.min(45, Math.round(cpmSlipDays * 2.2)) : 0;
  const slipCapacityDeltaPct =
    cpmSlipDays > 0
      ? Math.max(-25, -Math.round(cpmSlipDays * 1.4))
      : cpmSlipDays < 0
        ? Math.min(20, Math.round(Math.abs(cpmSlipDays) * 2.5))
        : 0;

  const liveForecast = runMonteCarloSprintForecast({
    remainingStoryPoints: liveBacklog.totalBacklogPoints,
    historicalThroughputs: orgBaseline.historicalThroughputs,
    scopeCreepPercent: slipScopeDragPct,
    teamCapacityPercent: slipCapacityDeltaPct,
    iterations: 500,
    sprintLengthDays: 14,
    seed: orgBaseline.defaultSeed,
    startDateIso: orgBaseline.startDateIso,
  });

  // Compute percentage of 500 Monte Carlo runs finishing within the baseline P85 commitment budget
  const commitBudgetSprints = baselineForecast.p85.sprints;
  const countWithinBudget = (sorted: readonly number[]) => {
    if (sorted.length === 0) return 0;
    let hits = 0;
    for (const val of sorted) {
      if (val <= commitBudgetSprints) hits++;
    }
    return Number(((hits / sorted.length) * 100).toFixed(1));
  };

  const baselineOnTimeProbabilityPct = countWithinBudget(baselineForecast.sortedSprints);
  const onTimeProbabilityPct = countWithinBudget(liveForecast.sortedSprints);
  const p85DeltaDays = liveForecast.p85.days - baselineForecast.p85.days;

  let riskLevel: 'nominal' | 'elevated' | 'critical' = 'nominal';
  if (cpmSlipDays >= 3 || onTimeProbabilityPct < 60) {
    riskLevel = 'critical';
  } else if (cpmSlipDays >= 1 || onTimeProbabilityPct < 78) {
    riskLevel = 'elevated';
  }

  return {
    baselineFinishDay,
    liveFinishDay,
    cpmSlipDays,
    slaTargetDay,
    forecast: liveForecast,
    baselineP85Days: baselineForecast.p85.days,
    p85DeltaDays,
    onTimeProbabilityPct,
    baselineOnTimeProbabilityPct,
    riskLevel,
  };
}

// ============================================================================
// 3. MULTIPLAYER TEAMMATE PRESENCE CURSOR CHOREOGRAPHY
// ============================================================================

export interface MultiplayerCursor {
  id: string;
  name: string;
  roleBadge: string;
  actionBadge: string;
  color: string;
  xNorm: number;
  yNorm: number;
  source: 'ghost' | 'broadcast_peer';
}

export interface RemotePeerCursorInput {
  peerId: string;
  peerLabel: string;
  xNorm: number;
  yNorm: number;
  actionBadge: string;
}

export interface MultiplayerChoreographyContext {
  circuitState: CanaryCircuitState;
  rolloutPct: number;
  cpmSlipDays: number;
  criticalLeadKey: string;
}

function clampNorm(v: number, min = 0.06, max = 0.90): number {
  return Number(Math.max(min, Math.min(max, v)).toFixed(4));
}

/**
 * Deterministic smooth harmonic spline choreography for 2 live teammates
 * (`Sarah · Staff FE` & `Minh · SRE Lead`) plus real BroadcastChannel peer cursors.
 */
export function computeMultiplayerCursors(
  elapsedSec: number,
  ghostsEnabled: boolean,
  context: MultiplayerChoreographyContext,
  remotePeers: readonly RemotePeerCursorInput[] = []
): MultiplayerCursor[] {
  const cursors: MultiplayerCursor[] = [];

  if (ghostsEnabled) {
    const t = Math.max(0, elapsedSec);

    // Sarah · Staff FE — patrols Interactive Gantt Critical Path (lower half of War-Room stage)
    const sarahX = 0.50 + 0.24 * Math.sin(t * 0.42 + 0.4) + 0.07 * Math.cos(t * 0.95);
    const sarahY = 0.72 + 0.11 * Math.sin(t * 0.63 + 1.2) + 0.03 * Math.cos(t * 1.3);
    const sarahPhase = Math.floor((t / 4.2) % 3);
    const sarahAction =
      context.cpmSlipDays > 0
        ? `Auditing +${context.cpmSlipDays}d CPM Slip`
        : sarahPhase === 0
          ? `Reviewing ${context.criticalLeadKey} CPM`
          : sarahPhase === 1
            ? 'Checking P85 Monte Carlo'
            : 'Inspecting Dep Slack';

    cursors.push({
      id: 'ghost-sarah',
      name: 'Sarah',
      roleBadge: 'Staff FE',
      actionBadge: sarahAction,
      color: '#8B5CF6',
      xNorm: clampNorm(sarahX, 0.14, 0.82),
      yNorm: clampNorm(sarahY, 0.56, 0.88),
      source: 'ghost',
    });

    // Minh · SRE Lead — patrols Canary Traffic Pipe & Auto-Rollback Circuit Breaker (upper half)
    // Positioned cleanly away from the center Breaker Gate and top Auto-Rollback banner
    const isTripped = context.circuitState === 'OPEN_AUTO_ROLLED_BACK';
    const minhAnchorX = isTripped ? 0.27 : 0.36;
    const minhAnchorY = isTripped ? 0.27 : 0.25;
    const minhAmpX = isTripped ? 0.05 : 0.16;
    const minhAmpY = isTripped ? 0.03 : 0.06;

    const minhX = minhAnchorX + minhAmpX * Math.cos(t * 0.48 + 0.8) + 0.03 * Math.sin(t * 1.12);
    const minhY = minhAnchorY + minhAmpY * Math.sin(t * 0.74) + 0.02 * Math.cos(t * 1.45);
    const minhPhase = Math.floor((t / 3.8) % 3);
    const minhAction = isTripped
      ? 'Auto-Rollback Locked 0%'
      : context.circuitState === 'DEGRADED_WARN'
        ? 'Tripping 500 Breaker!'
        : minhPhase === 0
          ? 'Watching Canary p99'
          : minhPhase === 1
            ? `Routing ${context.rolloutPct}% Canary`
            : 'SLA Guard 2.5% Armed';

    cursors.push({
      id: 'ghost-minh',
      name: 'Minh',
      roleBadge: 'SRE Lead',
      actionBadge: minhAction,
      color: isTripped ? '#EF4444' : '#06B6D4',
      xNorm: clampNorm(minhX, 0.14, 0.82),
      yNorm: clampNorm(minhY, 0.14, 0.42),
      source: 'ghost',
    });
  }

  for (const peer of remotePeers) {
    cursors.push({
      id: `peer-${peer.peerId}`,
      name: peer.peerLabel,
      roleBadge: 'Live Tab',
      actionBadge: peer.actionBadge,
      color: '#10B981',
      xNorm: clampNorm(peer.xNorm, 0.05, 0.90),
      yNorm: clampNorm(peer.yNorm, 0.06, 0.92),
      source: 'broadcast_peer',
    });
  }

  return cursors;
}
