import { describe, expect, it } from 'vitest';
import { INITIAL_TASKS_BY_ORG } from '../../data/seedData';
import type { SprintTask } from '../sprintGanttEngine';
import {
  authorizeWarRoomMutation,
  buildCanaryErrorSparkline,
  computeInteractiveCpmSchedule,
  computeMultiplayerCursors,
  computeWarRoomDeliveryImpact,
  createInitialCanaryPipeState,
  dragTaskShift,
  evaluateCanaryCircuitBreaker,
  injectCanary500Spike,
  resetCanaryCircuitHealthy,
  resizeTaskDuration,
  routeCanaryPacket,
  setCanaryRolloutPct,
  simulateCanaryTrafficBatch,
  startCanary500SpikeBurst,
  toggleDependency,
} from '../warRoomLiveEngine';

const AUTH_OWNER = { role: 'Owner' as const, actorTenantId: 'org-acme', resourceTenantId: 'org-acme' };
const AUTH_ADMIN = { role: 'Admin' as const, actorTenantId: 'org-acme', resourceTenantId: 'org-acme' };
const AUTH_ENGINEER = { role: 'Member' as const, actorTenantId: 'org-acme', resourceTenantId: 'org-acme' };
const AUTH_VIEWER = { role: 'Viewer' as const, actorTenantId: 'org-acme', resourceTenantId: 'org-acme' };
const AUTH_CROSS_TENANT = { role: 'Owner' as const, actorTenantId: 'org-nordic', resourceTenantId: 'org-acme' };

const ACME_TASKS: SprintTask[] = INITIAL_TASKS_BY_ORG['org-acme'];

describe('warRoomLiveEngine — Canary Traffic Pipe & Auto-Rollback Circuit Breaker', () => {
  it('initializes tenant-calibrated canary pipe defaults with exact RPS conservation', () => {
    const acme = createInitialCanaryPipeState('org-acme');
    expect(acme.serviceName).toBe('edge-checkout-router');
    expect(acme.rps).toBe(4200);
    expect(acme.rolloutPct).toBe(25);
    expect(acme.stableRps + acme.canaryRps).toBe(acme.rps);
    expect(acme.canaryRps).toBe(1050);
    expect(acme.stableRps).toBe(3150);
    expect(acme.stableErrorPct).toBe(0.04);
    expect(acme.autoRollbackThresholdPct).toBe(2.5);
    expect(acme.circuitState).toBe('CLOSED_HEALTHY');

    const pacific = createInitialCanaryPipeState('org-pacific');
    expect(pacific.rps).toBe(5400);
    expect(pacific.stableRps + pacific.canaryRps).toBe(5400);
  });

  it('authorizes Owner, Admin, and Engineer (Member) while blocking Viewer and cross-tenant actors', () => {
    expect(authorizeWarRoomMutation(AUTH_OWNER).allowed).toBe(true);
    expect(authorizeWarRoomMutation(AUTH_ADMIN).allowed).toBe(true);
    expect(authorizeWarRoomMutation(AUTH_ENGINEER).allowed).toBe(true);

    const viewerRes = authorizeWarRoomMutation(AUTH_VIEWER);
    expect(viewerRes.allowed).toBe(false);
    expect(viewerRes.reasonCode).toBe('INSUFFICIENT_ROLE');

    const crossRes = authorizeWarRoomMutation(AUTH_CROSS_TENANT);
    expect(crossRes.allowed).toBe(false);
    expect(crossRes.reasonCode).toBe('TENANT_MISMATCH');
  });

  it('allows Admin & Engineer to scrub canary rollout 0% -> 100% with clamping', () => {
    const initial = createInitialCanaryPipeState('org-acme');
    const step1 = setCanaryRolloutPct(initial, 35, AUTH_ENGINEER);
    expect(step1.ok).toBe(true);
    expect(step1.httpStatus).toBe(200);
    expect(step1.state.rolloutPct).toBe(35);
    expect(step1.state.canaryRps).toBe(1470);
    expect(step1.state.stableRps).toBe(2730);

    const clampedHigh = setCanaryRolloutPct(step1.state, 145, AUTH_ADMIN);
    expect(clampedHigh.ok).toBe(true);
    expect(clampedHigh.state.rolloutPct).toBe(100);
    expect(clampedHigh.state.stableRps).toBe(0);
    expect(clampedHigh.state.canaryRps).toBe(4200);

    const clampedLow = setCanaryRolloutPct(clampedHigh.state, -12, AUTH_ADMIN);
    expect(clampedLow.state.rolloutPct).toBe(0);
    expect(clampedLow.state.canaryRps).toBe(0);
    expect(clampedLow.state.stableRps).toBe(4200);
  });

  it('strictly blocks Viewer from changing rollout with HTTP 403 and deterministic audit message', () => {
    const initial = createInitialCanaryPipeState('org-acme');
    const res = setCanaryRolloutPct(initial, 50, AUTH_VIEWER);

    expect(res.ok).toBe(false);
    expect(res.httpStatus).toBe(403);
    expect(res.reason).toBe('RBAC_DENIED');
    expect(res.state.rolloutPct).toBe(25); // unchanged!
    expect(res.auditAction).toBe('warroom.canary.rollout_denied');
    expect(res.auditDetail).toContain('HTTP 403 Forbidden');
    expect(res.auditDetail).toContain('Billing Viewer');
  });

  it('strictly blocks Viewer from injecting 500 error spike or resetting circuit breaker (403)', () => {
    const initial = createInitialCanaryPipeState('org-acme');
    const spikeDenied = injectCanary500Spike(initial, AUTH_VIEWER);
    expect(spikeDenied.ok).toBe(false);
    expect(spikeDenied.httpStatus).toBe(403);
    expect(spikeDenied.state.circuitState).toBe('CLOSED_HEALTHY');
    expect(spikeDenied.state.spikeInjected).toBe(false);

    const tripped = injectCanary500Spike(initial, AUTH_ADMIN).state;
    const resetDenied = resetCanaryCircuitHealthy(tripped, AUTH_VIEWER);
    expect(resetDenied.ok).toBe(false);
    expect(resetDenied.httpStatus).toBe(403);
    expect(resetDenied.state.circuitState).toBe('OPEN_AUTO_ROLLED_BACK');
  });

  it('injectCanary500Spike trips Auto-Rollback Circuit Breaker and physically slams valve to 0%', () => {
    const initial = setCanaryRolloutPct(createInitialCanaryPipeState('org-acme'), 35, AUTH_ADMIN).state;
    const res = injectCanary500Spike(initial, AUTH_ADMIN, 6.8);

    expect(res.ok).toBe(true);
    expect(res.httpStatus).toBe(200);
    expect(res.state.circuitState).toBe('OPEN_AUTO_ROLLED_BACK');
    expect(res.state.rolloutPct).toBe(0);
    expect(res.state.preRollbackPct).toBe(35);
    expect(res.state.canaryRps).toBe(0);
    expect(res.state.stableRps).toBe(4200);
    expect(res.state.canaryErrorPct).toBe(6.8);
    expect(res.state.canaryP99Ms).toBeGreaterThanOrEqual(400);
    expect(res.state.rollbackCount).toBe(1);
    expect(res.auditAction).toBe('warroom.canary.auto_rollback_triggered');
  });

  it('supports two-phase spike burst (DEGRADED_WARN -> evaluateCanaryCircuitBreaker -> OPEN_AUTO_ROLLED_BACK)', () => {
    const initial = setCanaryRolloutPct(createInitialCanaryPipeState('org-acme'), 35, AUTH_ENGINEER).state;
    const burst = startCanary500SpikeBurst(initial, AUTH_ENGINEER, 6.8);
    expect(burst.ok).toBe(true);
    expect(burst.state.circuitState).toBe('DEGRADED_WARN');
    expect(burst.state.rolloutPct).toBe(35);
    expect(burst.state.canaryErrorPct).toBe(6.8);

    const tripped = evaluateCanaryCircuitBreaker(burst.state);
    expect(tripped.circuitState).toBe('OPEN_AUTO_ROLLED_BACK');
    expect(tripped.rolloutPct).toBe(0);
    expect(tripped.preRollbackPct).toBe(35);
    expect(tripped.rollbackCount).toBe(1);

    // Re-evaluating an already open circuit does not double-increment rollbackCount
    const reEval = evaluateCanaryCircuitBreaker(tripped);
    expect(reEval.rollbackCount).toBe(1);
  });

  it('locks canary valve at 0% while circuit breaker is OPEN until resetCanaryCircuitHealthy is invoked', () => {
    const tripped = injectCanary500Spike(
      setCanaryRolloutPct(createInitialCanaryPipeState('org-acme'), 40, AUTH_ADMIN).state,
      AUTH_ADMIN
    ).state;

    const blockedScrub = setCanaryRolloutPct(tripped, 50, AUTH_ADMIN);
    expect(blockedScrub.ok).toBe(false);
    expect(blockedScrub.httpStatus).toBe(409);
    expect(blockedScrub.reason).toBe('CIRCUIT_BREAKER_OPEN');
    expect(blockedScrub.state.rolloutPct).toBe(0);

    const restored = resetCanaryCircuitHealthy(tripped, AUTH_ADMIN);
    expect(restored.ok).toBe(true);
    expect(restored.state.circuitState).toBe('CLOSED_HEALTHY');
    expect(restored.state.rolloutPct).toBe(40); // restored to preRollbackPct
    expect(restored.state.canaryErrorPct).toBe(0.08);
    expect(restored.state.spikeInjected).toBe(false);
  });

  it('routes traffic packets deterministically at 0%, 35%, 100%, and during OPEN rollback', () => {
    const zero = setCanaryRolloutPct(createInitialCanaryPipeState('org-acme'), 0, AUTH_ADMIN).state;
    const batchZero = simulateCanaryTrafficBatch(zero, 500, 101);
    expect(batchZero.canaryCount).toBe(0);
    expect(batchZero.stableCount).toBe(500);

    const full = setCanaryRolloutPct(createInitialCanaryPipeState('org-acme'), 100, AUTH_ADMIN).state;
    const batchFull = simulateCanaryTrafficBatch(full, 500, 102);
    expect(batchFull.canaryCount).toBe(500);
    expect(batchFull.stableCount).toBe(0);

    const split35 = setCanaryRolloutPct(createInitialCanaryPipeState('org-acme'), 35, AUTH_ADMIN).state;
    const batch35 = simulateCanaryTrafficBatch(split35, 2000, 103);
    expect(batch35.observedCanarySharePct).toBeGreaterThan(31);
    expect(batch35.observedCanarySharePct).toBeLessThan(39);

    // During burst (6.8% canary 5xx), canary emits real 500 errors
    const burst = startCanary500SpikeBurst(split35, AUTH_ADMIN, 6.8).state;
    const burstBatch = simulateCanaryTrafficBatch(burst, 2000, 104);
    expect(burstBatch.canaryErrors).toBeGreaterThan(20);

    // Once tripped OPEN, routeCanaryPacket forces 100% stable even if sample is 0.0
    const openState = evaluateCanaryCircuitBreaker(burst);
    const forcedStable = routeCanaryPacket(openState, 0.0, 0.5);
    expect(forcedStable.cluster).toBe('stable');
    expect(forcedStable.outcome).toBe('ok');
  });

  it('builds a clean 32-point error sparkline crossing the 2.5% SLA threshold on rollback', () => {
    const healthy = createInitialCanaryPipeState('org-acme');
    const healthyLine = buildCanaryErrorSparkline(healthy, 32);
    expect(healthyLine).toHaveLength(32);
    expect(Math.max(...healthyLine)).toBeLessThan(0.5);

    const tripped = injectCanary500Spike(healthy, AUTH_ADMIN, 6.8).state;
    const trippedLine = buildCanaryErrorSparkline(tripped, 32);
    expect(trippedLine).toHaveLength(32);
    expect(Math.max(...trippedLine)).toBeGreaterThan(5.0);
    // Tail collapses after valve slam
    expect(trippedLine[trippedLine.length - 1]).toBeLessThan(1.0);
  });

  it('evaluates intermediate DEGRADED_WARN state when error rate is between 1.0% and 2.5%', () => {
    const warnSeed = createInitialCanaryPipeState('org-acme', { canaryErrorPct: 1.6 });
    const evaluated = evaluateCanaryCircuitBreaker(warnSeed);
    expect(evaluated.circuitState).toBe('DEGRADED_WARN');
    expect(evaluated.rolloutPct).toBe(25);
  });

  it('uses fallback canary profile for unknown tenant IDs while conserving RPS', () => {
    const custom = createInitialCanaryPipeState('org-unknown-tenant');
    expect(custom.serviceName).toBe('edge-api-gateway');
    expect(custom.rps).toBe(4200);
    expect(custom.stableRps + custom.canaryRps).toBe(4200);
  });

  it('auto-probes canary traffic when injecting 500 spike from 0% rollout and restores custom pct on reset', () => {
    const zero = setCanaryRolloutPct(createInitialCanaryPipeState('org-acme'), 0, AUTH_ADMIN).state;
    const spiked = injectCanary500Spike(zero, AUTH_ADMIN, 7.2);
    expect(spiked.ok).toBe(true);
    expect(spiked.state.circuitState).toBe('OPEN_AUTO_ROLLED_BACK');
    expect(spiked.state.rolloutPct).toBe(0);
    expect(spiked.state.preRollbackPct).toBe(25);

    const customReset = resetCanaryCircuitHealthy(spiked.state, AUTH_OWNER, 15);
    expect(customReset.ok).toBe(true);
    expect(customReset.state.rolloutPct).toBe(15);
    expect(customReset.state.canaryRps).toBe(630);
    expect(customReset.state.stableRps).toBe(3570);
  });

  it('denies cross-tenant Owner mutations on canary rollout, spike injection, and Gantt shifts with 403', () => {
    const pipe = createInitialCanaryPipeState('org-acme');
    const r1 = setCanaryRolloutPct(pipe, 40, AUTH_CROSS_TENANT);
    expect(r1.ok).toBe(false);
    expect(r1.httpStatus).toBe(403);
    expect(r1.policy?.reasonCode).toBe('TENANT_MISMATCH');

    const r2 = injectCanary500Spike(pipe, AUTH_CROSS_TENANT);
    expect(r2.ok).toBe(false);
    expect(r2.httpStatus).toBe(403);

    const r3 = dragTaskShift(ACME_TASKS, 'acm-102', 2, AUTH_CROSS_TENANT);
    expect(r3.ok).toBe(false);
    expect(r3.httpStatus).toBe(403);
  });
});

describe('warRoomLiveEngine — Interactive Gantt CPM Drag-and-Wire & Monte Carlo Coupling', () => {
  it('computes exact baseline CPM ES/EF/LS/LF, slackDays, criticalPathIds, and edges for Acme', () => {
    const cpm = computeInteractiveCpmSchedule(ACME_TASKS);
    expect(cpm.hasCycle).toBe(false);
    expect(cpm.projectDurationDays).toBe(14);
    expect(cpm.criticalPathIds).toEqual(['acm-101', 'acm-102', 'acm-104', 'acm-106']);
    expect(cpm.nodeMap['acm-101'].earlyStart).toBe(0);
    expect(cpm.nodeMap['acm-101'].earlyFinish).toBe(3);
    expect(cpm.nodeMap['acm-102'].earlyStart).toBe(3);
    expect(cpm.nodeMap['acm-102'].earlyFinish).toBe(7);
    expect(cpm.nodeMap['acm-102'].slackDays).toBe(0);
    expect(cpm.nodeMap['acm-102'].isCritical).toBe(true);

    // Parallel non-critical path (acm-103 -> acm-105) has positive slack
    expect(cpm.nodeMap['acm-103'].slackDays).toBe(4);
    expect(cpm.nodeMap['acm-105'].slackDays).toBe(4);
    expect(cpm.nodeMap['acm-105'].isCritical).toBe(false);
    expect(cpm.edges.length).toBeGreaterThanOrEqual(5);
  });

  it('dragTaskShift cascades downstream dependent tasks and updates sprint finish when shifting a critical task +3d', () => {
    const result = dragTaskShift(ACME_TASKS, 'acm-102', 3, AUTH_ENGINEER);
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(true);
    expect(result.previousStart).toBe(3);
    expect(result.newStart).toBe(6);
    expect(result.deltaProjectDays).toBe(3);
    expect(result.schedule.projectDurationDays).toBe(17);

    // Downstream dependents acm-104 and acm-106 cascaded automatically!
    expect(result.cascadedTaskIds).toContain('acm-104');
    expect(result.cascadedTaskIds).toContain('acm-106');
    expect(result.schedule.nodeMap['acm-104'].earlyStart).toBe(10);
    expect(result.schedule.nodeMap['acm-106'].earlyStart).toBe(14);
    expect(result.schedule.nodeMap['acm-106'].earlyFinish).toBe(17);
    // Critical path starts cleanly at constrained SNET root acm-102 -> acm-104 -> acm-106
    expect(result.schedule.criticalPathIds).toEqual(['acm-102', 'acm-104', 'acm-106']);
  });

  it('clamps left drag against upstream dependency Early Finish without violating DAG precedence', () => {
    // acm-102 depends on acm-101 (EF=3), so dragging left by -5 cannot move before D3
    const clamped = dragTaskShift(ACME_TASKS, 'acm-102', -5, AUTH_ADMIN);
    expect(clamped.ok).toBe(true);
    expect(clamped.newStart).toBe(3);
    expect(clamped.schedule.nodeMap['acm-102'].earlyStart).toBe(3);
  });

  it('shifting a non-critical task past its float dynamically flips the CPM Critical Path', () => {
    // acm-105 initially starts at D5, finishes D7, slack=4d (parallel to acm-104 EF=11)
    // Shifting acm-105 by +6d puts it at D11 -> D13, making acm-105 critical & pushing acm-106 to D13..D16!
    const flipped = dragTaskShift(ACME_TASKS, 'acm-105', 6, AUTH_ADMIN);
    expect(flipped.ok).toBe(true);
    expect(flipped.schedule.projectDurationDays).toBe(16);
    expect(flipped.schedule.nodeMap['acm-105'].isCritical).toBe(true);
    expect(flipped.schedule.nodeMap['acm-105'].slackDays).toBe(0);
    expect(flipped.schedule.nodeMap['acm-104'].isCritical).toBe(false);
    expect(flipped.schedule.nodeMap['acm-104'].slackDays).toBe(2);
  });

  it('blocks Viewer from dragging or resizing Gantt bars with HTTP 403', () => {
    const dragDenied = dragTaskShift(ACME_TASKS, 'acm-102', 2, AUTH_VIEWER);
    expect(dragDenied.ok).toBe(false);
    expect(dragDenied.httpStatus).toBe(403);
    expect(dragDenied.changed).toBe(false);
    expect(dragDenied.schedule.projectDurationDays).toBe(14);

    const resizeDenied = resizeTaskDuration(ACME_TASKS, 'acm-104', 2, AUTH_VIEWER);
    expect(resizeDenied.ok).toBe(false);
    expect(resizeDenied.httpStatus).toBe(403);
  });

  it('resizeTaskDuration extends duration and cascades downstream critical tasks cleanly', () => {
    const resized = resizeTaskDuration(ACME_TASKS, 'acm-104', 2, AUTH_ENGINEER);
    expect(resized.ok).toBe(true);
    expect(resized.changed).toBe(true);
    expect(resized.schedule.projectDurationDays).toBe(16);
    expect(resized.cascadedTaskIds).toContain('acm-106');
  });

  it('toggleDependency wires a new valid dependency and recomputes CPM immediately', () => {
    // Wire acm-104 (EF=11) -> acm-105 (dur=2): acm-105 now starts at D11, finishes D13 -> pushes acm-106 to D13..D16!
    const wired = toggleDependency(ACME_TASKS, 'acm-104', 'acm-105', AUTH_ADMIN);
    expect(wired.ok).toBe(true);
    expect(wired.action).toBe('added');
    expect(wired.schedule.nodeMap['acm-105'].earlyStart).toBe(11);
    expect(wired.schedule.projectDurationDays).toBe(16);

    // Calling toggleDependency again removes the link cleanly
    const unwired = toggleDependency(wired.tasks, 'acm-104', 'acm-105', AUTH_ADMIN);
    expect(unwired.ok).toBe(true);
    expect(unwired.action).toBe('removed');
    expect(unwired.schedule.projectDurationDays).toBe(14);
  });

  it('toggleDependency detects and blocks direct self-loops AND transitive circular DAG cycles', () => {
    const selfLoop = toggleDependency(ACME_TASKS, 'acm-102', 'acm-102', AUTH_ADMIN);
    expect(selfLoop.ok).toBe(false);
    expect(selfLoop.httpStatus).toBe(409);
    expect(selfLoop.action).toBe('cycle_blocked');
    expect(selfLoop.message).toContain('Cycle Blocked');

    // acm-101 -> acm-102 -> acm-104 -> acm-106; wiring acm-106 -> acm-101 forms a 4-node cycle!
    const cycleRes = toggleDependency(ACME_TASKS, 'acm-106', 'acm-101', AUTH_ADMIN);
    expect(cycleRes.ok).toBe(false);
    expect(cycleRes.httpStatus).toBe(409);
    expect(cycleRes.action).toBe('cycle_blocked');
    expect(cycleRes.cycleTaskIds.length).toBeGreaterThanOrEqual(2);
    expect(cycleRes.tasks).toEqual(ACME_TASKS); // untouched!
  });

  it('toggleDependency enforces Viewer 403 RBAC before mutating links', () => {
    const denied = toggleDependency(ACME_TASKS, 'acm-104', 'acm-105', AUTH_VIEWER);
    expect(denied.ok).toBe(false);
    expect(denied.httpStatus).toBe(403);
    expect(denied.action).toBe('rbac_denied');
  });

  it('couples Interactive Gantt CPM slip directly to 500-run Mulberry32 Monte Carlo P50/P85/P95 impact', () => {
    const baselineImpact = computeWarRoomDeliveryImpact('org-acme', ACME_TASKS, ACME_TASKS);
    expect(baselineImpact.cpmSlipDays).toBe(0);
    expect(baselineImpact.p85DeltaDays).toBe(0);
    expect(baselineImpact.riskLevel).toBe('nominal');
    expect(baselineImpact.forecast.iterations).toBe(500);
    expect(baselineImpact.onTimeProbabilityPct).toBeGreaterThanOrEqual(80);

    // Drag critical task acm-102 by +3d -> P85 must slip outward and On-Time confidence drops!
    const shifted = dragTaskShift(ACME_TASKS, 'acm-102', 3, AUTH_ADMIN).tasks;
    const slippedImpact = computeWarRoomDeliveryImpact('org-acme', shifted, ACME_TASKS);

    expect(slippedImpact.cpmSlipDays).toBe(3);
    expect(slippedImpact.liveFinishDay).toBe(17);
    expect(slippedImpact.forecast.p85.days).toBeGreaterThan(baselineImpact.forecast.p85.days);
    expect(slippedImpact.p85DeltaDays).toBeGreaterThan(0);
    expect(slippedImpact.onTimeProbabilityPct).toBeLessThan(baselineImpact.onTimeProbabilityPct);
    expect(slippedImpact.riskLevel).toBe('critical');

    // Deterministic reproducibility check
    const slippedAgain = computeWarRoomDeliveryImpact('org-acme', shifted, ACME_TASKS);
    expect(slippedAgain.forecast.p85.days).toBe(slippedImpact.forecast.p85.days);
    expect(slippedAgain.onTimeProbabilityPct).toBe(slippedImpact.onTimeProbabilityPct);
  });

  it('returns 404 gracefully when taskId is missing in dragTaskShift, resizeTaskDuration, or toggleDependency', () => {
    expect(dragTaskShift(ACME_TASKS, 'missing-id', 2).httpStatus).toBe(404);
    expect(resizeTaskDuration(ACME_TASKS, 'missing-id', 2).httpStatus).toBe(404);
    expect(toggleDependency(ACME_TASKS, 'missing-a', 'acm-102').httpStatus).toBe(404);
  });

  it('clears startOffsetDays back to 0 when dragging a shifted task back against predecessor EF', () => {
    const forward = dragTaskShift(ACME_TASKS, 'acm-102', 4, AUTH_ADMIN);
    expect(forward.tasks.find((t) => t.id === 'acm-102')?.startOffsetDays).toBe(7);

    const snappedBack = dragTaskShift(forward.tasks, 'acm-102', -4, AUTH_ADMIN);
    expect(snappedBack.newStart).toBe(3);
    expect(snappedBack.tasks.find((t) => t.id === 'acm-102')?.startOffsetDays).toBe(0);
    expect(snappedBack.schedule.projectDurationDays).toBe(14);
  });

  it('handles empty task arrays and pre-existing cycles safely in computeInteractiveCpmSchedule', () => {
    const empty = computeInteractiveCpmSchedule([]);
    expect(empty.hasCycle).toBe(false);
    expect(empty.projectDurationDays).toBe(0);
    expect(empty.nodes).toEqual([]);

    const cyclic: SprintTask[] = [
      { ...ACME_TASKS[0], id: 'c1', key: 'C-1', dependencies: ['c2'] },
      { ...ACME_TASKS[1], id: 'c2', key: 'C-2', dependencies: ['c1'] },
    ];
    const cycRes = computeInteractiveCpmSchedule(cyclic);
    expect(cycRes.hasCycle).toBe(true);
    expect(cycRes.cycleTaskIds).toEqual(['c1', 'c2']);
  });

  it('flags criticalPathChanged when wiring a new dependency redirects the longest path', () => {
    // Wire acm-104 -> acm-105 so acm-105 becomes part of the critical path before acm-106
    const wired = toggleDependency(ACME_TASKS, 'acm-104', 'acm-105', AUTH_ENGINEER);
    expect(wired.ok).toBe(true);
    expect(wired.criticalPathChanged).toBe(true);
    expect(wired.schedule.criticalPathIds).toContain('acm-105');
  });

  it('computes faster delivery impact cleanly when task duration is shortened below baseline', () => {
    const faster = resizeTaskDuration(ACME_TASKS, 'acm-104', -2, AUTH_ADMIN);
    expect(faster.schedule.projectDurationDays).toBe(12);
    const impact = computeWarRoomDeliveryImpact('org-acme', faster.tasks, ACME_TASKS);
    expect(impact.cpmSlipDays).toBe(-2);
    expect(impact.riskLevel).toBe('nominal');
    expect(impact.onTimeProbabilityPct).toBeGreaterThanOrEqual(impact.baselineOnTimeProbabilityPct);
  });
});

describe('warRoomLiveEngine — Multiplayer Teammate Presence Cursor Choreography', () => {
  it('generates smooth bounded spline trajectories for Sarah · Staff FE and Minh · SRE Lead', () => {
    const cursorsT0 = computeMultiplayerCursors(0, true, {
      circuitState: 'CLOSED_HEALTHY',
      rolloutPct: 25,
      cpmSlipDays: 0,
      criticalLeadKey: 'ACM-104',
    });
    const cursorsT5 = computeMultiplayerCursors(5.2, true, {
      circuitState: 'CLOSED_HEALTHY',
      rolloutPct: 25,
      cpmSlipDays: 0,
      criticalLeadKey: 'ACM-104',
    });

    expect(cursorsT0).toHaveLength(2);
    expect(cursorsT0[0].name).toBe('Sarah');
    expect(cursorsT0[0].roleBadge).toBe('Staff FE');
    expect(cursorsT0[1].name).toBe('Minh');
    expect(cursorsT0[1].roleBadge).toBe('SRE Lead');

    // Verify smooth movement over time and safe viewport bounds
    expect(cursorsT5[0].xNorm).not.toBe(cursorsT0[0].xNorm);
    for (const c of [...cursorsT0, ...cursorsT5]) {
      expect(c.xNorm).toBeGreaterThanOrEqual(0.05);
      expect(c.xNorm).toBeLessThanOrEqual(0.92);
      expect(c.yNorm).toBeGreaterThanOrEqual(0.06);
      expect(c.yNorm).toBeLessThanOrEqual(0.92);
    }
  });

  it('updates teammate action badges reactively on Auto-Rollback trip and CPM critical slip', () => {
    const alertCursors = computeMultiplayerCursors(2.4, true, {
      circuitState: 'OPEN_AUTO_ROLLED_BACK',
      rolloutPct: 0,
      cpmSlipDays: 3,
      criticalLeadKey: 'ACM-104',
    });

    const sarah = alertCursors.find((c) => c.name === 'Sarah')!;
    const minh = alertCursors.find((c) => c.name === 'Minh')!;
    expect(sarah.actionBadge).toContain('+3d CPM Slip');
    expect(minh.actionBadge).toContain('Auto-Rollback');
    expect(minh.color).toBe('#EF4444');
  });

  it('hides simulated ghost cursors when ghostsEnabled is false while preserving real BroadcastChannel peers', () => {
    const peers = [
      {
        peerId: 'tab_remote_1',
        peerLabel: 'Peer Tab',
        xNorm: 0.42,
        yNorm: 0.33,
        actionBadge: 'Syncing Live',
      },
    ];

    const ghostsOff = computeMultiplayerCursors(
      3.0,
      false,
      { circuitState: 'CLOSED_HEALTHY', rolloutPct: 25, cpmSlipDays: 0, criticalLeadKey: 'ACM-104' },
      peers
    );
    expect(ghostsOff).toHaveLength(1);
    expect(ghostsOff[0].source).toBe('broadcast_peer');
    expect(ghostsOff[0].name).toBe('Peer Tab');

    const ghostsOn = computeMultiplayerCursors(
      3.0,
      true,
      { circuitState: 'CLOSED_HEALTHY', rolloutPct: 25, cpmSlipDays: 0, criticalLeadKey: 'ACM-104' },
      peers
    );
    expect(ghostsOn).toHaveLength(3);
  });
});
