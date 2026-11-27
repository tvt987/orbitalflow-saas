import { describe, expect, it } from 'vitest';
import { INITIAL_TASKS_BY_ORG } from '../../data/seedData';
import {
  addDaysUtcIso,
  computeRemainingBacklogPoints,
  createMulberry32,
  formatUtcDateLabel,
  runMonteCarloSprintForecast,
} from '../monteCarloSprintEngine';

describe('monteCarloSprintEngine', () => {
  const sampleThroughput = [21, 24, 27, 23, 29, 25, 31, 22, 26, 28];

  it('produces identical Mulberry32 sequences for identical seeds and diverges on different seeds', () => {
    const rngA = createMulberry32(20261127);
    const rngB = createMulberry32(20261127);
    const rngC = createMulberry32(99999999);

    const seqA = Array.from({ length: 12 }, () => rngA());
    const seqB = Array.from({ length: 12 }, () => rngB());
    const seqC = Array.from({ length: 12 }, () => rngC());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('runs 500 deterministic simulations with identical outputs for identical seeds', () => {
    const first = runMonteCarloSprintForecast({
      remainingStoryPoints: 135,
      historicalThroughputs: sampleThroughput,
      scopeCreepPercent: 10,
      teamCapacityPercent: 0,
      iterations: 500,
      seed: 20261127,
      startDateIso: '2026-11-30',
    });
    const second = runMonteCarloSprintForecast({
      remainingStoryPoints: 135,
      historicalThroughputs: sampleThroughput,
      scopeCreepPercent: 10,
      teamCapacityPercent: 0,
      iterations: 500,
      seed: 20261127,
      startDateIso: '2026-11-30',
    });

    expect(first.iterations).toBe(500);
    expect(first).toEqual(second);
    expect(first.sortedSprints).toHaveLength(500);
  });

  it('maintains strict monotonic percentile ordering (min <= P50 <= P85 <= P95 <= max)', () => {
    const result = runMonteCarloSprintForecast({
      remainingStoryPoints: 140,
      historicalThroughputs: sampleThroughput,
      scopeCreepPercent: 15,
      teamCapacityPercent: -5,
      iterations: 500,
      seed: 20261127,
    });

    expect(result.minSprints).toBeLessThanOrEqual(result.p50.sprints);
    expect(result.p50.sprints).toBeLessThanOrEqual(result.p85.sprints);
    expect(result.p85.sprints).toBeLessThanOrEqual(result.p95.sprints);
    expect(result.p95.sprints).toBeLessThanOrEqual(result.maxSprints);

    expect(result.p50.days).toBeLessThanOrEqual(result.p85.days);
    expect(result.p85.days).toBeLessThanOrEqual(result.p95.days);
    expect(result.p50.projectedDateIso <= result.p85.projectedDateIso).toBe(true);
    expect(result.p85.projectedDateIso <= result.p95.projectedDateIso).toBe(true);
  });

  it('increases effective backlog and shifts P50/P85/P95 later when Scope Creep increases (0% -> +40%)', () => {
    const base = runMonteCarloSprintForecast({
      remainingStoryPoints: 135,
      historicalThroughputs: sampleThroughput,
      scopeCreepPercent: 0,
      teamCapacityPercent: 0,
      seed: 20261127,
    });
    const crept = runMonteCarloSprintForecast({
      remainingStoryPoints: 135,
      historicalThroughputs: sampleThroughput,
      scopeCreepPercent: 40,
      teamCapacityPercent: 0,
      seed: 20261127,
    });

    expect(crept.effectiveStoryPoints).toBe(Math.round(135 * 1.4));
    expect(crept.p50.sprints).toBeGreaterThan(base.p50.sprints);
    expect(crept.p85.sprints).toBeGreaterThan(base.p85.sprints);
    expect(crept.p95.sprints).toBeGreaterThan(base.p95.sprints);
    expect(crept.p85.projectedDateIso > base.p85.projectedDateIso).toBe(true);
  });

  it('accelerates P50/P85/P95 completion dates when Team Capacity rises (-20% -> +30%)', () => {
    const constrained = runMonteCarloSprintForecast({
      remainingStoryPoints: 135,
      historicalThroughputs: sampleThroughput,
      scopeCreepPercent: 0,
      teamCapacityPercent: -20,
      seed: 20261127,
    });
    const boosted = runMonteCarloSprintForecast({
      remainingStoryPoints: 135,
      historicalThroughputs: sampleThroughput,
      scopeCreepPercent: 0,
      teamCapacityPercent: 30,
      seed: 20261127,
    });

    expect(boosted.effectiveMeanVelocity).toBeGreaterThan(constrained.effectiveMeanVelocity);
    expect(boosted.p50.days).toBeLessThan(constrained.p50.days);
    expect(boosted.p85.days).toBeLessThan(constrained.p85.days);
    expect(boosted.p95.days).toBeLessThan(constrained.p95.days);
  });

  it('produces histogram bin counts that sum exactly to 500 and cumulative S-curve ending at 100%', () => {
    const result = runMonteCarloSprintForecast({
      remainingStoryPoints: 135,
      historicalThroughputs: sampleThroughput,
      iterations: 500,
      seed: 20261127,
    });

    expect(result.histogram.length).toBeGreaterThanOrEqual(4);
    const totalCount = result.histogram.reduce((sum, bin) => sum + bin.count, 0);
    expect(totalCount).toBe(500);

    let prevCum = 0;
    for (const bin of result.histogram) {
      expect(bin.cumulativeProbabilityPercent).toBeGreaterThanOrEqual(prevCum);
      expect(bin.cumulativeProbabilityPercent).toBeLessThanOrEqual(100);
      prevCum = bin.cumulativeProbabilityPercent;
    }
    expect(result.histogram[result.histogram.length - 1].cumulativeProbabilityPercent).toBe(100);
  });

  it('gracefully handles empty or non-positive historical throughput arrays via safe defaults', () => {
    const result = runMonteCarloSprintForecast({
      remainingStoryPoints: 100,
      historicalThroughputs: [0, -5, Number.NaN],
      iterations: 500,
      seed: 42,
    });

    expect(result.meanVelocityPerSprint).toBeGreaterThan(0);
    expect(result.p50.sprints).toBeGreaterThan(0);
    expect(result.histogram.reduce((s, b) => s + b.count, 0)).toBe(500);
  });

  it('computes board remaining story points accurately excluding done issues', () => {
    const acmeTasks = INITIAL_TASKS_BY_ORG['org-acme'];
    const summary = computeRemainingBacklogPoints(acmeTasks, 112);

    // ACM-101 (5) & ACM-102 (8) are done -> 13 done; ACM-103..106 -> 23 remaining
    expect(summary.boardCompletedPoints).toBe(13);
    expect(summary.boardRemainingPoints).toBe(23);
    expect(summary.totalBacklogPoints).toBe(135);
  });

  it('adds UTC calendar days accurately across year boundaries and formats labels', () => {
    expect(addDaysUtcIso('2026-11-30', 35)).toBe('2027-01-04');
    expect(formatUtcDateLabel('2027-01-04')).toBe('Jan 4, 2027');
  });

  it('clamps extreme slider values safely without NaN or infinite sprint loops', () => {
    const result = runMonteCarloSprintForecast({
      remainingStoryPoints: 0,
      historicalThroughputs: [15],
      scopeCreepPercent: 999,
      teamCapacityPercent: -999,
      iterations: 500,
      seed: 7,
    });

    expect(result.remainingStoryPoints).toBe(1);
    expect(result.scopeCreepPercent).toBe(100);
    expect(result.teamCapacityPercent).toBe(-50);
    expect(Number.isFinite(result.p95.sprints)).toBe(true);
    expect(result.p95.days).toBeGreaterThanOrEqual(1);
  });

  it('reflects mean velocity and positive standard deviation from empirical throughput samples', () => {
    const result = runMonteCarloSprintForecast({
      remainingStoryPoints: 120,
      historicalThroughputs: [20, 30],
      scopeCreepPercent: 0,
      teamCapacityPercent: 0,
      seed: 101,
    });
    expect(result.meanVelocityPerSprint).toBe(25);
    expect(result.velocityStdDev).toBe(5);
    expect(result.effectiveMeanVelocity).toBe(25);
  });

  it('computes calendar completion date matching startDateIso + days for P50/P85/P95', () => {
    const result = runMonteCarloSprintForecast({
      remainingStoryPoints: 135,
      historicalThroughputs: sampleThroughput,
      startDateIso: '2026-11-30',
      sprintLengthDays: 14,
      seed: 20261127,
    });
    expect(result.p50.projectedDateIso).toBe(addDaysUtcIso('2026-11-30', result.p50.days));
    expect(result.p85.projectedDateIso).toBe(addDaysUtcIso('2026-11-30', result.p85.days));
    expect(result.p95.projectedDateIso).toBe(addDaysUtcIso('2026-11-30', result.p95.days));
  });
});
