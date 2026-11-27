/**
 * Deterministic Monte Carlo Sprint Delivery Forecasting Engine
 *
 * Uses a seeded Mulberry32 PRNG (bit-for-bit aligned with the .NET 10 backend
 * MonteCarloForecastEngine) to execute 500 empirical throughput simulations,
 * computing probability histograms, cumulative S-curves, and P50 / P85 / P95
 * completion sprint dates under interactive Scope Creep and Team Capacity scenarios.
 */

import type { SprintTask } from './sprintGanttEngine';

export interface MonteCarloForecastInput {
  remainingStoryPoints: number;
  historicalThroughputs: readonly number[];
  /** Scope expansion percentage: 0 .. +40 (engine supports 0 .. +100) */
  scopeCreepPercent?: number;
  /** Team capacity adjustment percentage: -20 .. +30 (engine supports -50 .. +100) */
  teamCapacityPercent?: number;
  /** Number of Monte Carlo runs (default 500) */
  iterations?: number;
  /** Days per sprint cycle (default 14) */
  sprintLengthDays?: number;
  /** Deterministic uint32 PRNG seed */
  seed?: number;
  /** Forecast baseline start date in YYYY-MM-DD (UTC) */
  startDateIso?: string;
}

export interface MonteCarloPercentileOutcome {
  percentile: 50 | 85 | 95;
  sprints: number;
  days: number;
  projectedDateIso: string;
  projectedDateLabel: string;
}

export interface MonteCarloHistogramBin {
  binStartSprints: number;
  binEndSprints: number;
  label: string;
  count: number;
  probabilityPercent: number;
  cumulativeProbabilityPercent: number;
  projectedDateIso: string;
}

export interface MonteCarloForecastResult {
  seed: number;
  iterations: number;
  sprintLengthDays: number;
  startDateIso: string;
  remainingStoryPoints: number;
  effectiveStoryPoints: number;
  scopeCreepPercent: number;
  teamCapacityPercent: number;
  meanVelocityPerSprint: number;
  effectiveMeanVelocity: number;
  velocityStdDev: number;
  minSprints: number;
  maxSprints: number;
  p50: MonteCarloPercentileOutcome;
  p85: MonteCarloPercentileOutcome;
  p95: MonteCarloPercentileOutcome;
  histogram: MonteCarloHistogramBin[];
  /** Raw sorted sprint completion durations across all runs */
  sortedSprints: number[];
}

export interface OrgForecastBaseline {
  historicalThroughputs: readonly number[];
  queuedRoadmapPoints: number;
  startDateIso: string;
  defaultSeed: number;
}

export const DEFAULT_FORECAST_BASELINES_BY_ORG: Record<string, OrgForecastBaseline> = {
  'org-acme': {
    historicalThroughputs: [21, 24, 27, 23, 29, 25, 31, 22, 26, 28],
    queuedRoadmapPoints: 112,
    startDateIso: '2026-11-30',
    defaultSeed: 20261127,
  },
  'org-nordic': {
    historicalThroughputs: [18, 22, 25, 20, 27, 23, 19, 26, 24, 21],
    queuedRoadmapPoints: 96,
    startDateIso: '2026-11-30',
    defaultSeed: 20261201,
  },
  'org-pacific': {
    historicalThroughputs: [24, 28, 30, 25, 33, 27, 29, 23, 31, 26],
    queuedRoadmapPoints: 128,
    startDateIso: '2026-11-30',
    defaultSeed: 20261207,
  },
};

export const FALLBACK_HISTORICAL_THROUGHPUTS: readonly number[] = [
  22, 25, 28, 24, 30, 26, 21, 29,
];

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

/**
 * Seeded Mulberry32 PRNG — exact uint32 math aligned with C# MonteCarloForecastEngine.
 */
export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function addDaysUtcIso(baseDateIso: string, addDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(baseDateIso.trim());
  const year = match ? parseInt(match[1], 10) : 2026;
  const month = match ? parseInt(match[2], 10) - 1 : 10;
  const day = match ? parseInt(match[3], 10) : 30;
  const epoch = Date.UTC(year, month, day + Math.max(0, Math.round(addDays)));
  const d = new Date(epoch);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

export function formatUtcDateLabel(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const year = parseInt(match[1], 10);
  const monthIdx = Math.max(0, Math.min(11, parseInt(match[2], 10) - 1));
  const day = parseInt(match[3], 10);
  return `${SHORT_MONTHS[monthIdx]} ${day}, ${year}`;
}

export function computeRemainingBacklogPoints(
  tasks: readonly SprintTask[],
  queuedRoadmapPoints = 0
): { boardRemainingPoints: number; boardCompletedPoints: number; totalBacklogPoints: number } {
  let boardRemainingPoints = 0;
  let boardCompletedPoints = 0;
  for (const task of tasks) {
    if (task.status === 'done') {
      boardCompletedPoints += Math.max(0, task.storyPoints);
    } else {
      boardRemainingPoints += Math.max(0, task.storyPoints);
    }
  }
  const extra = Math.max(0, Math.round(queuedRoadmapPoints));
  return {
    boardRemainingPoints,
    boardCompletedPoints,
    totalBacklogPoints: Math.max(1, boardRemainingPoints + extra),
  };
}

function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function pickPercentileValue(sorted: readonly number[], percentile: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1)
  );
  return sorted[index];
}

export function runMonteCarloSprintForecast(
  input: MonteCarloForecastInput
): MonteCarloForecastResult {
  const seed = (input.seed ?? 20261127) >>> 0;
  const iterations = Math.max(50, Math.min(5000, Math.round(input.iterations ?? 500)));
  const sprintLengthDays = Math.max(5, Math.min(30, Math.round(input.sprintLengthDays ?? 14)));
  const startDateIso = input.startDateIso ?? '2026-11-30';

  const remainingStoryPoints = Math.max(1, Math.round(input.remainingStoryPoints));
  const scopeCreepPercent = Math.max(0, Math.min(100, input.scopeCreepPercent ?? 0));
  const teamCapacityPercent = Math.max(-50, Math.min(100, input.teamCapacityPercent ?? 0));

  const validSamples = input.historicalThroughputs
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v > 0);
  const samples = validSamples.length > 0 ? validSamples : [...FALLBACK_HISTORICAL_THROUGHPUTS];

  const effectiveStoryPoints = Math.max(
    1,
    Math.round(remainingStoryPoints * (1 + scopeCreepPercent / 100))
  );
  const capacityMultiplier = Math.max(0.25, 1 + teamCapacityPercent / 100);

  const meanVelocity = samples.reduce((acc, v) => acc + v, 0) / samples.length;
  const varianceSum = samples.reduce((acc, v) => acc + Math.pow(v - meanVelocity, 2), 0);
  const velocityStdDev = Math.sqrt(varianceSum / samples.length);
  const effectiveMeanVelocity = meanVelocity * capacityMultiplier;

  const rng = createMulberry32(seed);
  const simulatedSprints: number[] = new Array<number>(iterations);
  const maxGuardSprints = 60;

  for (let run = 0; run < iterations; run++) {
    let remaining = effectiveStoryPoints;
    let totalSprints = 0;

    for (let sprintIdx = 0; sprintIdx < maxGuardSprints && remaining > 0; sprintIdx++) {
      const sampleIdx = Math.floor(rng() * samples.length);
      const baseSample = samples[sampleIdx];
      // Symmetric ±15% intra-sprint execution variance around empirical velocity
      const executionNoise = 0.85 + rng() * 0.30;
      const sprintThroughput = Math.max(1, baseSample * capacityMultiplier * executionNoise);

      if (sprintThroughput >= remaining) {
        totalSprints += remaining / sprintThroughput;
        remaining = 0;
      } else {
        remaining -= sprintThroughput;
        totalSprints += 1;
      }
    }

    if (remaining > 0) {
      totalSprints = maxGuardSprints;
    }

    simulatedSprints[run] = roundTo(totalSprints, 3);
  }

  const sortedSprints = simulatedSprints.slice().sort((a, b) => a - b);
  const minSprints = sortedSprints[0] ?? 0;
  const maxSprints = sortedSprints[sortedSprints.length - 1] ?? 0;

  const buildPercentile = (p: 50 | 85 | 95): MonteCarloPercentileOutcome => {
    const rawSprints = pickPercentileValue(sortedSprints, p);
    const sprints = roundTo(rawSprints, 2);
    const days = Math.max(1, Math.ceil(rawSprints * sprintLengthDays));
    const projectedDateIso = addDaysUtcIso(startDateIso, days);
    return {
      percentile: p,
      sprints,
      days,
      projectedDateIso,
      projectedDateLabel: formatUtcDateLabel(projectedDateIso),
    };
  };

  const p50 = buildPercentile(50);
  const p85 = buildPercentile(85);
  const p95 = buildPercentile(95);

  // Adaptive crisp histogram binning (0.5-sprint width, expanding step if range is very wide)
  const rawRange = Math.max(0.5, maxSprints - minSprints);
  const binStep = rawRange > 8 ? 1.0 : rawRange > 4 ? 0.5 : 0.25;
  const binMin = Math.floor(minSprints / binStep) * binStep;
  const binMax = Math.max(binMin + binStep, Math.ceil((maxSprints + 0.0001) / binStep) * binStep);
  const binCount = Math.max(1, Math.round((binMax - binMin) / binStep));

  const counts = new Array<number>(binCount).fill(0);
  for (const val of sortedSprints) {
    const rawIdx = Math.floor((val - binMin) / binStep);
    const idx = Math.max(0, Math.min(binCount - 1, rawIdx));
    counts[idx] += 1;
  }

  const histogram: MonteCarloHistogramBin[] = [];
  let cumulativeCount = 0;
  for (let i = 0; i < binCount; i++) {
    const binStartSprints = roundTo(binMin + i * binStep, 2);
    const binEndSprints = roundTo(binMin + (i + 1) * binStep, 2);
    const count = counts[i];
    cumulativeCount += count;
    const probabilityPercent = roundTo((count / iterations) * 100, 1);
    const cumulativeProbabilityPercent =
      i === binCount - 1 ? 100 : roundTo((cumulativeCount / iterations) * 100, 1);
    const midDays = Math.max(1, Math.ceil(binEndSprints * sprintLengthDays));
    histogram.push({
      binStartSprints,
      binEndSprints,
      label: `${binStartSprints.toFixed(binStep === 1 ? 0 : 1)}–${binEndSprints.toFixed(binStep === 1 ? 0 : 1)}`,
      count,
      probabilityPercent,
      cumulativeProbabilityPercent,
      projectedDateIso: addDaysUtcIso(startDateIso, midDays),
    });
  }

  return {
    seed,
    iterations,
    sprintLengthDays,
    startDateIso,
    remainingStoryPoints,
    effectiveStoryPoints,
    scopeCreepPercent,
    teamCapacityPercent,
    meanVelocityPerSprint: roundTo(meanVelocity, 2),
    effectiveMeanVelocity: roundTo(effectiveMeanVelocity, 2),
    velocityStdDev: roundTo(velocityStdDev, 2),
    minSprints: roundTo(minSprints, 2),
    maxSprints: roundTo(maxSprints, 2),
    p50,
    p85,
    p95,
    histogram,
    sortedSprints,
  };
}
