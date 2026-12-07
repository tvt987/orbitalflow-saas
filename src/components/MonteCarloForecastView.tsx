import React, { startTransition, useDeferredValue, useMemo, useState } from 'react';
import type { OrganizationProfile } from '../data/seedData';
import {
  DEFAULT_FORECAST_BASELINES_BY_ORG,
  FALLBACK_HISTORICAL_THROUGHPUTS,
  computeRemainingBacklogPoints,
  runMonteCarloSprintForecast,
} from '../engines/monteCarloSprintEngine';
import type { SprintTask } from '../engines/sprintGanttEngine';
import type { Translations } from '../i18n/translations';
import { RefreshIcon, TrendingChartIcon } from './Icons';

interface MonteCarloForecastViewProps {
  t: Translations;
  org: OrganizationProfile;
  tasks: SprintTask[];
}

const SCENARIO_PRESETS = [
  { id: 'baseline', label: 'Baseline (0% / 0%)', scope: 0, capacity: 0 },
  { id: 'scope_surge', label: 'Q4 Scope Surge (+25% / 0%)', scope: 25, capacity: 0 },
  { id: 'holiday_dip', label: 'Holiday Dip (+10% / -15%)', scope: 10, capacity: -15 },
  { id: 'turbo_staff', label: 'Staffing Boost (+0% / +25%)', scope: 0, capacity: 25 },
] as const;

export const MonteCarloForecastView: React.FC<MonteCarloForecastViewProps> = ({
  t,
  org,
  tasks,
}) => {
  const baseline = DEFAULT_FORECAST_BASELINES_BY_ORG[org.id] ?? {
    historicalThroughputs: FALLBACK_HISTORICAL_THROUGHPUTS,
    queuedRoadmapPoints: 112,
    startDateIso: '2026-11-30',
    defaultSeed: 20261127,
  };

  const [scopeCreepPercent, setScopeCreepPercent] = useState<number>(0);
  const [teamCapacityPercent, setTeamCapacityPercent] = useState<number>(0);
  const [hoveredBinIdx, setHoveredBinIdx] = useState<number | null>(null);

  // Wave 19H: keep slider thumb/readout <16ms while deferring 500-run Monte Carlo histogram
  const deferredTasks = useDeferredValue(tasks);
  const deferredScopeCreep = useDeferredValue(scopeCreepPercent);
  const deferredTeamCapacity = useDeferredValue(teamCapacityPercent);

  const backlogSummary = useMemo(
    () => computeRemainingBacklogPoints(deferredTasks, baseline.queuedRoadmapPoints),
    [deferredTasks, baseline.queuedRoadmapPoints]
  );

  const forecast = useMemo(
    () =>
      runMonteCarloSprintForecast({
        remainingStoryPoints: backlogSummary.totalBacklogPoints,
        historicalThroughputs: baseline.historicalThroughputs,
        scopeCreepPercent: deferredScopeCreep,
        teamCapacityPercent: deferredTeamCapacity,
        iterations: 500,
        sprintLengthDays: 14,
        seed: baseline.defaultSeed,
        startDateIso: baseline.startDateIso,
      }),
    [
      backlogSummary.totalBacklogPoints,
      baseline.historicalThroughputs,
      baseline.defaultSeed,
      baseline.startDateIso,
      deferredScopeCreep,
      deferredTeamCapacity,
    ]
  );

  // SVG Histogram + Cumulative S-Curve Geometry
  const svgW = 760;
  const svgH = 310;
  const padL = 50;
  const padR = 52;
  const padT = 32;
  const padB = 46;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const bins = forecast.histogram;
  const maxBinProb = Math.max(
    15,
    ...bins.map((b) => b.probabilityPercent)
  );
  const yProbMax = Math.ceil(maxBinProb / 5) * 5;

  const binMin = bins.length > 0 ? bins[0].binStartSprints : 0;
  const binMax = bins.length > 0 ? bins[bins.length - 1].binEndSprints : 10;
  const sprintSpan = Math.max(0.5, binMax - binMin);

  const xForSprint = (sprints: number) =>
    padL + Math.max(0, Math.min(1, (sprints - binMin) / sprintSpan)) * plotW;
  const yForProb = (prob: number) =>
    padT + plotH - (Math.max(0, prob) / yProbMax) * plotH;
  const yForCum = (cum: number) =>
    padT + plotH - (Math.max(0, Math.min(100, cum)) / 100) * plotH;

  const sCurvePoints = useMemo(() => {
    if (bins.length === 0) return '';
    const pts: string[] = [`${xForSprint(binMin).toFixed(1)},${yForCum(0).toFixed(1)}`];
    for (const bin of bins) {
      pts.push(
        `${xForSprint(bin.binEndSprints).toFixed(1)},${yForCum(bin.cumulativeProbabilityPercent).toFixed(1)}`
      );
    }
    return pts.join(' ');
  }, [bins, binMin, sprintSpan, plotW, plotH]);

  const activeBin =
    hoveredBinIdx !== null && bins[hoveredBinIdx] ? bins[hoveredBinIdx] : null;

  const maxHistThroughput = Math.max(...baseline.historicalThroughputs, 1);

  return (
    <div className="space-y-5" data-testid="monte-carlo-view">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-semibold tracking-tight">
              {t.forecast.title}
            </h1>
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold"
              style={{
                backgroundColor: 'var(--brand-tint)',
                color: 'var(--brand-primary)',
                border: '1px solid var(--brand-border)',
              }}
            >
              <TrendingChartIcon className="w-3 h-3" />
              Mulberry32 · {forecast.iterations} runs
            </span>
          </div>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
            {t.forecast.subtitle}
          </p>
        </div>

        <button
          type="button"
          data-testid="btn-reset-forecast"
          onClick={() => {
            setScopeCreepPercent(0);
            setTeamCapacityPercent(0);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer shrink-0 self-start sm:self-auto"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--ink-primary)',
          }}
        >
          <RefreshIcon className="w-3.5 h-3.5" />
          {t.forecast.resetSliders}
        </button>
      </div>

      {/* Percentile KPI Cards (P50 / P85 / P95 / Effective Backlog) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          className="surface-card rounded-xl p-3.5"
          style={{ borderTop: '3px solid var(--emerald-fg)' }}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--emerald-fg)' }}>
              {t.forecast.p50Title}
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--emerald-bg)', color: 'var(--emerald-fg)' }}>
              50%
            </span>
          </div>
          <div
            data-testid="mc-p50-value"
            className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums"
          >
            {forecast.p50.sprints.toFixed(2)} {t.forecast.sprintsUnit}
          </div>
          <div
            data-testid="mc-p50-date"
            className="mt-0.5 text-xs font-mono tabular-nums"
            style={{ color: 'var(--ink-secondary)' }}
          >
            {forecast.p50.projectedDateLabel} ({forecast.p50.days}d)
          </div>
        </div>

        <div
          className="surface-card rounded-xl p-3.5"
          style={{ borderTop: '3px solid var(--brand-primary)' }}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--brand-primary)' }}>
              {t.forecast.p85Title}
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--brand-tint)', color: 'var(--brand-primary)' }}>
              85%
            </span>
          </div>
          <div
            data-testid="mc-p85-value"
            className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums"
            style={{ color: 'var(--brand-primary)' }}
          >
            {forecast.p85.sprints.toFixed(2)} {t.forecast.sprintsUnit}
          </div>
          <div
            data-testid="mc-p85-date"
            className="mt-0.5 text-xs font-mono tabular-nums"
            style={{ color: 'var(--ink-secondary)' }}
          >
            {forecast.p85.projectedDateLabel} ({forecast.p85.days}d)
          </div>
        </div>

        <div
          className="surface-card rounded-xl p-3.5"
          style={{ borderTop: '3px solid var(--amber-fg)' }}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--amber-fg)' }}>
              {t.forecast.p95Title}
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--amber-bg)', color: 'var(--amber-fg)' }}>
              95%
            </span>
          </div>
          <div
            data-testid="mc-p95-value"
            className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums"
            style={{ color: 'var(--amber-fg)' }}
          >
            {forecast.p95.sprints.toFixed(2)} {t.forecast.sprintsUnit}
          </div>
          <div
            data-testid="mc-p95-date"
            className="mt-0.5 text-xs font-mono tabular-nums"
            style={{ color: 'var(--ink-secondary)' }}
          >
            {forecast.p95.projectedDateLabel} ({forecast.p95.days}d)
          </div>
        </div>

        <div className="surface-card rounded-xl p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
            {t.forecast.effectiveBacklog}
          </div>
          <div
            data-testid="mc-effective-points"
            className="mt-1.5 text-lg sm:text-xl font-bold font-mono tabular-nums"
          >
            {forecast.effectiveStoryPoints} pts
          </div>
          <div className="mt-0.5 text-xs font-mono tabular-nums" style={{ color: 'var(--ink-secondary)' }}>
            {forecast.effectiveMeanVelocity.toFixed(1)} pts/sprint avg
          </div>
        </div>
      </div>

      {/* Main Split: Interactive Simulation Controls (Left) + SVG Histogram & S-Curve (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Interactive Sliders + Presets + Historical Throughput */}
        <div className="xl:col-span-4 space-y-4">
          <div className="surface-card rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                Simulation Parameters
              </h2>
              <span className="text-[10.5px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                {t.forecast.seedLabel}: #{forecast.seed}
              </span>
            </div>

            {/* Scope Creep Slider (+0% .. +40%) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="slider-scope-creep" className="font-medium">
                  {t.forecast.scopeCreepLabel}
                </label>
                <span
                  data-testid="scope-creep-readout"
                  className="font-mono font-bold tabular-nums px-2 py-0.5 rounded"
                  style={{
                    backgroundColor: scopeCreepPercent > 0 ? 'var(--amber-bg)' : 'var(--bg-subtle)',
                    color: scopeCreepPercent > 0 ? 'var(--amber-fg)' : 'var(--ink-primary)',
                  }}
                >
                  +{scopeCreepPercent}%
                </span>
              </div>
              <input
                id="slider-scope-creep"
                data-testid="slider-scope-creep"
                type="range"
                min={0}
                max={40}
                step={1}
                value={scopeCreepPercent}
                onChange={(e) => setScopeCreepPercent(Number(e.target.value))}
                className="w-full accent-[#4F46E5] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                <span>+0% (Locked)</span>
                <span>+20%</span>
                <span>+40% (Expansion)</span>
              </div>
            </div>

            {/* Team Capacity Slider (-20% .. +30%) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="slider-team-capacity" className="font-medium">
                  {t.forecast.teamCapacityLabel}
                </label>
                <span
                  data-testid="team-capacity-readout"
                  className="font-mono font-bold tabular-nums px-2 py-0.5 rounded"
                  style={{
                    backgroundColor:
                      teamCapacityPercent > 0
                        ? 'var(--emerald-bg)'
                        : teamCapacityPercent < 0
                          ? 'var(--danger-bg)'
                          : 'var(--bg-subtle)',
                    color:
                      teamCapacityPercent > 0
                        ? 'var(--emerald-fg)'
                        : teamCapacityPercent < 0
                          ? 'var(--danger-fg)'
                          : 'var(--ink-primary)',
                  }}
                >
                  {teamCapacityPercent > 0 ? `+${teamCapacityPercent}%` : `${teamCapacityPercent}%`}
                </span>
              </div>
              <input
                id="slider-team-capacity"
                data-testid="slider-team-capacity"
                type="range"
                min={-20}
                max={30}
                step={5}
                value={teamCapacityPercent}
                onChange={(e) => setTeamCapacityPercent(Number(e.target.value))}
                className="w-full accent-[#4F46E5] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                <span>-20% (Attrition)</span>
                <span>0%</span>
                <span>+30% (Scale-up)</span>
              </div>
            </div>

            {/* Quick Scenario Presets */}
            <div className="pt-2 space-y-1.5" style={{ borderTop: '1px solid var(--border-hairline)' }}>
              <div className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                Quick Scenarios
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {SCENARIO_PRESETS.map((preset) => {
                  const active =
                    scopeCreepPercent === preset.scope &&
                    teamCapacityPercent === preset.capacity;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`forecast-preset-${preset.id}`}
                      onClick={() => {
                        startTransition(() => {
                          setScopeCreepPercent(preset.scope);
                          setTeamCapacityPercent(preset.capacity);
                        });
                      }}
                      className="px-2 py-1.5 rounded-lg text-[11px] font-medium text-left transition-colors cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--brand-tint)' : 'var(--bg-subtle)',
                        color: active ? 'var(--brand-primary)' : 'var(--ink-secondary)',
                        border: `1px solid ${active ? 'var(--brand-border)' : 'var(--border-hairline)'}`,
                      }}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Backlog Linkage Breakdown */}
            <div
              className="rounded-lg p-3 space-y-1 text-xs"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <div className="flex justify-between">
                <span style={{ color: 'var(--ink-muted)' }}>Active Board Open Points</span>
                <span className="font-mono font-semibold tabular-nums">
                  {backlogSummary.boardRemainingPoints} pts
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--ink-muted)' }}>Queued Q4 Roadmap Epics</span>
                <span className="font-mono font-semibold tabular-nums">
                  +{baseline.queuedRoadmapPoints} pts
                </span>
              </div>
              <div
                className="flex justify-between pt-1 font-semibold"
                style={{ borderTop: '1px solid var(--border-hairline)' }}
              >
                <span>{t.forecast.remainingBacklog}</span>
                <span className="font-mono tabular-nums">{backlogSummary.totalBacklogPoints} pts</span>
              </div>
              <p className="text-[10.5px] pt-1" style={{ color: 'var(--ink-muted)' }}>
                {t.forecast.boardSyncNote}
              </p>
            </div>
          </div>

          {/* Historical Throughput Sparkbar */}
          <div className="surface-card rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                {t.forecast.historicalTitle}
              </h2>
              <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--brand-primary)' }}>
                μ={forecast.meanVelocityPerSprint} · σ={forecast.velocityStdDev}
              </span>
            </div>
            <div className="grid grid-cols-10 gap-1.5 items-end h-20 pt-2">
              {baseline.historicalThroughputs.map((pts, idx) => {
                const heightPct = Math.max(18, Math.round((pts / maxHistThroughput) * 100));
                return (
                  <div key={idx} className="flex flex-col items-center gap-1 h-full justify-end">
                    <span className="text-[9.5px] font-mono tabular-nums" style={{ color: 'var(--ink-muted)' }}>
                      {pts}
                    </span>
                    <div
                      className="w-full rounded-t"
                      style={{
                        height: `${heightPct}%`,
                        backgroundColor: 'var(--brand-primary)',
                        opacity: 0.72 + (idx / baseline.historicalThroughputs.length) * 0.28,
                      }}
                      title={`Sprint S-${baseline.historicalThroughputs.length - idx}: ${pts} story points`}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Interactive SVG Probability Distribution Histogram + Cumulative S-Curve */}
        <div className="xl:col-span-8 space-y-4">
          <div className="surface-card rounded-xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">{t.forecast.histogramTitle}</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                  {t.forecast.histogramSubtitle}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: 'var(--emerald-fg)' }} />
                  P50 Median
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: 'var(--brand-primary)' }} />
                  P85 Commit
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: 'var(--amber-fg)' }} />
                  P95 SLA Safe
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 rounded" style={{ backgroundColor: '#0EA5E9' }} />
                  S-Curve
                </span>
              </div>
            </div>

            {/* Interactive Hover Readout Strip */}
            <div
              className="rounded-lg px-3 py-2 text-xs font-mono flex flex-wrap items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              {activeBin ? (
                <>
                  <span>
                    Bucket <strong>{activeBin.label} sprints</strong> ·{' '}
                    <strong>{activeBin.count}/500</strong> runs ({activeBin.probabilityPercent}%)
                  </span>
                  <span style={{ color: 'var(--brand-primary)' }}>
                    Cumulative Confidence: <strong>{activeBin.cumulativeProbabilityPercent}%</strong> · Target{' '}
                    {activeBin.projectedDateIso}
                  </span>
                </>
              ) : (
                <>
                  <span style={{ color: 'var(--ink-secondary)' }}>
                    Range: {forecast.minSprints.toFixed(2)}–{forecast.maxSprints.toFixed(2)} sprints ({org.name})
                  </span>
                  <span style={{ color: 'var(--ink-muted)' }}>
                    Hover any bar to inspect exact bin frequency & cumulative probability
                  </span>
                </>
              )}
            </div>

            {/* Responsive SVG Histogram + S-Curve */}
            <div className="w-full overflow-x-auto">
              <svg
                data-testid="monte-carlo-svg"
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="w-full h-auto min-w-[560px]"
                role="img"
                aria-label="Monte Carlo 500-run sprint delivery histogram and cumulative probability S-curve"
              >
                {/* Horizontal Grid Lines */}
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const y = padT + plotH * (1 - frac);
                  const probTick = Math.round(yProbMax * frac);
                  const cumTick = Math.round(100 * frac);
                  return (
                    <g key={frac}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={svgW - padR}
                        y2={y}
                        stroke="var(--border-hairline)"
                        strokeDasharray={frac === 0 ? undefined : '3 3'}
                      />
                      <text
                        x={padL - 8}
                        y={y + 3.5}
                        textAnchor="end"
                        fontSize="10"
                        fontFamily="var(--font-mono)"
                        fill="var(--ink-muted)"
                      >
                        {probTick}%
                      </text>
                      <text
                        x={svgW - padR + 8}
                        y={y + 3.5}
                        textAnchor="start"
                        fontSize="10"
                        fontFamily="var(--font-mono)"
                        fill="#0EA5E9"
                      >
                        {cumTick}%
                      </text>
                    </g>
                  );
                })}

                {/* Axis Titles */}
                <text
                  x={padL}
                  y={16}
                  fontSize="10"
                  fontWeight="600"
                  fill="var(--ink-muted)"
                >
                  {t.forecast.probabilityAxis}
                </text>
                <text
                  x={svgW - padR}
                  y={16}
                  textAnchor="end"
                  fontSize="10"
                  fontWeight="600"
                  fill="#0EA5E9"
                >
                  {t.forecast.cumulativeAxis}
                </text>

                {/* Histogram Bars */}
                {bins.map((bin, idx) => {
                  const x1 = xForSprint(bin.binStartSprints);
                  const x2 = xForSprint(bin.binEndSprints);
                  const barW = Math.max(6, x2 - x1 - 4);
                  const barX = x1 + 2;
                  const barY = yForProb(bin.probabilityPercent);
                  const barH = Math.max(1, padT + plotH - barY);
                  const midSprints = (bin.binStartSprints + bin.binEndSprints) / 2;

                  const fillColor =
                    midSprints <= forecast.p50.sprints
                      ? 'var(--emerald-fg)'
                      : midSprints <= forecast.p85.sprints
                        ? 'var(--brand-primary)'
                        : midSprints <= forecast.p95.sprints
                          ? 'var(--amber-fg)'
                          : 'var(--danger-fg)';

                  const isHovered = hoveredBinIdx === idx;
                  return (
                    <g
                      key={bin.label}
                      onMouseEnter={() => setHoveredBinIdx(idx)}
                      onMouseLeave={() => setHoveredBinIdx(null)}
                      style={{ cursor: 'pointer' }}
                    >
                      <rect
                        x={barX}
                        y={barY}
                        width={barW}
                        height={barH}
                        rx="3"
                        fill={fillColor}
                        fillOpacity={isHovered ? 0.95 : 0.72}
                      />
                      {(bins.length <= 12 || idx % 2 === 0) && (
                        <text
                          x={barX + barW / 2}
                          y={svgH - 22}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontFamily="var(--font-mono)"
                          fill="var(--ink-muted)"
                        >
                          {bin.binStartSprints.toFixed(1)}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Cumulative Probability S-Curve */}
                <polyline
                  data-testid="mc-scurve-line"
                  fill="none"
                  stroke="#0EA5E9"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  points={sCurvePoints}
                />
                {bins.map((bin, idx) => (
                  <circle
                    key={`pt-${idx}`}
                    cx={xForSprint(bin.binEndSprints)}
                    cy={yForCum(bin.cumulativeProbabilityPercent)}
                    r={hoveredBinIdx === idx ? 4.5 : 2.8}
                    fill="#0EA5E9"
                    stroke="var(--bg-surface)"
                    strokeWidth="1.5"
                  />
                ))}

                {/* P50 / P85 / P95 Vertical Reference Markers */}
                {[
                  { tag: 'P50', sprints: forecast.p50.sprints, color: 'var(--emerald-fg)', yOff: 0 },
                  { tag: 'P85', sprints: forecast.p85.sprints, color: 'var(--brand-primary)', yOff: 14 },
                  { tag: 'P95', sprints: forecast.p95.sprints, color: 'var(--amber-fg)', yOff: 28 },
                ].map((marker) => {
                  const mx = xForSprint(marker.sprints);
                  return (
                    <g key={marker.tag}>
                      <line
                        x1={mx}
                        y1={padT}
                        x2={mx}
                        y2={padT + plotH}
                        stroke={marker.color}
                        strokeWidth="1.8"
                        strokeDasharray="4 3"
                      />
                      <rect
                        x={Math.min(svgW - padR - 46, Math.max(padL, mx - 20))}
                        y={padT + marker.yOff}
                        width="40"
                        height="14"
                        rx="4"
                        fill={marker.color}
                      />
                      <text
                        x={Math.min(svgW - padR - 26, Math.max(padL + 20, mx))}
                        y={padT + marker.yOff + 10.5}
                        textAnchor="middle"
                        fontSize="9.5"
                        fontWeight="700"
                        fontFamily="var(--font-mono)"
                        fill="#FFFFFF"
                      >
                        {marker.tag}
                      </text>
                    </g>
                  );
                })}

                {/* X-Axis Caption */}
                <text
                  x={padL + plotW / 2}
                  y={svgH - 6}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="600"
                  fill="var(--ink-secondary)"
                >
                  Completion Timeline (2-Week Sprints from {forecast.startDateIso})
                </text>
              </svg>
            </div>
          </div>

          {/* .NET 10 Deterministic API Parity Box */}
          <div className="surface-card rounded-xl p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                {t.forecast.apiBridgeTitle}
              </h3>
              <span className="font-mono text-[11px]" style={{ color: 'var(--brand-primary)' }}>
                POST /api/v1/sprints/forecast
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
                    remainingStoryPoints: forecast.remainingStoryPoints,
                    scopeCreepPercent: forecast.scopeCreepPercent,
                    teamCapacityPercent: forecast.teamCapacityPercent,
                    iterations: forecast.iterations,
                    seed: forecast.seed,
                    startDateIso: forecast.startDateIso,
                  },
                  percentiles: {
                    p50: `${forecast.p50.sprints} sprints (${forecast.p50.projectedDateIso})`,
                    p85: `${forecast.p85.sprints} sprints (${forecast.p85.projectedDateIso})`,
                    p95: `${forecast.p95.sprints} sprints (${forecast.p95.projectedDateIso})`,
                  },
                },
                null,
                2
              )}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MonteCarloForecastView;
