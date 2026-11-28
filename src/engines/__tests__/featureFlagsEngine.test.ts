import { describe, expect, it } from 'vitest';
import {
  AB_EXPERIMENT_PRESETS,
  buildInitialFeatureFlags,
  buildLiftBellCurve,
  computeFnv1a32,
  evaluateAbExperiment,
  evaluateCanaryBucket,
  formatPValue,
  getTenantRingLabel,
  getTenantRingRank,
  getZCritical,
  mutateFeatureFlag,
  normalCdf,
  normalPdf,
} from '../featureFlagsEngine';

describe('featureFlagsEngine — FNV-1a Hashing & Canary Rollout', () => {
  it('matches canonical RFC / Fowler-Noll-Vo 32-bit FNV-1a reference vectors', () => {
    expect(computeFnv1a32('')).toBe(0x811c9dc5);
    expect(computeFnv1a32('a')).toBe(0xe40c292c);
    expect(computeFnv1a32('foobar')).toBe(0xbf9cf968);
  });

  it('produces bit-identical FNV-1a hash values across repeated calls and UTF-8 strings', () => {
    const h1 = computeFnv1a32('redis-lua-voucher-engine:org-acme');
    const h2 = computeFnv1a32('redis-lua-voucher-engine:org-acme');
    expect(h1).toBe(h2);
    expect(h1).toBeGreaterThanOrEqual(0);
    expect(h1).toBeLessThanOrEqual(0xffffffff);

    const utf8a = computeFnv1a32('flag:tenant-sài-gòn');
    const utf8b = computeFnv1a32('flag:tenant-sài-gòn');
    expect(utf8a).toBe(utf8b);
  });

  it('distributes 2,000 synthetic tenants uniformly across 50% canary split (no hash skew)', () => {
    let treatmentCount = 0;
    for (let i = 0; i < 2000; i++) {
      const res = evaluateCanaryBucket({
        flagKey: 'redis-lua-voucher-engine',
        tenantId: `tenant-prod-${i}`,
        tenantRing: 'enterprise_ga',
        targetRing: 'enterprise_ga',
        rolloutPercent: 50,
        killed: false,
      });
      if (res.assignment === 'TREATMENT') treatmentCount++;
    }
    // 50% of 2000 = 1000 ± 90 (well within 4 sigma)
    expect(treatmentCount).toBeGreaterThan(910);
    expect(treatmentCount).toBeLessThan(1090);
  });

  it('normalizes flag key and tenantId whitespace/casing deterministically', () => {
    const a = evaluateCanaryBucket({
      flagKey: 'redis-lua-voucher-engine',
      tenantId: 'org-acme',
      tenantRing: 'enterprise_ga',
      targetRing: 'enterprise_ga',
      rolloutPercent: 50,
      killed: false,
    });
    const b = evaluateCanaryBucket({
      flagKey: '  REDIS-LUA-VOUCHER-ENGINE ',
      tenantId: ' ORG-ACME ',
      tenantRing: 'enterprise_ga',
      targetRing: 'enterprise_ga',
      rolloutPercent: 50,
      killed: false,
    });
    expect(a.fnv1aHashUint32).toBe(b.fnv1aHashUint32);
    expect(a.hashPercent).toBe(b.hashPercent);
    expect(a.assignment).toBe(b.assignment);
  });

  it('enforces kill-switch precedence even at 100% rollout and dogfood ring', () => {
    const res = evaluateCanaryBucket({
      flagKey: 'stripe-tiered-proration',
      tenantId: 'org-acme',
      tenantRing: 'internal_dogfood',
      targetRing: 'enterprise_ga',
      rolloutPercent: 100,
      killed: true,
    });
    expect(res.assignment).toBe('CONTROL');
    expect(res.reason).toBe('KILL_SWITCH_ACTIVE');
  });

  it('gates tenants strictly by progressive ring hierarchy (Dogfood -> Beta -> Enterprise GA)', () => {
    expect(getTenantRingRank('internal_dogfood')).toBe(0);
    expect(getTenantRingRank('beta_partners')).toBe(1);
    expect(getTenantRingRank('enterprise_ga')).toBe(2);
    expect(getTenantRingLabel('beta_partners')).toBe('Beta Design Partners');

    // Flag restricted to Internal Dogfood excludes Beta and Enterprise GA even at 100%
    const betaExcluded = evaluateCanaryBucket({
      flagKey: 'zero-downtime-schema-v4',
      tenantId: 'org-acme',
      tenantRing: 'beta_partners',
      targetRing: 'internal_dogfood',
      rolloutPercent: 100,
      killed: false,
    });
    expect(betaExcluded.assignment).toBe('CONTROL');
    expect(betaExcluded.reason).toBe('RING_EXCLUDED');

    // Internal Dogfood tenant IS eligible for Beta & Enterprise GA flags
    const dogfoodInBeta = evaluateCanaryBucket({
      flagKey: 'ai-sprint-copilot-v2',
      tenantId: 'org-pacific',
      tenantRing: 'internal_dogfood',
      targetRing: 'beta_partners',
      rolloutPercent: 100,
      killed: false,
    });
    expect(dogfoodInBeta.assignment).toBe('TREATMENT');
    expect(dogfoodInBeta.reason).toBe('ROLLOUT_FULL');
  });

  it('returns ROLLOUT_ZERO at 0% and ROLLOUT_FULL at 100% rollout', () => {
    const zero = evaluateCanaryBucket({
      flagKey: 'redis-lua-voucher-engine',
      tenantId: 'org-acme',
      tenantRing: 'enterprise_ga',
      targetRing: 'enterprise_ga',
      rolloutPercent: 0,
      killed: false,
    });
    expect(zero.assignment).toBe('CONTROL');
    expect(zero.reason).toBe('ROLLOUT_ZERO');

    const full = evaluateCanaryBucket({
      flagKey: 'redis-lua-voucher-engine',
      tenantId: 'org-acme',
      tenantRing: 'enterprise_ga',
      targetRing: 'enterprise_ga',
      rolloutPercent: 100,
      killed: false,
    });
    expect(full.assignment).toBe('TREATMENT');
    expect(full.reason).toBe('ROLLOUT_FULL');
  });

  it('preserves strict rollout monotonicity — raising canary % never evicts an enrolled tenant', () => {
    const base = evaluateCanaryBucket({
      flagKey: 'redis-lua-voucher-engine',
      tenantId: 'tenant-monotonic-42',
      tenantRing: 'enterprise_ga',
      targetRing: 'enterprise_ga',
      rolloutPercent: 50,
      killed: false,
    });
    const threshold = Math.ceil(base.hashPercent) + 1;
    const atThreshold = evaluateCanaryBucket({
      flagKey: 'redis-lua-voucher-engine',
      tenantId: 'tenant-monotonic-42',
      tenantRing: 'enterprise_ga',
      targetRing: 'enterprise_ga',
      rolloutPercent: Math.min(100, threshold),
      killed: false,
    });
    expect(atThreshold.assignment).toBe('TREATMENT');

    const higher = evaluateCanaryBucket({
      flagKey: 'redis-lua-voucher-engine',
      tenantId: 'tenant-monotonic-42',
      tenantRing: 'enterprise_ga',
      targetRing: 'enterprise_ga',
      rolloutPercent: Math.min(100, threshold + 15),
      killed: false,
    });
    expect(higher.assignment).toBe('TREATMENT');
  });

  it('seeds 4 enterprise feature flags with unique keys and valid initial rollout percentages', () => {
    const flags = buildInitialFeatureFlags();
    expect(flags).toHaveLength(4);
    const keys = new Set(flags.map((f) => f.key));
    expect(keys.size).toBe(4);
    expect(keys.has('redis-lua-voucher-engine')).toBe(true);
    expect(keys.has('ai-sprint-copilot-v2')).toBe(true);
    expect(keys.has('stripe-tiered-proration')).toBe(true);
    expect(keys.has('zero-downtime-schema-v4')).toBe(true);
  });
});

describe('featureFlagsEngine — RBAC-Gated Mutations & Kill-Switch', () => {
  it('allows Owner to trigger 1-click Instant Kill-Switch, dropping traffic to 0% and preserving prior rollout', () => {
    const initial = buildInitialFeatureFlags();
    const res = mutateFeatureFlag(initial, {
      flagKey: 'stripe-tiered-proration',
      role: 'Owner',
      orgId: 'org-acme',
      triggerKillSwitch: true,
      timestampIso: '2026-11-28T08:00:00.000Z',
    });

    expect(res.ok).toBe(true);
    expect(res.policy.allowed).toBe(true);
    expect(res.updatedFlag?.killed).toBe(true);
    expect(res.updatedFlag?.rolloutPercent).toBe(0);
    expect(res.updatedFlag?.lastActiveRolloutPercent).toBe(80);
  });

  it('allows Admin to restore a killed flag back to its prior rollout percentage', () => {
    const initial = buildInitialFeatureFlags();
    const killed = mutateFeatureFlag(initial, {
      flagKey: 'redis-lua-voucher-engine',
      role: 'Owner',
      orgId: 'org-acme',
      triggerKillSwitch: true,
    });
    const restored = mutateFeatureFlag(killed.flags, {
      flagKey: 'redis-lua-voucher-engine',
      role: 'Admin',
      orgId: 'org-acme',
      restoreFromKillSwitch: true,
    });

    expect(restored.ok).toBe(true);
    expect(restored.updatedFlag?.killed).toBe(false);
    expect(restored.updatedFlag?.rolloutPercent).toBe(50);
  });

  it('allows Admin to update canary rollout slider and target ring cleanly', () => {
    const initial = buildInitialFeatureFlags();
    const res = mutateFeatureFlag(initial, {
      flagKey: 'ai-sprint-copilot-v2',
      role: 'Admin',
      orgId: 'org-acme',
      rolloutPercent: 65,
      targetRing: 'enterprise_ga',
    });

    expect(res.ok).toBe(true);
    expect(res.updatedFlag?.rolloutPercent).toBe(65);
    expect(res.updatedFlag?.targetRing).toBe('enterprise_ga');
    expect(res.updatedFlag?.killed).toBe(false);
  });

  it('blocks Viewer (Billing Viewer) from triggering kill-switch with INSUFFICIENT_ROLE', () => {
    const initial = buildInitialFeatureFlags();
    const res = mutateFeatureFlag(initial, {
      flagKey: 'redis-lua-voucher-engine',
      role: 'Viewer',
      orgId: 'org-acme',
      triggerKillSwitch: true,
    });

    expect(res.ok).toBe(false);
    expect(res.policy.allowed).toBe(false);
    expect(res.policy.reasonCode).toBe('INSUFFICIENT_ROLE');
    expect(res.policy.requiredRoles).toEqual(['Admin', 'Owner']);
    expect(res.flags[0].rolloutPercent).toBe(50);
    expect(res.flags[0].killed).toBe(false);
  });

  it('blocks Member (Engineer) from mutating canary rollout sliders with INSUFFICIENT_ROLE', () => {
    const initial = buildInitialFeatureFlags();
    const res = mutateFeatureFlag(initial, {
      flagKey: 'stripe-tiered-proration',
      role: 'Member',
      orgId: 'org-acme',
      rolloutPercent: 100,
    });

    expect(res.ok).toBe(false);
    expect(res.policy.reasonCode).toBe('INSUFFICIENT_ROLE');
    expect(res.flags.find((f) => f.key === 'stripe-tiered-proration')?.rolloutPercent).toBe(80);
  });

  it('clamps rollout slider inputs safely between 0 and 100 and clears killed state when raised > 0', () => {
    const initial = buildInitialFeatureFlags();
    const killed = mutateFeatureFlag(initial, {
      flagKey: 'zero-downtime-schema-v4',
      role: 'Owner',
      orgId: 'org-acme',
      triggerKillSwitch: true,
    });
    const raised = mutateFeatureFlag(killed.flags, {
      flagKey: 'zero-downtime-schema-v4',
      role: 'Owner',
      orgId: 'org-acme',
      rolloutPercent: 145,
    });
    expect(raised.updatedFlag?.rolloutPercent).toBe(100);
    expect(raised.updatedFlag?.killed).toBe(false);
  });
});

describe('featureFlagsEngine — Abramowitz & Stegun Normal CDF & Statistical Engine', () => {
  it('computes Abramowitz & Stegun Normal CDF within 1e-6 of analytical quantiles', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.9599639845)).toBeCloseTo(0.975, 6);
    expect(normalCdf(-1.9599639845)).toBeCloseTo(0.025, 6);
    expect(normalCdf(2.5758293035)).toBeCloseTo(0.995, 6);
    expect(normalCdf(1.644853627)).toBeCloseTo(0.95, 6);
  });

  it('satisfies exact normal CDF symmetry Phi(x) + Phi(-x) = 1', () => {
    for (const x of [0.25, 1.0, 1.96, 2.58, 3.5]) {
      expect(normalCdf(x) + normalCdf(-x)).toBeCloseTo(1.0, 6);
    }
  });

  it('evaluates normal PDF peak at 0 as 1/sqrt(2*pi) and symmetric tails', () => {
    expect(normalPdf(0)).toBeCloseTo(0.39894228, 6);
    expect(normalPdf(1.5)).toBeCloseTo(normalPdf(-1.5), 10);
    expect(normalPdf(3)).toBeLessThan(normalPdf(1));
  });

  it('returns exact two-tailed critical Z values for 90%, 95%, and 99% confidence', () => {
    expect(getZCritical(90)).toBeCloseTo(1.6449, 4);
    expect(getZCritical(95)).toBeCloseTo(1.96, 4);
    expect(getZCritical(99)).toBeCloseTo(2.5758, 4);
  });

  it('evaluates Preset 1 (Winner Ship) as +14.8% lift, p ~ 0.004, SRM_PASS, and SHIP verdict', () => {
    const preset = AB_EXPERIMENT_PRESETS.find((p) => p.id === 'winner_ship')!;
    const res = evaluateAbExperiment(preset.input);

    expect(res.controlRatePercent).toBeCloseTo(6.0, 2);
    expect(res.treatmentRatePercent).toBeCloseTo(6.89, 2);
    expect(res.relativeLiftPercent).toBeCloseTo(14.83, 1);
    expect(res.pValue).toBeLessThan(0.005);
    expect(res.pValue).toBeGreaterThan(0.003);
    expect(res.isStatisticallySignificant).toBe(true);
    expect(res.ciRelativeLowPercent).toBeGreaterThan(0);
    expect(res.ciRelativeHighPercent).toBeGreaterThan(res.relativeLiftPercent);
    expect(res.srmStatus).toBe('SRM_PASS');
    expect(res.srmPValue).toBeGreaterThan(0.5);
    expect(res.verdict).toBe('SHIP');
  });

  it('evaluates Preset 2 (Underpowered Noise) as p ~ 0.31, CI crossing 0%, SRM_PASS, and HOLD verdict', () => {
    const preset = AB_EXPERIMENT_PRESETS.find((p) => p.id === 'underpowered_noise')!;
    const res = evaluateAbExperiment(preset.input);

    expect(res.pValue).toBeGreaterThan(0.29);
    expect(res.pValue).toBeLessThan(0.33);
    expect(res.isStatisticallySignificant).toBe(false);
    expect(res.ciRelativeLowPercent).toBeLessThan(0);
    expect(res.ciRelativeHighPercent).toBeGreaterThan(0);
    expect(res.srmStatus).toBe('SRM_PASS');
    expect(res.verdict).toBe('HOLD');
  });

  it('evaluates Preset 3 (SRM Traffic Bug) with SRM_ALERT (p_srm < 0.001) overriding naive p < 0.05', () => {
    const preset = AB_EXPERIMENT_PRESETS.find((p) => p.id === 'srm_bug')!;
    const res = evaluateAbExperiment(preset.input);

    expect(res.pValue).toBeLessThan(0.05); // Naive test looks significant!
    expect(res.srmChiSquare).toBeGreaterThan(50);
    expect(res.srmPValue).toBeLessThan(0.001);
    expect(res.srmStatus).toBe('SRM_ALERT');
    expect(res.verdict).toBe('INVESTIGATE_SRM');
  });

  it('flags statistically significant negative conversion regression as HOLD · Regression', () => {
    const res = evaluateAbExperiment({
      controlVisitors: 10000,
      controlConversions: 800,
      treatmentVisitors: 10020,
      treatmentConversions: 640,
      confidenceLevel: 95,
    });

    expect(res.relativeLiftPercent).toBeLessThan(-15);
    expect(res.pValue).toBeLessThan(0.001);
    expect(res.isStatisticallySignificant).toBe(true);
    expect(res.srmStatus).toBe('SRM_PASS');
    expect(res.verdict).toBe('HOLD');
    expect(res.verdictLabel).toContain('Regression');
  });

  it('widens confidence interval monotonically from 90% -> 95% -> 99% confidence', () => {
    const base = {
      controlVisitors: 8000,
      controlConversions: 480,
      treatmentVisitors: 8020,
      treatmentConversions: 545,
    };
    const r90 = evaluateAbExperiment({ ...base, confidenceLevel: 90 });
    const r95 = evaluateAbExperiment({ ...base, confidenceLevel: 95 });
    const r99 = evaluateAbExperiment({ ...base, confidenceLevel: 99 });

    const w90 = r90.ciRelativeHighPercent - r90.ciRelativeLowPercent;
    const w95 = r95.ciRelativeHighPercent - r95.ciRelativeLowPercent;
    const w99 = r99.ciRelativeHighPercent - r99.ciRelativeLowPercent;
    expect(w90).toBeLessThan(w95);
    expect(w95).toBeLessThan(w99);
  });

  it('returns z=0, p=1, and 0% lift when control and treatment conversion rates are identical', () => {
    const res = evaluateAbExperiment({
      controlVisitors: 5000,
      controlConversions: 250,
      treatmentVisitors: 5000,
      treatmentConversions: 250,
      confidenceLevel: 95,
    });

    expect(res.relativeLiftPercent).toBe(0);
    expect(res.zScore).toBe(0);
    expect(res.pValue).toBeCloseTo(1, 5);
    expect(res.srmChiSquare).toBe(0);
    expect(res.srmStatus).toBe('SRM_PASS');
    expect(res.verdict).toBe('HOLD');
  });

  it('supports custom expected split ratios (e.g. 20% canary split passes SRM at 80/20 traffic)', () => {
    const res = evaluateAbExperiment({
      controlVisitors: 8010,
      controlConversions: 400,
      treatmentVisitors: 1990,
      treatmentConversions: 120,
      confidenceLevel: 95,
      expectedTreatmentRatio: 0.2,
    });

    expect(res.srmStatus).toBe('SRM_PASS');
    expect(res.srmPValue).toBeGreaterThan(0.5);
  });

  it('safely clamps conversions exceeding visitors and zero-conversion edge cases without NaN', () => {
    const zeroConv = evaluateAbExperiment({
      controlVisitors: 1000,
      controlConversions: 0,
      treatmentVisitors: 1000,
      treatmentConversions: 0,
      confidenceLevel: 95,
    });
    expect(Number.isFinite(zeroConv.pValue)).toBe(true);
    expect(Number.isFinite(zeroConv.relativeLiftPercent)).toBe(true);
    expect(zeroConv.verdict).toBe('HOLD');

    const overflowConv = evaluateAbExperiment({
      controlVisitors: 500,
      controlConversions: 999,
      treatmentVisitors: 500,
      treatmentConversions: -50,
      confidenceLevel: 95,
    });
    expect(overflowConv.controlConversions).toBe(500);
    expect(overflowConv.treatmentConversions).toBe(0);
    expect(Number.isFinite(overflowConv.zScore)).toBe(true);
  });

  it('builds a smooth Bell Curve spanning both observed lift and the 0% null-effect reference line', () => {
    const winner = evaluateAbExperiment(AB_EXPERIMENT_PRESETS[0].input);
    const curve = buildLiftBellCurve(winner, 61);

    expect(curve.points).toHaveLength(61);
    expect(curve.minLift).toBeLessThan(0);
    expect(curve.maxLift).toBeGreaterThan(winner.relativeLiftPercent);
    expect(curve.seRelativePercent).toBeGreaterThan(0);
    const maxPoint = curve.points.reduce((best, p) => (p.density > best.density ? p : best), curve.points[0]);
    expect(Math.abs(maxPoint.liftPercent - winner.relativeLiftPercent)).toBeLessThan(2.0);
  });

  it('formats small, medium, and large p-values cleanly for executive dashboards', () => {
    expect(formatPValue(0.00001)).toBe('< 0.0001');
    expect(formatPValue(0.0043)).toBe('0.0043');
    expect(formatPValue(0.3097)).toBe('0.310');
  });
});
