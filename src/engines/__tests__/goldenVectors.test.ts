import { describe, expect, it } from 'vitest';
import GOLDEN from '../../../tests/golden_vectors.json';
import {
  GENESIS_HASH,
  computeCanonicalAuditEntryHash,
} from '../auditLedgerEngine';
import { type BillingPlanId, calculateCommercialInvoice } from '../billingMeterEngine';
import { computeFnv1a32 } from '../featureFlagsEngine';
import {
  createMulberry32,
  runMonteCarloSprintForecast,
} from '../monteCarloSprintEngine';
import {
  type Capability,
  type RbacRole,
  countRoleCapabilities,
  evaluatePolicy,
} from '../rbacEngine';
import {
  type SprintTask,
  computeCpmSchedule,
  computeLittlesLawWip,
} from '../sprintGanttEngine';
import {
  createUnifiedCpuTelemetryGuard,
  formatFpsTelemetry,
} from '../studioMotion';

interface ExpectedCpmNode {
  es: number;
  ef: number;
  ls: number;
  lf: number;
  totalFloat: number;
  freeFloat: number;
  isCritical: boolean;
}

describe('Wave 11 Shared Golden Vectors Parity (Vitest FE <-> .NET 10 xUnit BE)', () => {
  it('loads canonical wave11.orbitalflow.golden.v1 vector suite', () => {
    expect(GOLDEN.schemaVersion).toBe('wave11.orbitalflow.golden.v1');
    expect(GOLDEN.kahnAndCpmVectors.length).toBeGreaterThanOrEqual(5);
    expect(GOLDEN.littlesLawWipVectors.length).toBeGreaterThanOrEqual(4);
    expect(GOLDEN.monteCarloVectors.scenarios.length).toBeGreaterThanOrEqual(3);
  });

  describe('Kahn Topological Sort, Cycle Detection & CPM Forward/Backward Pass', () => {
    for (const vec of GOLDEN.kahnAndCpmVectors) {
      it(`matches golden CPM vector: ${vec.id}`, () => {
        const tasks: SprintTask[] = vec.tasks.map((t) => ({
          id: String(t.id),
          key: String(t.key),
          orgId: 'org-acme',
          title: String(t.title),
          assignee: 'T. Van Tinh',
          status: (t.status as SprintTask['status']) ?? 'backlog',
          priority: 'high',
          storyPoints: 5,
          durationDays: Number(t.durationDays),
          startOffsetDays: Number(t.startOffsetDays ?? 0),
          dependencies: [...t.dependencies],
          tags: ['golden'],
        }));

        const res = computeCpmSchedule(tasks);
        expect(res.hasCycle).toBe(vec.expected.hasCycle);
        expect(res.cycleTaskIds).toEqual(vec.expected.cycleTaskIds);
        expect(res.projectDurationDays).toBe(vec.expected.projectDurationDays);

        if (!vec.expected.hasCycle && 'nodes' in vec.expected && vec.expected.nodes) {
          expect(res.nodes.map((n) => n.taskId)).toEqual(vec.expected.topoOrder);
          expect(res.criticalPathIds).toEqual(vec.expected.criticalPathIds);
          expect(res.criticalTaskCount).toBe(vec.expected.criticalTaskCount);
          expect(res.averageSlackDays).toBe(vec.expected.averageSlackDays);

          const expectedNodes = vec.expected.nodes as unknown as Record<string, ExpectedCpmNode>;
          for (const [nodeId, expNode] of Object.entries(expectedNodes)) {
            const actual = res.nodeMap[nodeId];
            expect(actual).toBeDefined();
            expect(actual.earlyStart).toBe(expNode.es);
            expect(actual.earlyFinish).toBe(expNode.ef);
            expect(actual.lateStart).toBe(expNode.ls);
            expect(actual.lateFinish).toBe(expNode.lf);
            expect(actual.totalFloat).toBe(expNode.totalFloat);
            expect(actual.freeFloat).toBe(expNode.freeFloat);
            expect(actual.isCritical).toBe(expNode.isCritical);
          }
        }
      });
    }
  });

  describe("Little's Law WIP Cycle-Time & Bottleneck Congestion Parity", () => {
    for (const vec of GOLDEN.littlesLawWipVectors) {
      it(`matches golden Little's Law WIP vector: ${vec.id}`, () => {
        const res = computeLittlesLawWip(vec.input);
        expect(res.throughputItemsPerDay).toBe(vec.expected.throughputItemsPerDay);
        expect(res.cycleTimeDays).toBe(vec.expected.cycleTimeDays);
        expect(res.leadTimeDays).toBe(vec.expected.leadTimeDays);
        expect(res.wipUtilizationRatio).toBe(vec.expected.wipUtilizationRatio);
        expect(res.queueWaitDays).toBe(vec.expected.queueWaitDays);
        expect(res.congestionStatus).toBe(vec.expected.congestionStatus);
      });
    }
  });

  describe('Seeded Mulberry32 PRNG & 500-Run Monte-Carlo Sprint Forecast Parity', () => {
    it('matches exact first-5 Mulberry32 uint32 float sequence for seed 20261127', () => {
      const rng = createMulberry32(20261127);
      const actual = Array.from({ length: 5 }, () => Number(rng().toFixed(10)));
      expect(actual).toEqual(GOLDEN.monteCarloVectors.mulberry32Seed20261127First5);
    });

    for (const sc of GOLDEN.monteCarloVectors.scenarios) {
      it(`matches 500-run Monte-Carlo P50/P85/P95 golden vector: ${sc.id}`, () => {
        const res = runMonteCarloSprintForecast(sc.input);
        expect(res.effectiveStoryPoints).toBe(sc.expected.effectiveStoryPoints);
        expect(res.meanVelocityPerSprint).toBe(sc.expected.meanVelocityPerSprint);
        expect(res.effectiveMeanVelocity).toBe(sc.expected.effectiveMeanVelocity);
        expect(res.velocityStdDev).toBe(sc.expected.velocityStdDev);
        expect(res.minSprints).toBe(sc.expected.minSprints);
        expect(res.maxSprints).toBe(sc.expected.maxSprints);
        expect(res.p50.sprints).toBe(sc.expected.p50.sprints);
        expect(res.p50.days).toBe(sc.expected.p50.days);
        expect(res.p50.projectedDateIso).toBe(sc.expected.p50.projectedDateIso);
        expect(res.p85.sprints).toBe(sc.expected.p85.sprints);
        expect(res.p85.days).toBe(sc.expected.p85.days);
        expect(res.p85.projectedDateIso).toBe(sc.expected.p85.projectedDateIso);
        expect(res.p95.sprints).toBe(sc.expected.p95.sprints);
        expect(res.p95.days).toBe(sc.expected.p95.days);
        expect(res.p95.projectedDateIso).toBe(sc.expected.p95.projectedDateIso);
        expect(res.histogram.reduce((s, b) => s + b.count, 0)).toBe(sc.input.iterations);
      });
    }
  });

  describe('Multi-Tenant Isolation (403 TENANT_MISMATCH), 4-Role RBAC & SHA-256 Audit Chain', () => {
    it('matches exact 4-tier RBAC capability counts across Owner/Admin/Member/Viewer', () => {
      for (const [role, expectedTotal] of Object.entries(
        GOLDEN.rbacAndTenantIsolationVectors.roleCapabilityCounts
      )) {
        expect(countRoleCapabilities(role as RbacRole).total).toBe(expectedTotal);
      }
    });

    for (const ev of GOLDEN.rbacAndTenantIsolationVectors.evaluations) {
      it(`evaluates ${ev.role} (${ev.actorTenantId} -> ${ev.resourceTenantId}) on ${ev.capability} => ${ev.expectedReasonCode}`, () => {
        const res = evaluatePolicy({
          role: ev.role as RbacRole,
          capability: ev.capability as Capability,
          actorTenantId: ev.actorTenantId,
          resourceTenantId: ev.resourceTenantId,
        });
        expect(res.allowed).toBe(ev.expectedAllowed);
        expect(res.reasonCode).toBe(ev.expectedReasonCode);
      });
    }

    it('produces bit-identical SHA-256 chained audit hashes from GENESIS_HASH', () => {
      expect(GENESIS_HASH).toBe(GOLDEN.rbacAndTenantIsolationVectors.canonicalAuditChain.genesisHash);
      for (const entry of GOLDEN.rbacAndTenantIsolationVectors.canonicalAuditChain.entries) {
        const computed = computeCanonicalAuditEntryHash(entry);
        expect(computed).toBe(entry.expectedHash);
      }
    });
  });

  describe('Integer-Cent Stripe Proration Invoices & 32-Bit FNV-1a Feature Flags', () => {
    for (const inv of GOLDEN.billingAndFlagsVectors.prorationInvoices) {
      it(`matches exact integer-cent invoice golden vector: ${inv.id}`, () => {
        const res = calculateCommercialInvoice({
          invoiceNumber: 'INV-GOLDEN-001',
          orgName: 'Golden Org',
          orgTaxId: 'TAX-001',
          orgAddress: '1 Golden Way',
          planId: inv.planId as BillingPlanId,
          currentSeats: inv.currentSeats,
          targetSeats: inv.targetSeats,
          daysRemaining: inv.daysRemaining,
          daysInCycle: inv.daysInCycle,
          apiCallsCount: inv.apiCallsCount,
          taxRatePercent: inv.taxRatePercent,
          taxLabel: inv.taxLabel,
          couponCode: inv.couponCode,
          issueDateIso: '2026-11-30',
          dueDateIso: '2026-12-30',
          billingPeriodLabel: 'Nov 2026',
        });
        expect(res.baseSeatSubtotalCents).toBe(inv.expected.baseSeatSubtotalCents);
        expect(res.prorationNetCents).toBe(inv.expected.netProrationCents);
        expect(res.usageSubtotalCents).toBe(inv.expected.usageSubtotalCents);
        expect(res.subtotalCents).toBe(inv.expected.subtotalCents);
        expect(res.discountCents).toBe(inv.expected.discountCents);
        expect(res.taxableAmountCents).toBe(inv.expected.taxableAmountCents);
        expect(res.taxCents).toBe(inv.expected.taxCents);
        expect(res.totalCents).toBe(inv.expected.totalDueCents);
      });
    }

    for (const fnv of GOLDEN.billingAndFlagsVectors.fnv1aVectors) {
      it(`matches canonical 32-bit FNV-1a hash for "${fnv.input}"`, () => {
        const h = computeFnv1a32(fnv.input);
        expect(h).toBe(fnv.expectedUint32);
        expect(h.toString(16).padStart(8, '0')).toBe(fnv.expectedHex);
      });
    }
  });

  describe('Wave 11 Rule 3 & Rule 14 Unified CPU Telemetry Guard', () => {
    it('skips first 3 warmup frames, clamps FPS strictly <= 60, and preserves intra-pill consistency', () => {
      const guard = createUnifiedCpuTelemetryGuard('SW', 3, 0);
      expect(guard.recordCpuFrame(10, 42.0)).toBeNull();
      expect(guard.recordCpuFrame(20, 28.0)).toBeNull();
      expect(guard.recordCpuFrame(30, 19.0)).toBeNull();

      const live = guard.recordCpuFrame(500, 1.6);
      expect(live).not.toBeNull();
      expect(live!.fps).toBe(60);
      expect(live!.frameTimeMs).toBe(1.6);
      expect(live!.label).toBe('60 FPS \u00b7 1.6ms | SW');

      expect(formatFpsTelemetry(240, 1.2, false, 'GPU')).toBe('60 FPS \u00b7 1.2ms | GPU');
      const heavy = formatFpsTelemetry(60, 40.0, false, 'SW');
      const match = heavy.match(/^(\d+) FPS \u00b7 (\d+\.\d)ms \| SW$/);
      expect(match).not.toBeNull();
      const parsedFps = Number(match![1]);
      const parsedMs = Number(match![2]);
      expect(parsedFps).toBeLessThanOrEqual(Math.ceil(1000 / parsedMs) + 2);
    });
  });
});
