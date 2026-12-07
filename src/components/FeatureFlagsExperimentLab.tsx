import React, { startTransition, useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { OrganizationProfile } from '../data/seedData';
import {
  AB_EXPERIMENT_PRESETS,
  type AbExperimentInput,
  type ConfidenceLevel,
  DEFAULT_RING_BY_ORG,
  type FeatureFlagConfig,
  TENANT_RINGS,
  type TenantRing,
  buildInitialFeatureFlags,
  buildLiftBellCurve,
  evaluateAbExperiment,
  evaluateCanaryBucket,
  formatPValue,
  getTenantRingLabel,
  mutateFeatureFlag,
} from '../engines/featureFlagsEngine';
import {
  type PolicyEvaluation,
  type RbacRole,
  canPerform,
  formatHttp403GuardMessage,
  getRoleDisplayLabel,
} from '../engines/rbacEngine';
import type { Translations } from '../i18n/translations';
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  FlagExperimentIcon,
  FlaskBeakerIcon,
  LockIcon,
  PowerOffIcon,
  RefreshIcon,
} from './Icons';

export interface FeatureFlagsExperimentLabProps {
  t: Translations;
  org: OrganizationProfile;
  role: RbacRole;
  persistedFlags: FeatureFlagConfig[] | null;
  onFlagsStateChange: (nextFlags: FeatureFlagConfig[]) => void;
  onLogFlagAudit: (action: string, target: string, detail: string) => void;
  onRbacDenied: (evaluation: PolicyEvaluation, target: string) => void;
}

const QUICK_ROLLOUT_STEPS = [0, 10, 25, 50, 100] as const;

const SAMPLE_TENANT_IDS = [
  'org-acme',
  'org-nordic',
  'org-pacific',
  'tenant-stripe-eu-01',
] as const;

function getReasonLabel(reason: string): string {
  switch (reason) {
    case 'KILL_SWITCH_ACTIVE':
      return 'Kill-Switch Active (0%)';
    case 'RING_EXCLUDED':
      return 'Excluded by Tenant Ring';
    case 'ROLLOUT_ZERO':
      return 'Rollout at 0%';
    case 'ROLLOUT_FULL':
      return 'Full 100% GA Rollout';
    case 'CANARY_MATCH':
      return 'FNV-1a Hash < Canary %';
    case 'CANARY_HOLDOUT':
    default:
      return 'FNV-1a Hash >= Canary %';
  }
}

export const FeatureFlagsExperimentLab: React.FC<FeatureFlagsExperimentLabProps> = ({
  t,
  org,
  role,
  persistedFlags,
  onFlagsStateChange,
  onLogFlagAudit,
  onRbacDenied,
}) => {
  const [flags, setFlags] = useState<FeatureFlagConfig[]>(
    () => persistedFlags ?? buildInitialFeatureFlags()
  );
  const [selectedFlagKey, setSelectedFlagKey] = useState<string>('redis-lua-voucher-engine');
  const [testTenantId, setTestTenantId] = useState<string>(org.id);
  const [testTenantRing, setTestTenantRing] = useState<TenantRing>(
    DEFAULT_RING_BY_ORG[org.id] ?? 'enterprise_ga'
  );
  const [localDeniedMessage, setLocalDeniedMessage] = useState<string | null>(null);

  // A/B Experiment Statistical Lab state (default: Winner Ship preset)
  const [activePresetId, setActivePresetId] = useState<string>('winner_ship');
  const [experimentInput, setExperimentInput] = useState<AbExperimentInput>(
    AB_EXPERIMENT_PRESETS[0].input
  );

  // Sync test tenant defaults when switching organization in Sidebar
  useEffect(() => {
    setTestTenantId(org.id);
    setTestTenantRing(DEFAULT_RING_BY_ORG[org.id] ?? 'enterprise_ga');
  }, [org.id]);

  // Clear local 403 banner when elevated back to Admin/Owner
  const canManageFlags = canPerform(role, 'flag:manage');
  useEffect(() => {
    if (canManageFlags) {
      setLocalDeniedMessage(null);
    }
  }, [canManageFlags]);

  const activeFlag = useMemo(
    () => flags.find((f) => f.key === selectedFlagKey) ?? flags[0],
    [flags, selectedFlagKey]
  );

  const canaryEval = useMemo(
    () =>
      evaluateCanaryBucket({
        flagKey: activeFlag.key,
        tenantId: testTenantId,
        tenantRing: testTenantRing,
        targetRing: activeFlag.targetRing,
        rolloutPercent: activeFlag.rolloutPercent,
        killed: activeFlag.killed,
      }),
    [
      activeFlag.key,
      activeFlag.targetRing,
      activeFlag.rolloutPercent,
      activeFlag.killed,
      testTenantId,
      testTenantRing,
    ]
  );

  const deferredExperimentInput = useDeferredValue(experimentInput);

  const experimentResult = useMemo(
    () => evaluateAbExperiment(deferredExperimentInput),
    [deferredExperimentInput]
  );

  const bellCurve = useMemo(
    () => buildLiftBellCurve(experimentResult, 91),
    [experimentResult]
  );

  const activeFlagCount = useMemo(
    () => flags.filter((f) => !f.killed && f.rolloutPercent > 0).length,
    [flags]
  );
  const killedFlagCount = useMemo(
    () => flags.filter((f) => f.killed).length,
    [flags]
  );

  const applyFlagMutation = (
    flagKey: string,
    mutation: {
      rolloutPercent?: number;
      targetRing?: TenantRing;
      triggerKillSwitch?: boolean;
      restoreFromKillSwitch?: boolean;
    },
    auditAction: string,
    buildDetail: (prev: FeatureFlagConfig, next: FeatureFlagConfig) => string
  ) => {
    const prevFlag = flags.find((f) => f.key === flagKey);
    const res = mutateFeatureFlag(flags, {
      flagKey,
      role,
      orgId: org.id,
      ...mutation,
    });

    if (!res.ok) {
      const target = `flag:${flagKey}`;
      setLocalDeniedMessage(formatHttp403GuardMessage(res.policy, target));
      onRbacDenied(res.policy, target);
      return;
    }

    setLocalDeniedMessage(null);
    setFlags(res.flags);
    onFlagsStateChange(res.flags);

    if (prevFlag && res.updatedFlag) {
      onLogFlagAudit(auditAction, flagKey, buildDetail(prevFlag, res.updatedFlag));
    }
  };

  const handleSelectPreset = (presetId: string) => {
    const match = AB_EXPERIMENT_PRESETS.find((p) => p.id === presetId);
    if (!match) return;
    startTransition(() => {
      setActivePresetId(match.id);
      setExperimentInput({ ...match.input });
    });
  };

  const handleExperimentFieldChange = (
    field: 'controlVisitors' | 'controlConversions' | 'treatmentVisitors' | 'treatmentConversions',
    rawValue: string
  ) => {
    const parsed = Math.max(0, Math.floor(Number(rawValue) || 0));
    setActivePresetId('custom');
    setExperimentInput((prev) => {
      const next = { ...prev, [field]: field.endsWith('Visitors') ? Math.max(1, parsed) : parsed };
      if (next.controlConversions > next.controlVisitors) {
        next.controlConversions = next.controlVisitors;
      }
      if (next.treatmentConversions > next.treatmentVisitors) {
        next.treatmentConversions = next.treatmentVisitors;
      }
      return next;
    });
  };

  const handleConfidenceChange = (level: ConfidenceLevel) => {
    setExperimentInput((prev) => ({ ...prev, confidenceLevel: level }));
  };

  // --- SVG Bell Curve Geometry ---
  const svgW = 720;
  const svgH = 285;
  const padL = 44;
  const padR = 28;
  const padT = 34;
  const padB = 64;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const baselineY = padT + plotH;

  const minLift = bellCurve.minLift;
  const maxLift = bellCurve.maxLift;
  const liftSpan = Math.max(1, maxLift - minLift);
  const peakDensity = Math.max(0.01, ...bellCurve.points.map((p) => p.density));

  const xForLift = (lift: number) =>
    padL + Math.max(0, Math.min(1, (lift - minLift) / liftSpan)) * plotW;
  const yForDensity = (density: number) =>
    baselineY - (Math.max(0, density) / (peakDensity * 1.12)) * plotH;

  const curveLinePath = useMemo(() => {
    if (bellCurve.points.length === 0) return '';
    return bellCurve.points
      .map(
        (pt, idx) =>
          `${idx === 0 ? 'M' : 'L'}${xForLift(pt.liftPercent).toFixed(1)},${yForDensity(pt.density).toFixed(1)}`
      )
      .join(' ');
  }, [bellCurve.points, minLift, liftSpan, peakDensity]);

  const buildAreaPath = (lo: number, hi: number): string => {
    const clippedLo = Math.max(minLift, lo);
    const clippedHi = Math.min(maxLift, hi);
    if (clippedHi <= clippedLo) return '';
    const subset = bellCurve.points.filter(
      (pt) => pt.liftPercent >= clippedLo && pt.liftPercent <= clippedHi
    );
    if (subset.length < 2) return '';
    const firstX = xForLift(subset[0].liftPercent);
    const lastX = xForLift(subset[subset.length - 1].liftPercent);
    const topPath = subset
      .map(
        (pt, idx) =>
          `${idx === 0 ? 'M' : 'L'}${xForLift(pt.liftPercent).toFixed(1)},${yForDensity(pt.density).toFixed(1)}`
      )
      .join(' ');
    return `${topPath} L${lastX.toFixed(1)},${baselineY.toFixed(1)} L${firstX.toFixed(1)},${baselineY.toFixed(1)} Z`;
  };

  const fullAreaPath = useMemo(() => buildAreaPath(minLift, maxLift), [bellCurve.points, minLift, maxLift]);
  const ciAreaPath = useMemo(
    () => buildAreaPath(experimentResult.ciRelativeLowPercent, experimentResult.ciRelativeHighPercent),
    [bellCurve.points, experimentResult.ciRelativeLowPercent, experimentResult.ciRelativeHighPercent]
  );
  const leftTailPath = useMemo(
    () => buildAreaPath(minLift, experimentResult.ciRelativeLowPercent),
    [bellCurve.points, minLift, experimentResult.ciRelativeLowPercent]
  );
  const rightTailPath = useMemo(
    () => buildAreaPath(experimentResult.ciRelativeHighPercent, maxLift),
    [bellCurve.points, maxLift, experimentResult.ciRelativeHighPercent]
  );

  const xTicks = useMemo(() => {
    const rawStep = liftSpan / 6;
    const niceSteps = [1, 2, 5, 10, 15, 20, 25, 50];
    const step = niceSteps.find((s) => s >= rawStep) ?? Math.ceil(rawStep / 10) * 10;
    const start = Math.ceil(minLift / step) * step;
    const ticks: number[] = [];
    for (let v = start; v <= maxLift + 0.001; v += step) {
      ticks.push(Math.round(v * 10) / 10);
    }
    if (!ticks.includes(0) && minLift <= 0 && maxLift >= 0) {
      ticks.push(0);
      ticks.sort((a, b) => a - b);
    }
    return ticks;
  }, [minLift, maxLift, liftSpan]);

  const verdictTone =
    experimentResult.verdict === 'SHIP'
      ? { bg: 'var(--emerald-bg)', fg: 'var(--emerald-fg)', border: 'var(--emerald-border)' }
      : experimentResult.verdict === 'INVESTIGATE_SRM'
        ? { bg: 'var(--danger-bg)', fg: 'var(--danger-fg)', border: 'var(--danger-border)' }
        : { bg: 'var(--amber-bg)', fg: 'var(--amber-fg)', border: 'var(--amber-border)' };

  const maxConvRate = Math.max(
    1,
    experimentResult.controlRatePercent,
    experimentResult.treatmentRatePercent
  );
  const controlSplitPct = Number(((1 - experimentResult.observedTreatmentRatio) * 100).toFixed(1));
  const treatmentSplitPct = Number((experimentResult.observedTreatmentRatio * 100).toFixed(1));

  return (
    <div className="space-y-5" data-testid="feature-flags-lab">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-semibold tracking-tight">{t.flags.title}</h1>
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold"
              style={{
                backgroundColor: 'var(--brand-tint)',
                color: 'var(--brand-primary)',
                border: '1px solid var(--brand-border)',
              }}
            >
              <FlagExperimentIcon className="w-3 h-3" />
              v4.0 · FNV-1a + Z-Test + SRM
            </span>
          </div>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
            {t.flags.subtitle}
          </p>
        </div>

        <div
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-mono shrink-0 self-start sm:self-auto"
          style={{
            backgroundColor: canManageFlags ? 'var(--emerald-bg)' : 'var(--amber-bg)',
            color: canManageFlags ? 'var(--emerald-fg)' : 'var(--amber-fg)',
            border: `1px solid ${canManageFlags ? 'var(--emerald-border)' : 'var(--amber-border)'}`,
          }}
        >
          {canManageFlags ? (
            <CheckCircleIcon className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <LockIcon className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>
            {getRoleDisplayLabel(role)} · {canManageFlags ? 'flag:manage ALLOWED' : 'Read-Only (403 Guard)'}
          </span>
        </div>
      </div>

      {/* Inline HTTP 403 RBAC Denied Banner (triggered on blocked mutation / kill-switch) */}
      {localDeniedMessage && (
        <div
          data-testid="flags-rbac-denied-banner"
          role="alert"
          className="rounded-xl px-4 py-3 flex items-start justify-between gap-3 text-xs font-medium"
          style={{
            backgroundColor: 'var(--danger-bg)',
            color: 'var(--danger-fg)',
            border: '1px solid var(--danger-border)',
          }}
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangleIcon className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <div className="font-semibold">403 RBAC Denied — Feature Flag Mutation Blocked</div>
              <div className="font-mono text-[11px] break-words opacity-90">{localDeniedMessage}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLocalDeniedMessage(null)}
            className="text-[11px] font-mono underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          className="surface-card rounded-xl p-3.5"
          style={{ borderTop: '3px solid var(--brand-primary)' }}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
            Canary Flags Live
          </div>
          <div className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums">
            {activeFlagCount} / {flags.length}
          </div>
          <div className="mt-0.5 text-[11px] font-mono" style={{ color: killedFlagCount > 0 ? 'var(--danger-fg)' : 'var(--emerald-fg)' }}>
            {killedFlagCount > 0 ? `${killedFlagCount} Kill-Switch active` : 'All kill-switches armed'}
          </div>
        </div>

        <div
          className="surface-card rounded-xl p-3.5"
          style={{
            borderTop: `3px solid ${
              canaryEval.assignment === 'TREATMENT' ? 'var(--emerald-fg)' : 'var(--border-strong)'
            }`,
          }}
        >
          <div
            className="text-[11px] font-semibold uppercase tracking-wider truncate"
            style={{ color: 'var(--ink-muted)' }}
            title={`FNV-1a Bucket (${canaryEval.tenantId})`}
          >
            FNV-1a Bucket ({canaryEval.tenantId})
          </div>
          <div
            className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums"
            style={{
              color:
                canaryEval.assignment === 'TREATMENT'
                  ? 'var(--emerald-fg)'
                  : canaryEval.killed
                    ? 'var(--danger-fg)'
                    : 'var(--ink-primary)',
            }}
          >
            {canaryEval.assignment}
          </div>
          <div className="mt-0.5 text-[11px] font-mono tabular-nums" style={{ color: 'var(--ink-secondary)' }}>
            Hash {canaryEval.hashPercent.toFixed(2)}% vs {canaryEval.rolloutPercent}% cap
          </div>
        </div>

        <div
          className="surface-card rounded-xl p-3.5"
          style={{
            borderTop: `3px solid ${
              experimentResult.relativeLiftPercent > 0 ? 'var(--emerald-fg)' : 'var(--danger-fg)'
            }`,
          }}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
            A/B Relative Lift
          </div>
          <div
            data-testid="ab-relative-lift"
            className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums"
            style={{
              color:
                experimentResult.verdict === 'SHIP'
                  ? 'var(--emerald-fg)'
                  : experimentResult.verdict === 'INVESTIGATE_SRM'
                    ? 'var(--danger-fg)'
                    : 'var(--amber-fg)',
            }}
          >
            {experimentResult.relativeLiftPercent >= 0 ? '+' : ''}
            {experimentResult.relativeLiftPercent.toFixed(2)}%
          </div>
          <div
            data-testid="ab-p-value"
            className="mt-0.5 text-[11px] font-mono tabular-nums"
            style={{ color: 'var(--ink-secondary)' }}
          >
            p = {formatPValue(experimentResult.pValue)} · z = {experimentResult.zScore.toFixed(2)}
          </div>
        </div>

        <div
          className="surface-card rounded-xl p-3.5"
          style={{ borderTop: `3px solid ${verdictTone.fg}` }}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
            Decision &amp; SRM Gate
          </div>
          <div
            data-testid="ab-verdict-badge"
            className="mt-1 text-base sm:text-lg font-bold font-mono truncate"
            style={{ color: verdictTone.fg }}
          >
            {experimentResult.verdictLabel}
          </div>
          <div className="mt-0.5 text-[11px] font-mono" style={{ color: experimentResult.srmStatus === 'SRM_ALERT' ? 'var(--danger-fg)' : 'var(--emerald-fg)' }}>
            {experimentResult.srmStatus} · χ²={experimentResult.srmChiSquare.toFixed(2)}
          </div>
        </div>
      </div>

      {/* SECTION 1: MULTI-TENANT CANARY ROLLOUT CONSOLE + DETERMINISTIC FNV-1A TESTER */}
      <section className="space-y-3" aria-label="Multi-Tenant Feature Flag Canary Console">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-semibold tracking-tight">
              {t.flags.canarySectionTitle}
            </h2>
            <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              {t.flags.canarySectionSubtitle}
            </p>
          </div>
          <span className="text-[11px] font-mono" style={{ color: 'var(--brand-primary)' }}>
            POST /api/v1/flags/&#123;key&#125;/kill-switch
          </span>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left 8 cols: 4 Enterprise Feature Flag Cards */}
          <div className="xl:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {flags.map((flag) => {
              const isSelected = flag.key === activeFlag.key;
              return (
                <div
                  key={flag.key}
                  data-testid={`flag-card-${flag.key}`}
                  onClick={() => setSelectedFlagKey(flag.key)}
                  className="surface-card rounded-xl p-4 space-y-3 transition-all cursor-pointer"
                  style={{
                    borderColor: flag.killed
                      ? 'var(--danger-border)'
                      : isSelected
                        ? 'var(--brand-primary)'
                        : 'var(--border-hairline)',
                    boxShadow: isSelected ? '0 0 0 1px var(--brand-primary)' : undefined,
                  }}
                >
                  {/* Flag Title + Status Pill */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <code
                          className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded break-all"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--brand-primary)',
                          }}
                        >
                          {flag.key}
                        </code>
                        <span
                          className="text-[10px] font-mono px-1.5 py-0.5 rounded"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--ink-muted)',
                          }}
                        >
                          {flag.ownerTeam}
                        </span>
                      </div>
                      <h3 className="text-xs sm:text-sm font-semibold mt-1.5 leading-snug">
                        {flag.name}
                      </h3>
                    </div>

                    <span
                      data-testid={`flag-rollout-badge-${flag.key}`}
                      className="px-2 py-0.5 rounded-full text-[10.5px] font-mono font-bold tabular-nums shrink-0"
                      style={{
                        backgroundColor: flag.killed
                          ? 'var(--danger-bg)'
                          : flag.rolloutPercent > 0
                            ? 'var(--emerald-bg)'
                            : 'var(--bg-subtle)',
                        color: flag.killed
                          ? 'var(--danger-fg)'
                          : flag.rolloutPercent > 0
                            ? 'var(--emerald-fg)'
                            : 'var(--ink-muted)',
                        border: `1px solid ${
                          flag.killed
                            ? 'var(--danger-border)'
                            : flag.rolloutPercent > 0
                              ? 'var(--emerald-border)'
                              : 'var(--border-hairline)'
                        }`,
                      }}
                    >
                      {flag.killed ? 'KILLED · 0%' : `${flag.rolloutPercent}%`}
                    </span>
                  </div>

                  <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                    {flag.description}
                  </p>

                  {/* Tenant Ring Targeting Selector */}
                  <div className="space-y-1" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className="font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                        Tenant Ring Gate
                      </span>
                      <span className="font-mono" style={{ color: 'var(--ink-secondary)' }}>
                        {getTenantRingLabel(flag.targetRing)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {TENANT_RINGS.map((ring) => {
                        const ringActive = flag.targetRing === ring.id;
                        return (
                          <button
                            key={ring.id}
                            type="button"
                            data-testid={`flag-ring-${flag.key}-${ring.id}`}
                            onClick={() =>
                              applyFlagMutation(
                                flag.key,
                                { targetRing: ring.id },
                                'flag.ring_updated',
                                (prev, next) =>
                                  `Changed target ring on "${next.key}" from ${getTenantRingLabel(prev.targetRing)} to ${getTenantRingLabel(next.targetRing)}.`
                              )
                            }
                            className="px-1.5 py-1 rounded-md text-[10.5px] font-medium transition-colors cursor-pointer truncate"
                            style={{
                              backgroundColor: ringActive ? 'var(--brand-tint)' : 'var(--bg-subtle)',
                              color: ringActive ? 'var(--brand-primary)' : 'var(--ink-secondary)',
                              border: `1px solid ${
                                ringActive ? 'var(--brand-border)' : 'var(--border-hairline)'
                              }`,
                            }}
                          >
                            {ring.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Canary Rollout Slider (0% - 100%) */}
                  <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor={`slider-${flag.key}`} className="font-medium">
                        Canary Traffic Allocation
                      </label>
                      <span className="font-mono font-semibold tabular-nums">
                        {flag.rolloutPercent}%
                      </span>
                    </div>
                    <input
                      id={`slider-${flag.key}`}
                      data-testid={`flag-slider-${flag.key}`}
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={flag.rolloutPercent}
                      onChange={(e) => {
                        const nextPct = Number(e.target.value);
                        applyFlagMutation(
                          flag.key,
                          { rolloutPercent: nextPct },
                          'flag.rollout_updated',
                          (prev, next) =>
                            `Adjusted canary rollout on "${next.key}" from ${prev.rolloutPercent}% to ${next.rolloutPercent}% (${getTenantRingLabel(next.targetRing)}).`
                        );
                      }}
                      className="w-full accent-[#4F46E5] cursor-pointer"
                    />
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1 flex-wrap">
                        {QUICK_ROLLOUT_STEPS.map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() =>
                              applyFlagMutation(
                                flag.key,
                                { rolloutPercent: pct },
                                'flag.rollout_updated',
                                (prev, next) =>
                                  `Set canary rollout on "${next.key}" from ${prev.rolloutPercent}% to ${next.rolloutPercent}%.`
                              )
                            }
                            className="px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums cursor-pointer"
                            style={{
                              backgroundColor:
                                flag.rolloutPercent === pct && !flag.killed
                                  ? 'var(--brand-primary)'
                                  : 'var(--bg-subtle)',
                              color:
                                flag.rolloutPercent === pct && !flag.killed
                                  ? '#FFFFFF'
                                  : 'var(--ink-muted)',
                            }}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>

                      {/* 1-Click Instant Kill-Switch / Restore */}
                      {flag.killed ? (
                        <button
                          type="button"
                          data-testid={`flag-killswitch-${flag.key}`}
                          onClick={() =>
                            applyFlagMutation(
                              flag.key,
                              { restoreFromKillSwitch: true },
                              'flag.kill_switch_restored',
                              (_, next) =>
                                `Restored feature flag "${next.key}" from Kill-Switch to ${next.rolloutPercent}% canary rollout.`
                            )
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0 ${
                            !canManageFlags ? 'opacity-65 ring-1 ring-amber-400/60' : ''
                          }`}
                          style={{
                            backgroundColor: 'var(--emerald-bg)',
                            color: 'var(--emerald-fg)',
                            border: '1px solid var(--emerald-border)',
                          }}
                        >
                          {!canManageFlags ? (
                            <LockIcon className="w-3 h-3" />
                          ) : (
                            <RefreshIcon className="w-3 h-3" />
                          )}
                          <span>
                            {t.flags.restoreFlagBtn} ({flag.lastActiveRolloutPercent}%)
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid={`flag-killswitch-${flag.key}`}
                          onClick={() =>
                            applyFlagMutation(
                              flag.key,
                              { triggerKillSwitch: true },
                              'flag.kill_switch_activated',
                              (prev, next) =>
                                `Instant Kill-Switch triggered on "${next.key}": dropped canary rollout from ${prev.rolloutPercent}% to 0% immediately.`
                            )
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0 ${
                            !canManageFlags ? 'opacity-65 ring-1 ring-amber-400/60' : ''
                          }`}
                          style={{
                            backgroundColor: 'var(--danger-bg)',
                            color: 'var(--danger-fg)',
                            border: '1px solid var(--danger-border)',
                          }}
                        >
                          {!canManageFlags ? (
                            <LockIcon className="w-3 h-3" />
                          ) : (
                            <PowerOffIcon className="w-3 h-3" />
                          )}
                          <span>{t.flags.killSwitchBtn}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right 4 cols: Deterministic FNV-1a Bucket Hash Tester */}
          <div
            data-testid="fnv1a-tester-card"
            className="xl:col-span-4 surface-card rounded-xl p-4 space-y-4"
          >
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--brand-primary)' }}>
                {t.flags.bucketTesterTitle}
              </h3>
              <p className="text-[11.5px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                {t.flags.bucketTesterSubtitle}
              </p>
            </div>

            {/* Target Flag Picker */}
            <div className="space-y-1">
              <label
                htmlFor="fnv1a-flag-select"
                className="block text-[10.5px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--ink-muted)' }}
              >
                Feature Flag Key
              </label>
              <select
                id="fnv1a-flag-select"
                data-testid="fnv1a-flag-select"
                value={activeFlag.key}
                onChange={(e) => setSelectedFlagKey(e.target.value)}
                className="w-full rounded-lg px-2.5 py-2 text-xs font-mono outline-none cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--ink-primary)',
                }}
              >
                {flags.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.key} ({f.killed ? 'KILLED' : `${f.rolloutPercent}%`})
                  </option>
                ))}
              </select>
            </div>

            {/* Tenant ID Input + Quick Chips */}
            <div className="space-y-1.5">
              <label
                htmlFor="fnv1a-tenant-input"
                className="block text-[10.5px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--ink-muted)' }}
              >
                {t.flags.tenantIdLabel}
              </label>
              <input
                id="fnv1a-tenant-input"
                data-testid="fnv1a-tenant-input"
                type="text"
                value={testTenantId}
                onChange={(e) => setTestTenantId(e.target.value)}
                placeholder="e.g. org-acme or tenant-stripe-eu-01"
                className="w-full rounded-lg px-3 py-2 text-xs font-mono outline-none"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--ink-primary)',
                }}
              />
              <div className="flex flex-wrap gap-1">
                {SAMPLE_TENANT_IDS.map((sampleId) => (
                  <button
                    key={sampleId}
                    type="button"
                    onClick={() => {
                      setTestTenantId(sampleId);
                      if (DEFAULT_RING_BY_ORG[sampleId]) {
                        setTestTenantRing(DEFAULT_RING_BY_ORG[sampleId]);
                      }
                    }}
                    className="px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer"
                    style={{
                      backgroundColor:
                        testTenantId === sampleId ? 'var(--brand-tint)' : 'var(--bg-subtle)',
                      color:
                        testTenantId === sampleId ? 'var(--brand-primary)' : 'var(--ink-muted)',
                      border: `1px solid ${
                        testTenantId === sampleId ? 'var(--brand-border)' : 'var(--border-hairline)'
                      }`,
                    }}
                  >
                    {sampleId}
                  </button>
                ))}
              </div>
            </div>

            {/* Simulated Tenant Ring */}
            <div className="space-y-1">
              <label
                htmlFor="fnv1a-ring-select"
                className="block text-[10.5px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--ink-muted)' }}
              >
                {t.flags.tenantRingLabel}
              </label>
              <select
                id="fnv1a-ring-select"
                data-testid="fnv1a-ring-select"
                value={testTenantRing}
                onChange={(e) => setTestTenantRing(e.target.value as TenantRing)}
                className="w-full rounded-lg px-2.5 py-2 text-xs outline-none cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--ink-primary)',
                }}
              >
                {TENANT_RINGS.map((ring) => (
                  <option key={ring.id} value={ring.id}>
                    {ring.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Live Deterministic Verdict Box */}
            <div
              className="rounded-xl p-3.5 space-y-3"
              style={{
                backgroundColor:
                  canaryEval.assignment === 'TREATMENT'
                    ? 'var(--emerald-bg)'
                    : canaryEval.killed
                      ? 'var(--danger-bg)'
                      : 'var(--bg-subtle)',
                border: `1px solid ${
                  canaryEval.assignment === 'TREATMENT'
                    ? 'var(--emerald-border)'
                    : canaryEval.killed
                      ? 'var(--danger-border)'
                      : 'var(--border-strong)'
                }`,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  Evaluated Variant
                </span>
                <span
                  data-testid="fnv1a-assignment-badge"
                  className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold"
                  style={{
                    backgroundColor:
                      canaryEval.assignment === 'TREATMENT'
                        ? 'var(--emerald-fg)'
                        : canaryEval.killed
                          ? 'var(--danger-fg)'
                          : 'var(--ink-secondary)',
                    color: '#FFFFFF',
                  }}
                >
                  {canaryEval.assignment}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                <div>
                  <div className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                    Hash Percentile
                  </div>
                  <div data-testid="fnv1a-hash-percent" className="font-bold text-sm tabular-nums">
                    {canaryEval.hashPercent.toFixed(2)}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                    FNV-1a 32-bit Hex
                  </div>
                  <div className="font-semibold text-xs tabular-nums">
                    0x{canaryEval.fnv1aHashHex}
                  </div>
                </div>
              </div>

              {/* Visual 0%..100% Canary Threshold Bar */}
              <div className="space-y-1">
                <div className="flex justify-between text-[10px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                  <span>0%</span>
                  <span>Canary Cap: {canaryEval.rolloutPercent}%</span>
                  <span>100%</span>
                </div>
                <div
                  className="relative h-3 rounded-full overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  {/* Active Rollout Fill */}
                  <div
                    className="h-full transition-all"
                    style={{
                      width: `${canaryEval.killed ? 0 : canaryEval.rolloutPercent}%`,
                      backgroundColor: 'var(--brand-primary)',
                      opacity: 0.35,
                    }}
                  />
                  {/* Tenant Hash Pin */}
                  <div
                    className="absolute top-0 bottom-0 w-1"
                    style={{
                      left: `calc(${Math.min(99, canaryEval.hashPercent)}% - 2px)`,
                      backgroundColor:
                        canaryEval.assignment === 'TREATMENT'
                          ? 'var(--emerald-fg)'
                          : 'var(--danger-fg)',
                    }}
                    title={`Tenant hash position: ${canaryEval.hashPercent.toFixed(2)}%`}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-[10.5px] font-mono pt-1" style={{ borderTop: '1px solid var(--border-hairline)' }}>
                <span style={{ color: 'var(--ink-muted)' }}>Decision Reason</span>
                <span data-testid="fnv1a-reason-badge" className="font-semibold">
                  {getReasonLabel(canaryEval.reason)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: A/B EXPERIMENT TWO-PROPORTION Z-TEST & SRM DETECTOR */}
      <section className="space-y-3 pt-2" aria-label="A/B Experiment Statistical Significance Lab">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <FlaskBeakerIcon className="w-4 h-4 shrink-0" />
              <h2 className="text-sm sm:text-base font-semibold tracking-tight">
                {t.flags.abSectionTitle}
              </h2>
            </div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
              {t.flags.abSectionSubtitle}
            </p>
          </div>
          <span className="text-[11px] font-mono" style={{ color: 'var(--brand-primary)' }}>
            POST /api/v1/experiments/evaluate
          </span>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left 4 cols: Presets + Control/Treatment Inputs + Confidence + SRM Card */}
          <div className="xl:col-span-4 space-y-4">
            <div className="surface-card rounded-xl p-4 space-y-4">
              {/* 3 Calibrated Presets */}
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  {t.flags.presetsLabel}
                </div>
                <div className="space-y-1.5">
                  {AB_EXPERIMENT_PRESETS.map((preset) => {
                    const selected = activePresetId === preset.id;
                    const tagColor =
                      preset.id === 'winner_ship'
                        ? { bg: 'var(--emerald-bg)', fg: 'var(--emerald-fg)' }
                        : preset.id === 'srm_bug'
                          ? { bg: 'var(--danger-bg)', fg: 'var(--danger-fg)' }
                          : { bg: 'var(--amber-bg)', fg: 'var(--amber-fg)' };
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`ab-preset-${preset.id}`}
                        onClick={() => handleSelectPreset(preset.id)}
                        className="w-full px-3 py-2 rounded-lg text-left transition-colors cursor-pointer"
                        style={{
                          backgroundColor: selected ? 'var(--brand-tint)' : 'var(--bg-subtle)',
                          border: `1px solid ${selected ? 'var(--brand-primary)' : 'var(--border-hairline)'}`,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-xs font-semibold truncate"
                            style={{ color: selected ? 'var(--brand-primary)' : 'var(--ink-primary)' }}
                          >
                            {preset.label}
                          </span>
                          <span
                            className="px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold shrink-0"
                            style={{ backgroundColor: tagColor.bg, color: tagColor.fg }}
                          >
                            {preset.shortTag}
                          </span>
                        </div>
                        <p className="text-[10.5px] mt-0.5 leading-snug" style={{ color: 'var(--ink-muted)' }}>
                          {preset.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Control & Treatment Numeric Inputs */}
              <div className="grid grid-cols-2 gap-3 pt-2" style={{ borderTop: '1px solid var(--border-hairline)' }}>
                {/* Control */}
                <div className="space-y-2 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold truncate">Control (A)</span>
                    <span className="text-[10.5px] font-mono tabular-nums shrink-0" style={{ color: 'var(--ink-muted)' }}>
                      {experimentResult.controlRatePercent.toFixed(2)}%
                    </span>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="ab-control-visitors" className="block text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                      {t.flags.visitorsLabel}
                    </label>
                    <input
                      id="ab-control-visitors"
                      data-testid="ab-control-visitors"
                      type="number"
                      min={1}
                      max={10000000}
                      value={experimentInput.controlVisitors}
                      onChange={(e) => handleExperimentFieldChange('controlVisitors', e.target.value)}
                      className="w-full rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums outline-none"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--ink-primary)',
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="ab-control-conversions" className="block text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                      {t.flags.conversionsLabel}
                    </label>
                    <input
                      id="ab-control-conversions"
                      data-testid="ab-control-conversions"
                      type="number"
                      min={0}
                      max={experimentInput.controlVisitors}
                      value={experimentInput.controlConversions}
                      onChange={(e) => handleExperimentFieldChange('controlConversions', e.target.value)}
                      className="w-full rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums outline-none"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--ink-primary)',
                      }}
                    />
                  </div>
                </div>

                {/* Treatment */}
                <div className="space-y-2 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold truncate" style={{ color: 'var(--brand-primary)' }}>
                      Treatment (B)
                    </span>
                    <span className="text-[10.5px] font-mono tabular-nums shrink-0" style={{ color: 'var(--brand-primary)' }}>
                      {experimentResult.treatmentRatePercent.toFixed(2)}%
                    </span>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="ab-treatment-visitors" className="block text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                      {t.flags.visitorsLabel}
                    </label>
                    <input
                      id="ab-treatment-visitors"
                      data-testid="ab-treatment-visitors"
                      type="number"
                      min={1}
                      max={10000000}
                      value={experimentInput.treatmentVisitors}
                      onChange={(e) => handleExperimentFieldChange('treatmentVisitors', e.target.value)}
                      className="w-full rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums outline-none"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--ink-primary)',
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="ab-treatment-conversions" className="block text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                      {t.flags.conversionsLabel}
                    </label>
                    <input
                      id="ab-treatment-conversions"
                      data-testid="ab-treatment-conversions"
                      type="number"
                      min={0}
                      max={experimentInput.treatmentVisitors}
                      value={experimentInput.treatmentConversions}
                      onChange={(e) => handleExperimentFieldChange('treatmentConversions', e.target.value)}
                      className="w-full rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums outline-none"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--ink-primary)',
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Target Confidence Level (90% / 95% / 99%) */}
              <div className="space-y-1.5 pt-2" style={{ borderTop: '1px solid var(--border-hairline)' }}>
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                    {t.flags.confidenceLabel}
                  </span>
                  <span className="font-mono" style={{ color: 'var(--ink-secondary)' }}>
                    α = {experimentResult.alpha} · z* = {experimentResult.zCritical.toFixed(2)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {([90, 95, 99] as const).map((lvl) => {
                    const active = experimentInput.confidenceLevel === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        data-testid={`ab-confidence-${lvl}`}
                        onClick={() => handleConfidenceChange(lvl)}
                        className="py-1.5 rounded-lg text-xs font-mono font-semibold cursor-pointer transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--brand-primary)' : 'var(--bg-subtle)',
                          color: active ? '#FFFFFF' : 'var(--ink-secondary)',
                          border: `1px solid ${active ? 'var(--brand-primary)' : 'var(--border-hairline)'}`,
                        }}
                      >
                        {lvl}%
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Pearson Chi-Square SRM Health Card */}
            <div
              className="surface-card rounded-xl p-4 space-y-2.5"
              style={{
                borderColor:
                  experimentResult.srmStatus === 'SRM_ALERT'
                    ? 'var(--danger-border)'
                    : 'var(--emerald-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  {t.flags.srmCheckTitle}
                </h3>
                <span
                  data-testid="ab-srm-status"
                  className="px-2 py-0.5 rounded-full text-[10.5px] font-mono font-bold"
                  style={{
                    backgroundColor:
                      experimentResult.srmStatus === 'SRM_ALERT'
                        ? 'var(--danger-bg)'
                        : 'var(--emerald-bg)',
                    color:
                      experimentResult.srmStatus === 'SRM_ALERT'
                        ? 'var(--danger-fg)'
                        : 'var(--emerald-fg)',
                  }}
                >
                  {experimentResult.srmStatus}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                <div className="surface-subtle rounded-lg p-2">
                  <div className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                    Chi-Square (df=1)
                  </div>
                  <div className="font-bold tabular-nums mt-0.5">
                    {experimentResult.srmChiSquare.toFixed(3)}
                  </div>
                </div>
                <div className="surface-subtle rounded-lg p-2">
                  <div className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                    p_srm (gate 0.001)
                  </div>
                  <div
                    className="font-bold tabular-nums mt-0.5"
                    style={{
                      color:
                        experimentResult.srmStatus === 'SRM_ALERT'
                          ? 'var(--danger-fg)'
                          : 'var(--emerald-fg)',
                    }}
                  >
                    {formatPValue(experimentResult.srmPValue)}
                  </div>
                </div>
              </div>

              {/* Traffic Split Balance Bar */}
              <div className="space-y-1">
                <div className="flex justify-between text-[10.5px] font-mono tabular-nums">
                  <span>Control {controlSplitPct}%</span>
                  <span style={{ color: 'var(--ink-muted)' }}>Expected 50/50</span>
                  <span>Treatment {treatmentSplitPct}%</span>
                </div>
                <div className="relative h-2.5 rounded-full overflow-hidden flex" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  <div
                    style={{
                      width: `${controlSplitPct}%`,
                      backgroundColor:
                        experimentResult.srmStatus === 'SRM_ALERT'
                          ? 'var(--danger-fg)'
                          : 'var(--ink-muted)',
                    }}
                  />
                  <div
                    style={{
                      width: `${treatmentSplitPct}%`,
                      backgroundColor:
                        experimentResult.srmStatus === 'SRM_ALERT'
                          ? 'var(--amber-fg)'
                          : 'var(--brand-primary)',
                    }}
                  />
                  {/* Exact 50% center tick */}
                  <div
                    className="absolute top-0 bottom-0 w-0.5"
                    style={{ left: '50%', backgroundColor: '#FFFFFF' }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Right 8 cols: Verdict Banner + Bell Curve SVG + Variant Bars + .NET Parity JSON */}
          <div className="xl:col-span-8 space-y-4">
            {/* Decision Verdict Banner */}
            <div
              data-testid="ab-verdict-banner"
              className="rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              style={{
                backgroundColor: verdictTone.bg,
                border: `1px solid ${verdictTone.border}`,
                color: verdictTone.fg,
              }}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                {experimentResult.verdict === 'SHIP' ? (
                  <CheckCircleIcon className="w-5 h-5 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangleIcon className="w-5 h-5 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold">{experimentResult.verdictLabel}</span>
                    <span
                      className="px-2 py-0.5 rounded font-mono text-[10.5px] font-bold"
                      style={{ backgroundColor: verdictTone.fg, color: '#FFFFFF' }}
                    >
                      {experimentResult.verdict}
                    </span>
                  </div>
                  <p className="text-xs mt-1 leading-relaxed opacity-95">
                    {experimentResult.verdictDetail}
                  </p>
                </div>
              </div>
              <div className="shrink-0 text-left sm:text-right font-mono">
                <div className="text-[10px] uppercase opacity-80">
                  {experimentResult.confidenceLevel}% CI (Relative Lift)
                </div>
                <div data-testid="ab-ci-range" className="text-sm font-bold tabular-nums">
                  [{experimentResult.ciRelativeLowPercent >= 0 ? '+' : ''}
                  {experimentResult.ciRelativeLowPercent.toFixed(1)}%,{' '}
                  {experimentResult.ciRelativeHighPercent >= 0 ? '+' : ''}
                  {experimentResult.ciRelativeHighPercent.toFixed(1)}%]
                </div>
                <div className="text-[10.5px] opacity-85 tabular-nums">
                  Power: {experimentResult.observedPowerPercent.toFixed(1)}%
                </div>
              </div>
            </div>

            {/* SVG Normal Distribution Lift & Confidence-Interval Bell Curve */}
            <div className="surface-card rounded-xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">{t.flags.bellCurveTitle}</h3>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                    {t.flags.bellCurveSubtitle}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: verdictTone.fg, opacity: 0.45 }} />
                    {experimentResult.confidenceLevel}% CI Band
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: 'var(--amber-fg)', opacity: 0.55 }} />
                    Significance Tails (α)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 border-t-2 border-dashed" style={{ borderColor: 'var(--ink-secondary)' }} />
                    0% Null (H0)
                  </span>
                </div>
              </div>

              <div className="w-full">
                <svg
                  data-testid="ab-bell-curve-svg"
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  className="w-full h-auto"
                  role="img"
                  aria-label="Normal distribution bell curve showing relative lift, confidence interval, and zero-effect line"
                >
                  {/* Horizontal subtle grid lines */}
                  {[0.25, 0.5, 0.75, 1].map((frac) => {
                    const y = baselineY - frac * plotH;
                    return (
                      <line
                        key={frac}
                        x1={padL}
                        y1={y}
                        x2={svgW - padR}
                        y2={y}
                        stroke="var(--border-hairline)"
                        strokeDasharray="3 3"
                      />
                    );
                  })}

                  {/* Full Gaussian Soft Fill */}
                  {fullAreaPath && (
                    <path d={fullAreaPath} fill="var(--brand-tint)" fillOpacity={0.55} />
                  )}

                  {/* Shaded Confidence Interval Region */}
                  {ciAreaPath && (
                    <path d={ciAreaPath} fill={verdictTone.fg} fillOpacity={0.22} />
                  )}

                  {/* Shaded Two-Tailed Significance Regions */}
                  {leftTailPath && (
                    <path d={leftTailPath} fill="var(--amber-fg)" fillOpacity={0.42} />
                  )}
                  {rightTailPath && (
                    <path d={rightTailPath} fill="var(--amber-fg)" fillOpacity={0.42} />
                  )}

                  {/* Gaussian Curve Stroke */}
                  {curveLinePath && (
                    <path
                      d={curveLinePath}
                      fill="none"
                      stroke={verdictTone.fg}
                      strokeWidth="2.4"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* Baseline Axis */}
                  <line
                    x1={padL}
                    y1={baselineY}
                    x2={svgW - padR}
                    y2={baselineY}
                    stroke="var(--border-strong)"
                    strokeWidth="1.2"
                  />

                  {/* Zero-Effect (0% Null H0) Vertical Dashed Line */}
                  {(() => {
                    const zeroX = xForLift(0);
                    return (
                      <g>
                        <line
                          x1={zeroX}
                          y1={padT - 6}
                          x2={zeroX}
                          y2={baselineY}
                          stroke="var(--ink-secondary)"
                          strokeWidth="1.6"
                          strokeDasharray="5 3"
                        />
                        <line
                          x1={zeroX}
                          y1={baselineY + 24}
                          x2={zeroX}
                          y2={baselineY + 44}
                          stroke="var(--ink-secondary)"
                          strokeWidth="1.2"
                          strokeDasharray="3 2"
                          opacity="0.7"
                        />
                        <rect
                          x={Math.max(padL, Math.min(svgW - padR - 74, zeroX - 37))}
                          y={8}
                          width="74"
                          height="16"
                          rx="4"
                          fill="var(--bg-subtle)"
                          stroke="var(--border-strong)"
                        />
                        <text
                          x={Math.max(padL + 37, Math.min(svgW - padR - 37, zeroX))}
                          y={19.5}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="700"
                          fontFamily="var(--font-mono)"
                          fill="var(--ink-primary)"
                        >
                          0% Null H0
                        </text>
                      </g>
                    );
                  })()}

                  {/* Observed Relative Lift Vertical Marker */}
                  {(() => {
                    const obsX = xForLift(experimentResult.relativeLiftPercent);
                    const obsLabel = `${experimentResult.relativeLiftPercent >= 0 ? '+' : ''}${experimentResult.relativeLiftPercent.toFixed(1)}%`;
                    const boxW = 54;
                    const boxX = Math.max(padL, Math.min(svgW - padR - boxW, obsX - boxW / 2));
                    return (
                      <g>
                        <line
                          x1={obsX}
                          y1={padT + 14}
                          x2={obsX}
                          y2={baselineY}
                          stroke={verdictTone.fg}
                          strokeWidth="2"
                        />
                        <rect
                          x={boxX}
                          y={padT}
                          width={boxW}
                          height="16"
                          rx="4"
                          fill={verdictTone.fg}
                        />
                        <text
                          x={boxX + boxW / 2}
                          y={padT + 11.5}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="700"
                          fontFamily="var(--font-mono)"
                          fill="#FFFFFF"
                        >
                          {obsLabel}
                        </text>
                      </g>
                    );
                  })()}

                  {/* Confidence Interval Whisker Bar Beneath Baseline */}
                  {(() => {
                    const ciLoX = xForLift(experimentResult.ciRelativeLowPercent);
                    const ciHiX = xForLift(experimentResult.ciRelativeHighPercent);
                    const meanX = xForLift(experimentResult.relativeLiftPercent);
                    const barY = baselineY + 34;
                    return (
                      <g>
                        <line
                          x1={ciLoX}
                          y1={barY}
                          x2={ciHiX}
                          y2={barY}
                          stroke={verdictTone.fg}
                          strokeWidth="3"
                          strokeLinecap="round"
                        />
                        <line
                          x1={ciLoX}
                          y1={barY - 5}
                          x2={ciLoX}
                          y2={barY + 5}
                          stroke={verdictTone.fg}
                          strokeWidth="2"
                        />
                        <line
                          x1={ciHiX}
                          y1={barY - 5}
                          x2={ciHiX}
                          y2={barY + 5}
                          stroke={verdictTone.fg}
                          strokeWidth="2"
                        />
                        <circle
                          cx={meanX}
                          cy={barY}
                          r="4.2"
                          fill={verdictTone.fg}
                          stroke="var(--bg-surface)"
                          strokeWidth="1.5"
                        />
                        <text
                          x={padL + plotW / 2}
                          y={svgH - 7}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="600"
                          fontFamily="var(--font-mono)"
                          fill="var(--ink-secondary)"
                        >
                          {experimentResult.confidenceLevel}% Confidence Interval: [
                          {experimentResult.ciRelativeLowPercent >= 0 ? '+' : ''}
                          {experimentResult.ciRelativeLowPercent.toFixed(2)}%,{' '}
                          {experimentResult.ciRelativeHighPercent >= 0 ? '+' : ''}
                          {experimentResult.ciRelativeHighPercent.toFixed(2)}%] · SE ={' '}
                          {bellCurve.seRelativePercent.toFixed(2)}%
                        </text>
                      </g>
                    );
                  })()}

                  {/* X-Axis Lift Percentage Ticks */}
                  {xTicks.map((tick) => {
                    const tx = xForLift(tick);
                    return (
                      <g key={tick}>
                        <line
                          x1={tx}
                          y1={baselineY}
                          x2={tx}
                          y2={baselineY + 4}
                          stroke="var(--border-strong)"
                        />
                        <text
                          x={tx}
                          y={baselineY + 15}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontFamily="var(--font-mono)"
                          fill={tick === 0 ? 'var(--ink-primary)' : 'var(--ink-muted)'}
                          fontWeight={tick === 0 ? '700' : '400'}
                        >
                          {tick > 0 ? `+${tick}%` : `${tick}%`}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Variant Conversion Rate Comparison Bars */}
              <div className="pt-3 space-y-2.5" style={{ borderTop: '1px solid var(--border-hairline)' }}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold">{t.flags.variantComparisonTitle}</span>
                  <span className="font-mono text-[11px] tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                    Δ Abs: {experimentResult.absoluteLiftPctPts >= 0 ? '+' : ''}
                    {experimentResult.absoluteLiftPctPts.toFixed(2)} pp · N ={' '}
                    {experimentResult.totalVisitors.toLocaleString()}
                  </span>
                </div>

                {/* Control Bar */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono tabular-nums">
                    <span className="font-medium">Control (A)</span>
                    <span>
                      <strong>{experimentResult.controlRatePercent.toFixed(2)}%</strong> (
                      {experimentResult.controlConversions.toLocaleString()} /{' '}
                      {experimentResult.controlVisitors.toLocaleString()})
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, (experimentResult.controlRatePercent / (maxConvRate * 1.15)) * 100)}%`,
                        backgroundColor: 'var(--ink-muted)',
                      }}
                    />
                  </div>
                </div>

                {/* Treatment Bar */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-mono tabular-nums">
                    <span className="font-medium" style={{ color: 'var(--brand-primary)' }}>
                      Treatment (B)
                    </span>
                    <span style={{ color: verdictTone.fg }}>
                      <strong>{experimentResult.treatmentRatePercent.toFixed(2)}%</strong> (
                      {experimentResult.treatmentConversions.toLocaleString()} /{' '}
                      {experimentResult.treatmentVisitors.toLocaleString()})
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, (experimentResult.treatmentRatePercent / (maxConvRate * 1.15)) * 100)}%`,
                        backgroundColor: verdictTone.fg,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* .NET 10 Backend Parity Contract Preview */}
            <div className="surface-card rounded-xl p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  {t.flags.apiBridgeTitle}
                </h3>
                <span className="font-mono text-[11px]" style={{ color: 'var(--brand-primary)' }}>
                  POST /api/v1/experiments/evaluate
                </span>
              </div>
              <pre
                className="p-3 rounded-lg font-mono text-[11px] overflow-x-auto leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                {JSON.stringify(
                  {
                    request: {
                      controlVisitors: experimentResult.controlVisitors,
                      controlConversions: experimentResult.controlConversions,
                      treatmentVisitors: experimentResult.treatmentVisitors,
                      treatmentConversions: experimentResult.treatmentConversions,
                      confidenceLevel: experimentResult.confidenceLevel,
                      flagKey: activeFlag.key,
                      tenantId: canaryEval.tenantId,
                    },
                    response: {
                      relativeLiftPercent: experimentResult.relativeLiftPercent,
                      pValue: experimentResult.pValue,
                      ciRelativePercent: [
                        experimentResult.ciRelativeLowPercent,
                        experimentResult.ciRelativeHighPercent,
                      ],
                      srmStatus: experimentResult.srmStatus,
                      verdict: experimentResult.verdict,
                      canaryBucket: `${canaryEval.assignment} (FNV-1a ${canaryEval.hashPercent.toFixed(2)}%)`,
                    },
                  },
                  null,
                  2
                )}
              </pre>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default FeatureFlagsExperimentLab;
