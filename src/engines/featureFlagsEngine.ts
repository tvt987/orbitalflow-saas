/**
 * Multi-Tenant Feature-Flag Canary Engine & A/B Experiment Statistical Significance Lab
 *
 * Parity-aligned with backend .NET 10 `FeatureFlagsExperimentEngine.cs`:
 * 1. Deterministic 32-bit FNV-1a UTF-8 bucket hashing (0.00% .. 99.99%)
 * 2. Tenant Ring progressive delivery (Internal Dogfood -> Beta Design Partners -> Enterprise GA)
 * 3. Instant Kill-Switch with RBAC enforcement and immutable SHA-256 audit hooks
 * 4. Two-Proportion Z-Test, Relative Lift %, Confidence Intervals (90% / 95% / 99%),
 *    Pearson Chi-Square Sample Ratio Mismatch (SRM) Detector, and Abramowitz & Stegun Normal CDF.
 */

import { type PolicyEvaluation, type RbacRole, evaluatePolicy } from './rbacEngine';

export type TenantRing = 'internal_dogfood' | 'beta_partners' | 'enterprise_ga';

export type BucketAssignment = 'CONTROL' | 'TREATMENT';

export type BucketReason =
  | 'KILL_SWITCH_ACTIVE'
  | 'RING_EXCLUDED'
  | 'ROLLOUT_ZERO'
  | 'ROLLOUT_FULL'
  | 'CANARY_MATCH'
  | 'CANARY_HOLDOUT';

export type ConfidenceLevel = 90 | 95 | 99;

export type SrmStatus = 'SRM_PASS' | 'SRM_ALERT';

export type ExperimentVerdict = 'SHIP' | 'HOLD' | 'INVESTIGATE_SRM';

export interface FeatureFlagConfig {
  key: string;
  name: string;
  description: string;
  ownerTeam: string;
  rolloutPercent: number;
  lastActiveRolloutPercent: number;
  targetRing: TenantRing;
  killed: boolean;
  updatedAtIso: string;
  linkedExperimentId?: string;
}

export interface CanaryEvaluationResult {
  flagKey: string;
  tenantId: string;
  normalizedKey: string;
  tenantRing: TenantRing;
  flagTargetRing: TenantRing;
  rolloutPercent: number;
  killed: boolean;
  fnv1aHashUint32: number;
  fnv1aHashHex: string;
  bucketValue: number; // 0 .. 9999
  hashPercent: number; // 0.00 .. 99.99
  assignment: BucketAssignment;
  reason: BucketReason;
}

export interface AbExperimentInput {
  controlVisitors: number;
  controlConversions: number;
  treatmentVisitors: number;
  treatmentConversions: number;
  confidenceLevel: ConfidenceLevel;
  expectedTreatmentRatio?: number; // Default 0.50 (50/50 split)
}

export interface AbExperimentResult {
  controlVisitors: number;
  controlConversions: number;
  treatmentVisitors: number;
  treatmentConversions: number;
  totalVisitors: number;
  confidenceLevel: ConfidenceLevel;
  alpha: number;
  zCritical: number;
  controlRate: number;
  treatmentRate: number;
  controlRatePercent: number;
  treatmentRatePercent: number;
  absoluteLift: number;
  absoluteLiftPctPts: number;
  relativeLiftPercent: number;
  pooledStdError: number;
  unpooledStdError: number;
  zScore: number;
  pValue: number;
  isStatisticallySignificant: boolean;
  ciAbsLowPctPts: number;
  ciAbsHighPctPts: number;
  ciRelativeLowPercent: number;
  ciRelativeHighPercent: number;
  expectedTreatmentRatio: number;
  observedTreatmentRatio: number;
  srmChiSquare: number;
  srmPValue: number;
  srmStatus: SrmStatus;
  observedPowerPercent: number;
  verdict: ExperimentVerdict;
  verdictLabel: string;
  verdictDetail: string;
}

export interface AbExperimentPreset {
  id: 'winner_ship' | 'underpowered_noise' | 'srm_bug';
  label: string;
  shortTag: string;
  description: string;
  input: AbExperimentInput;
}

export interface BellCurvePoint {
  liftPercent: number;
  density: number;
}

export interface FlagMutationResult {
  ok: boolean;
  flags: FeatureFlagConfig[];
  updatedFlag: FeatureFlagConfig | null;
  policy: PolicyEvaluation;
}

export const TENANT_RINGS: readonly {
  id: TenantRing;
  rank: number;
  label: string;
  shortLabel: string;
  description: string;
}[] = [
  {
    id: 'internal_dogfood',
    rank: 0,
    label: 'Internal Dogfood',
    shortLabel: 'Dogfood',
    description: 'OrbitalFlow staff & staging workspaces only',
  },
  {
    id: 'beta_partners',
    rank: 1,
    label: 'Beta Design Partners',
    shortLabel: 'Beta',
    description: 'Internal staff + opt-in design partner tenants',
  },
  {
    id: 'enterprise_ga',
    rank: 2,
    label: 'Enterprise GA',
    shortLabel: 'Enterprise GA',
    description: 'All production enterprise tenants eligible for canary split',
  },
] as const;

export const DEFAULT_RING_BY_ORG: Record<string, TenantRing> = {
  'org-acme': 'beta_partners',
  'org-nordic': 'enterprise_ga',
  'org-pacific': 'internal_dogfood',
};

export function getTenantRingRank(ring: TenantRing): number {
  switch (ring) {
    case 'internal_dogfood':
      return 0;
    case 'beta_partners':
      return 1;
    case 'enterprise_ga':
      return 2;
  }
}

export function getTenantRingLabel(ring: TenantRing): string {
  return TENANT_RINGS.find((r) => r.id === ring)?.label ?? ring;
}

export function buildInitialFeatureFlags(): FeatureFlagConfig[] {
  return [
    {
      key: 'redis-lua-voucher-engine',
      name: 'Atomic Redis Lua Voucher Engine',
      description:
        'Replaces multi-roundtrip locks with atomic SET NX PX + Lua release eliminating voucher double-spend at 5,000+ RPS.',
      ownerTeam: 'Platform Core',
      rolloutPercent: 50,
      lastActiveRolloutPercent: 50,
      targetRing: 'enterprise_ga',
      killed: false,
      updatedAtIso: '2026-11-28T06:15:00.000Z',
      linkedExperimentId: 'exp_voucher_checkout_v4',
    },
    {
      key: 'ai-sprint-copilot-v2',
      name: 'AI Sprint Copilot v2 (Hybrid RAG)',
      description:
        'Combines BM25 + semantic vector retrieval for automated story-point risk estimation with <120ms p99 inference.',
      ownerTeam: 'Applied AI',
      rolloutPercent: 25,
      lastActiveRolloutPercent: 25,
      targetRing: 'beta_partners',
      killed: false,
      updatedAtIso: '2026-11-28T05:40:00.000Z',
      linkedExperimentId: 'exp_copilot_acceptance',
    },
    {
      key: 'stripe-tiered-proration',
      name: 'Stripe Tiered Proration Engine',
      description:
        'Exact integer-cent graduated usage metering and mid-cycle seat proration with idempotent invoice webhooks.',
      ownerTeam: 'FinOps Billing',
      rolloutPercent: 80,
      lastActiveRolloutPercent: 80,
      targetRing: 'enterprise_ga',
      killed: false,
      updatedAtIso: '2026-11-28T04:55:00.000Z',
      linkedExperimentId: 'exp_checkout_upgrade_v4',
    },
    {
      key: 'zero-downtime-schema-v4',
      name: 'Zero-Downtime PostgreSQL RLS v4',
      description:
        'Dual-write tenant partition migration with FORCE ROW LEVEL SECURITY predicate verification in hot transactions.',
      ownerTeam: 'Data Infra',
      rolloutPercent: 15,
      lastActiveRolloutPercent: 15,
      targetRing: 'internal_dogfood',
      killed: false,
      updatedAtIso: '2026-11-28T03:20:00.000Z',
    },
  ];
}

export const AB_EXPERIMENT_PRESETS: readonly AbExperimentPreset[] = [
  {
    id: 'winner_ship',
    label: 'Winner Ship (+14.8% Conv, p=0.004)',
    shortTag: 'SHIP',
    description:
      'Clean 50/50 split on Stripe Tiered Proration checkout flow — statistically significant +14.8% lift with zero SRM.',
    input: {
      controlVisitors: 12400,
      controlConversions: 744,
      treatmentVisitors: 12410,
      treatmentConversions: 855,
      confidenceLevel: 95,
      expectedTreatmentRatio: 0.5,
    },
  },
  {
    id: 'underpowered_noise',
    label: 'Underpowered Noise (p=0.31)',
    shortTag: 'HOLD',
    description:
      'Early AI Sprint Copilot v2 readout — positive point estimate but confidence interval crosses 0%; hold for power.',
    input: {
      controlVisitors: 2450,
      controlConversions: 147,
      treatmentVisitors: 2460,
      treatmentConversions: 165,
      confidenceLevel: 95,
      expectedTreatmentRatio: 0.5,
    },
  },
  {
    id: 'srm_bug',
    label: 'SRM Traffic Bug Detected (p_srm < 0.001)',
    shortTag: 'SRM ALERT',
    description:
      'Broken CDN hash routing skewed split to 53.1% / 46.9% — naive p-value looks significant (0.012) but SRM invalidates test!',
    input: {
      controlVisitors: 10620,
      controlConversions: 531,
      treatmentVisitors: 9380,
      treatmentConversions: 544,
      confidenceLevel: 95,
      expectedTreatmentRatio: 0.5,
    },
  },
] as const;

const FNV1A_OFFSET_BASIS = 0x811c9dc5;
const FNV1A_PRIME = 0x01000193;

const UTF8_ENCODER = new TextEncoder();

/**
 * Deterministic 32-bit FNV-1a hash over UTF-8 bytes.
 * Bit-identical with .NET 10 `FeatureFlagsExperimentEngine.ComputeFnv1a32`.
 */
export function computeFnv1a32(input: string): number {
  const bytes = UTF8_ENCODER.encode(input);
  let hash = FNV1A_OFFSET_BASIS;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, FNV1A_PRIME) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Evaluate deterministic canary bucket for a (flag, tenantId, tenantRing) tuple.
 * Mirrors LaunchDarkly evaluation order: Kill-Switch -> Ring Gate -> Rollout % -> FNV-1a Hash.
 */
export function evaluateCanaryBucket(params: {
  flagKey: string;
  tenantId: string;
  tenantRing: TenantRing;
  targetRing: TenantRing;
  rolloutPercent: number;
  killed: boolean;
}): CanaryEvaluationResult {
  const cleanFlagKey = params.flagKey.trim().toLowerCase();
  const cleanTenantId = params.tenantId.trim().toLowerCase() || 'anonymous-tenant';
  const normalizedKey = `${cleanFlagKey}:${cleanTenantId}`;
  const rolloutPercent = clampNumber(Math.round(params.rolloutPercent), 0, 100);

  const fnv1aHashUint32 = computeFnv1a32(normalizedKey);
  const fnv1aHashHex = fnv1aHashUint32.toString(16).padStart(8, '0');
  const bucketValue = fnv1aHashUint32 % 10000;
  const hashPercent = roundTo(bucketValue / 100, 2);

  let assignment: BucketAssignment = 'CONTROL';
  let reason: BucketReason = 'CANARY_HOLDOUT';

  if (params.killed) {
    assignment = 'CONTROL';
    reason = 'KILL_SWITCH_ACTIVE';
  } else if (getTenantRingRank(params.tenantRing) > getTenantRingRank(params.targetRing)) {
    assignment = 'CONTROL';
    reason = 'RING_EXCLUDED';
  } else if (rolloutPercent <= 0) {
    assignment = 'CONTROL';
    reason = 'ROLLOUT_ZERO';
  } else if (rolloutPercent >= 100) {
    assignment = 'TREATMENT';
    reason = 'ROLLOUT_FULL';
  } else if (hashPercent < rolloutPercent) {
    assignment = 'TREATMENT';
    reason = 'CANARY_MATCH';
  } else {
    assignment = 'CONTROL';
    reason = 'CANARY_HOLDOUT';
  }

  return {
    flagKey: cleanFlagKey,
    tenantId: params.tenantId.trim() || 'anonymous-tenant',
    normalizedKey,
    tenantRing: params.tenantRing,
    flagTargetRing: params.targetRing,
    rolloutPercent,
    killed: params.killed,
    fnv1aHashUint32,
    fnv1aHashHex,
    bucketValue,
    hashPercent,
    assignment,
    reason,
  };
}

/**
 * RBAC-enforced Canary Rollout & Ring Mutation helper.
 * Requires `flag:manage` (Admin / Owner). Blocks Engineer (Member) and Billing Viewer (Viewer).
 */
export function mutateFeatureFlag(
  flags: readonly FeatureFlagConfig[],
  params: {
    flagKey: string;
    role: RbacRole;
    orgId: string;
    rolloutPercent?: number;
    targetRing?: TenantRing;
    triggerKillSwitch?: boolean;
    restoreFromKillSwitch?: boolean;
    timestampIso?: string;
  }
): FlagMutationResult {
  const policy = evaluatePolicy({
    role: params.role,
    capability: 'flag:manage',
    actorTenantId: params.orgId,
    resourceTenantId: params.orgId,
  });

  if (!policy.allowed) {
    return {
      ok: false,
      flags: [...flags],
      updatedFlag: null,
      policy,
    };
  }

  const nowIso = params.timestampIso ?? new Date().toISOString();
  let updatedFlag: FeatureFlagConfig | null = null;

  const nextFlags = flags.map((flag) => {
    if (flag.key !== params.flagKey) return flag;

    if (params.triggerKillSwitch) {
      const next: FeatureFlagConfig = {
        ...flag,
        lastActiveRolloutPercent:
          flag.rolloutPercent > 0 ? flag.rolloutPercent : flag.lastActiveRolloutPercent,
        rolloutPercent: 0,
        killed: true,
        updatedAtIso: nowIso,
      };
      updatedFlag = next;
      return next;
    }

    if (params.restoreFromKillSwitch) {
      const restored = clampNumber(
        flag.lastActiveRolloutPercent > 0 ? flag.lastActiveRolloutPercent : 25,
        1,
        100
      );
      const next: FeatureFlagConfig = {
        ...flag,
        rolloutPercent: restored,
        killed: false,
        updatedAtIso: nowIso,
      };
      updatedFlag = next;
      return next;
    }

    const nextRollout =
      params.rolloutPercent !== undefined
        ? clampNumber(Math.round(params.rolloutPercent), 0, 100)
        : flag.rolloutPercent;
    const nextRing = params.targetRing ?? flag.targetRing;
    const nextKilled = params.rolloutPercent !== undefined && nextRollout > 0 ? false : flag.killed;

    const next: FeatureFlagConfig = {
      ...flag,
      rolloutPercent: nextRollout,
      lastActiveRolloutPercent:
        nextRollout > 0 ? nextRollout : flag.lastActiveRolloutPercent,
      targetRing: nextRing,
      killed: nextKilled,
      updatedAtIso: nowIso,
    };
    updatedFlag = next;
    return next;
  });

  return {
    ok: true,
    flags: nextFlags,
    updatedFlag,
    policy,
  };
}

/**
 * Standard Normal CDF Phi(x) via Abramowitz & Stegun formula 7.1.26.
 * Max absolute error < 1.5e-7 across the entire real line. Zero external dependencies.
 */
export function normalCdf(x: number): number {
  if (!Number.isFinite(x)) return x > 0 ? 1 : 0;
  if (x === 0) return 0.5;
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const poly = ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t;
  const erfApprox = 1 - poly * Math.exp(-z * z);
  return clampNumber(0.5 * (1 + sign * erfApprox), 0, 1);
}

/**
 * Standard Normal PDF phi(x) for Bell Curve rendering.
 */
export function normalPdf(x: number): number {
  return (1 / Math.sqrt(2 * Math.PI)) * Math.exp(-0.5 * x * x);
}

export function getZCritical(confidenceLevel: ConfidenceLevel): number {
  switch (confidenceLevel) {
    case 90:
      return 1.6448536269514722;
    case 99:
      return 2.5758293035489004;
    case 95:
    default:
      return 1.959963984540054;
  }
}

export function evaluateAbExperiment(input: AbExperimentInput): AbExperimentResult {
  const controlVisitors = Math.max(1, Math.round(input.controlVisitors));
  const treatmentVisitors = Math.max(1, Math.round(input.treatmentVisitors));
  const controlConversions = clampNumber(Math.round(input.controlConversions), 0, controlVisitors);
  const treatmentConversions = clampNumber(
    Math.round(input.treatmentConversions),
    0,
    treatmentVisitors
  );
  const confidenceLevel: ConfidenceLevel =
    input.confidenceLevel === 90 || input.confidenceLevel === 99 ? input.confidenceLevel : 95;
  const expectedTreatmentRatio = clampNumber(input.expectedTreatmentRatio ?? 0.5, 0.05, 0.95);

  const totalVisitors = controlVisitors + treatmentVisitors;
  const alpha = roundTo((100 - confidenceLevel) / 100, 4);
  const zCritical = getZCritical(confidenceLevel);

  const controlRate = controlConversions / controlVisitors;
  const treatmentRate = treatmentConversions / treatmentVisitors;
  const absoluteLift = treatmentRate - controlRate;
  const relativeLiftPercent = controlRate > 0 ? (absoluteLift / controlRate) * 100 : 0;

  // Pooled standard error for two-proportion Z-test under H0: p1 = p2
  const pooledRate = (controlConversions + treatmentConversions) / totalVisitors;
  const pooledVariance =
    pooledRate * (1 - pooledRate) * (1 / controlVisitors + 1 / treatmentVisitors);
  const pooledStdError = Math.sqrt(Math.max(0, pooledVariance));

  // Unpooled Wald standard error for Lift Confidence Interval
  const unpooledVariance =
    (controlRate * (1 - controlRate)) / controlVisitors +
    (treatmentRate * (1 - treatmentRate)) / treatmentVisitors;
  const unpooledStdError = Math.sqrt(Math.max(0, unpooledVariance));

  const zScore = pooledStdError > 0 ? absoluteLift / pooledStdError : 0;
  const pValue = clampNumber(2 * (1 - normalCdf(Math.abs(zScore))), 0, 1);
  const isStatisticallySignificant = pValue < alpha;

  const ciAbsLow = absoluteLift - zCritical * unpooledStdError;
  const ciAbsHigh = absoluteLift + zCritical * unpooledStdError;
  const ciRelativeLowPercent = controlRate > 0 ? (ciAbsLow / controlRate) * 100 : 0;
  const ciRelativeHighPercent = controlRate > 0 ? (ciAbsHigh / controlRate) * 100 : 0;

  // Pearson Chi-Square Sample Ratio Mismatch (SRM) Test (df = 1)
  // For df=1, chi2_1 = Z^2, so p_srm = 2 * (1 - Phi(sqrt(chi2)))
  const expectedControl = totalVisitors * (1 - expectedTreatmentRatio);
  const expectedTreatment = totalVisitors * expectedTreatmentRatio;
  const srmChiSquare =
    Math.pow(controlVisitors - expectedControl, 2) / expectedControl +
    Math.pow(treatmentVisitors - expectedTreatment, 2) / expectedTreatment;
  const srmPValue = clampNumber(2 * (1 - normalCdf(Math.sqrt(Math.max(0, srmChiSquare)))), 0, 1);
  const srmStatus: SrmStatus = srmPValue < 0.001 ? 'SRM_ALERT' : 'SRM_PASS';
  const observedTreatmentRatio = treatmentVisitors / totalVisitors;

  // Observed two-sided statistical power approximation
  const absZ = Math.abs(zScore);
  const observedPower =
    1 - normalCdf(zCritical - absZ) + normalCdf(-zCritical - absZ);

  let verdict: ExperimentVerdict;
  let verdictLabel: string;
  let verdictDetail: string;

  if (srmStatus === 'SRM_ALERT') {
    verdict = 'INVESTIGATE_SRM';
    verdictLabel = 'Investigate SRM';
    verdictDetail = `Sample Ratio Mismatch detected (χ²=${roundTo(srmChiSquare, 2)}, p_srm=${formatPValue(srmPValue)} < 0.001). Traffic split (${roundTo((1 - observedTreatmentRatio) * 100, 1)}% / ${roundTo(observedTreatmentRatio * 100, 1)}%) invalidates Z-test p-value — audit router/bot filters before shipping.`;
  } else if (isStatisticallySignificant && absoluteLift > 0) {
    verdict = 'SHIP';
    verdictLabel = 'Ship Treatment';
    verdictDetail = `Statistically significant +${roundTo(relativeLiftPercent, 2)}% relative lift at ${confidenceLevel}% confidence (p=${formatPValue(pValue)} < α=${alpha}) with healthy 50/50 SRM balance. Safe to promote canary rollout.`;
  } else if (isStatisticallySignificant && absoluteLift < 0) {
    verdict = 'HOLD';
    verdictLabel = 'Hold · Regression';
    verdictDetail = `Statistically significant negative regression (${roundTo(relativeLiftPercent, 2)}%, p=${formatPValue(pValue)} < α=${alpha}). Do not ship — trigger kill-switch or iterate on treatment.`;
  } else {
    verdict = 'HOLD';
    verdictLabel = 'Hold · Collect Data';
    verdictDetail = `Inconclusive result at ${confidenceLevel}% confidence (p=${formatPValue(pValue)} >= α=${alpha}; CI [${roundTo(ciRelativeLowPercent, 1)}%, ${roundTo(ciRelativeHighPercent, 1)}%] crosses 0%). Continue running until sufficient power.`;
  }

  return {
    controlVisitors,
    controlConversions,
    treatmentVisitors,
    treatmentConversions,
    totalVisitors,
    confidenceLevel,
    alpha,
    zCritical: roundTo(zCritical, 4),
    controlRate: roundTo(controlRate, 6),
    treatmentRate: roundTo(treatmentRate, 6),
    controlRatePercent: roundTo(controlRate * 100, 2),
    treatmentRatePercent: roundTo(treatmentRate * 100, 2),
    absoluteLift: roundTo(absoluteLift, 6),
    absoluteLiftPctPts: roundTo(absoluteLift * 100, 2),
    relativeLiftPercent: roundTo(relativeLiftPercent, 2),
    pooledStdError: roundTo(pooledStdError, 6),
    unpooledStdError: roundTo(unpooledStdError, 6),
    zScore: roundTo(zScore, 4),
    pValue: roundTo(pValue, 6),
    isStatisticallySignificant,
    ciAbsLowPctPts: roundTo(ciAbsLow * 100, 2),
    ciAbsHighPctPts: roundTo(ciAbsHigh * 100, 2),
    ciRelativeLowPercent: roundTo(ciRelativeLowPercent, 2),
    ciRelativeHighPercent: roundTo(ciRelativeHighPercent, 2),
    expectedTreatmentRatio: roundTo(expectedTreatmentRatio, 4),
    observedTreatmentRatio: roundTo(observedTreatmentRatio, 4),
    srmChiSquare: roundTo(srmChiSquare, 3),
    srmPValue: roundTo(srmPValue, 6),
    srmStatus,
    observedPowerPercent: roundTo(clampNumber(observedPower * 100, 0, 100), 1),
    verdict,
    verdictLabel,
    verdictDetail,
  };
}

/**
 * Generates smooth Gaussian sampling distribution coordinates for the Relative Lift % Bell Curve SVG.
 */
export function buildLiftBellCurve(
  result: AbExperimentResult,
  samples = 81
): {
  minLift: number;
  maxLift: number;
  seRelativePercent: number;
  points: BellCurvePoint[];
} {
  const seRel =
    result.controlRate > 0 && result.unpooledStdError > 0
      ? (result.unpooledStdError / result.controlRate) * 100
      : 5;
  const safeSe = Math.max(0.5, seRel);
  const mean = result.relativeLiftPercent;

  // Ensure both the full ±3.6σ curve AND the 0% null-effect vertical line stay cleanly in view
  const rawMin = Math.min(mean - 3.6 * safeSe, -1.2 * safeSe, -4);
  const rawMax = Math.max(mean + 3.6 * safeSe, 1.2 * safeSe, 4);
  const span = Math.max(8, rawMax - rawMin);
  const stepCount = Math.max(25, samples);
  const points: BellCurvePoint[] = [];

  for (let i = 0; i < stepCount; i++) {
    const liftPercent = rawMin + (i / (stepCount - 1)) * span;
    const z = (liftPercent - mean) / safeSe;
    points.push({
      liftPercent: roundTo(liftPercent, 3),
      density: normalPdf(z),
    });
  }

  return {
    minLift: roundTo(rawMin, 2),
    maxLift: roundTo(rawMax, 2),
    seRelativePercent: roundTo(safeSe, 3),
    points,
  };
}

export function formatPValue(p: number): string {
  if (p < 0.0001) return '< 0.0001';
  if (p < 0.01) return p.toFixed(4);
  return p.toFixed(3);
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}
