using System.Globalization;

namespace OrbitalFlow.Domain.Services;

public sealed record MonteCarloForecastInput(
    int RemainingStoryPoints,
    IReadOnlyList<int> HistoricalThroughputs,
    double ScopeCreepPercent = 0,
    double TeamCapacityPercent = 0,
    int Iterations = 500,
    int SprintLengthDays = 14,
    uint Seed = 20261127,
    string? StartDateIso = null);

public sealed record MonteCarloPercentileOutcome(
    int Percentile,
    double Sprints,
    int Days,
    string ProjectedDateIso);

public sealed record MonteCarloHistogramBin(
    double BinStartSprints,
    double BinEndSprints,
    string Label,
    int Count,
    double ProbabilityPercent,
    double CumulativeProbabilityPercent,
    string ProjectedDateIso);

public sealed record MonteCarloForecastResult(
    uint Seed,
    int Iterations,
    int SprintLengthDays,
    string StartDateIso,
    int RemainingStoryPoints,
    int EffectiveStoryPoints,
    double ScopeCreepPercent,
    double TeamCapacityPercent,
    double MeanVelocityPerSprint,
    double EffectiveMeanVelocity,
    double VelocityStdDev,
    double MinSprints,
    double MaxSprints,
    MonteCarloPercentileOutcome P50,
    MonteCarloPercentileOutcome P85,
    MonteCarloPercentileOutcome P95,
    IReadOnlyList<MonteCarloHistogramBin> Histogram);

public static class MonteCarloForecastEngine
{
    public static readonly int[] DefaultHistoricalThroughputs = [21, 24, 27, 23, 29, 25, 31, 22, 26, 28];

    /// <summary>
    /// Seeded Mulberry32 PRNG — exact uint32 arithmetic matching frontend TypeScript engine.
    /// </summary>
    public static Func<double> CreateMulberry32(uint seed)
    {
        uint state = seed;
        return () =>
        {
            unchecked
            {
                state += 0x6D2B79F5u;
                uint t = (state ^ (state >> 15)) * (1u | state);
                t = (t + ((t ^ (t >> 7)) * (61u | t))) ^ t;
                return (t ^ (t >> 14)) / 4294967296.0;
            }
        };
    }

    public static MonteCarloForecastResult Simulate(MonteCarloForecastInput input)
    {
        var iterations = Math.Clamp(input.Iterations, 50, 5000);
        var sprintLengthDays = Math.Clamp(input.SprintLengthDays, 5, 30);
        var remainingStoryPoints = Math.Max(1, input.RemainingStoryPoints);
        var scopeCreepPercent = Math.Clamp(input.ScopeCreepPercent, 0.0, 100.0);
        var teamCapacityPercent = Math.Clamp(input.TeamCapacityPercent, -50.0, 100.0);

        var startDate = ParseStartDate(input.StartDateIso);
        var startDateIso = startDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

        var samples = input.HistoricalThroughputs
            .Where(v => v > 0)
            .ToArray();
        if (samples.Length == 0)
        {
            samples = DefaultHistoricalThroughputs;
        }

        var effectiveStoryPoints = Math.Max(
            1,
            (int)Math.Round(remainingStoryPoints * (1.0 + scopeCreepPercent / 100.0), MidpointRounding.AwayFromZero));
        var capacityMultiplier = Math.Max(0.25, 1.0 + teamCapacityPercent / 100.0);

        var meanVelocity = samples.Average();
        var variance = samples.Average(v => Math.Pow(v - meanVelocity, 2));
        var stdDev = Math.Sqrt(variance);
        var effectiveMeanVelocity = meanVelocity * capacityMultiplier;

        var rng = CreateMulberry32(input.Seed);
        var simulated = new double[iterations];
        const int maxGuardSprints = 60;

        for (var run = 0; run < iterations; run++)
        {
            double remaining = effectiveStoryPoints;
            double totalSprints = 0.0;

            for (var s = 0; s < maxGuardSprints && remaining > 0; s++)
            {
                var idx = (int)Math.Floor(rng() * samples.Length);
                if (idx >= samples.Length) idx = samples.Length - 1;
                var baseSample = samples[idx];
                var executionNoise = 0.85 + rng() * 0.30;
                var sprintThroughput = Math.Max(1.0, baseSample * capacityMultiplier * executionNoise);

                if (sprintThroughput >= remaining)
                {
                    totalSprints += remaining / sprintThroughput;
                    remaining = 0;
                }
                else
                {
                    remaining -= sprintThroughput;
                    totalSprints += 1.0;
                }
            }

            if (remaining > 0)
            {
                totalSprints = maxGuardSprints;
            }

            simulated[run] = Math.Round(totalSprints, 3, MidpointRounding.AwayFromZero);
        }

        Array.Sort(simulated);

        var minSprints = simulated[0];
        var maxSprints = simulated[^1];

        MonteCarloPercentileOutcome BuildPercentile(int percentile)
        {
            var index = Math.Clamp((int)Math.Ceiling((percentile / 100.0) * simulated.Length) - 1, 0, simulated.Length - 1);
            var raw = simulated[index];
            var sprints = Math.Round(raw, 2, MidpointRounding.AwayFromZero);
            var days = Math.Max(1, (int)Math.Ceiling(raw * sprintLengthDays));
            var projectedIso = startDate.AddDays(days).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            return new MonteCarloPercentileOutcome(percentile, sprints, days, projectedIso);
        }

        var p50 = BuildPercentile(50);
        var p85 = BuildPercentile(85);
        var p95 = BuildPercentile(95);

        var rawRange = Math.Max(0.5, maxSprints - minSprints);
        var binStep = rawRange > 8.0 ? 1.0 : rawRange > 4.0 ? 0.5 : 0.25;
        var binMin = Math.Floor(minSprints / binStep) * binStep;
        var binMax = Math.Max(binMin + binStep, Math.Ceiling((maxSprints + 0.0001) / binStep) * binStep);
        var binCount = Math.Max(1, (int)Math.Round((binMax - binMin) / binStep, MidpointRounding.AwayFromZero));

        var counts = new int[binCount];
        foreach (var val in simulated)
        {
            var idx = Math.Clamp((int)Math.Floor((val - binMin) / binStep), 0, binCount - 1);
            counts[idx]++;
        }

        var histogram = new List<MonteCarloHistogramBin>(binCount);
        var cumulativeCount = 0;
        var labelFmt = Math.Abs(binStep - 1.0) < 0.001 ? "F0" : "F1";

        for (var i = 0; i < binCount; i++)
        {
            var binStart = Math.Round(binMin + i * binStep, 2, MidpointRounding.AwayFromZero);
            var binEnd = Math.Round(binMin + (i + 1) * binStep, 2, MidpointRounding.AwayFromZero);
            var count = counts[i];
            cumulativeCount += count;
            var probPct = Math.Round((count / (double)iterations) * 100.0, 1, MidpointRounding.AwayFromZero);
            var cumPct = i == binCount - 1
                ? 100.0
                : Math.Round((cumulativeCount / (double)iterations) * 100.0, 1, MidpointRounding.AwayFromZero);
            var binDays = Math.Max(1, (int)Math.Ceiling(binEnd * sprintLengthDays));
            var binDateIso = startDate.AddDays(binDays).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

            histogram.Add(new MonteCarloHistogramBin(
                BinStartSprints: binStart,
                BinEndSprints: binEnd,
                Label: $"{binStart.ToString(labelFmt, CultureInfo.InvariantCulture)}-{binEnd.ToString(labelFmt, CultureInfo.InvariantCulture)}",
                Count: count,
                ProbabilityPercent: probPct,
                CumulativeProbabilityPercent: cumPct,
                ProjectedDateIso: binDateIso));
        }

        return new MonteCarloForecastResult(
            Seed: input.Seed,
            Iterations: iterations,
            SprintLengthDays: sprintLengthDays,
            StartDateIso: startDateIso,
            RemainingStoryPoints: remainingStoryPoints,
            EffectiveStoryPoints: effectiveStoryPoints,
            ScopeCreepPercent: scopeCreepPercent,
            TeamCapacityPercent: teamCapacityPercent,
            MeanVelocityPerSprint: Math.Round(meanVelocity, 2, MidpointRounding.AwayFromZero),
            EffectiveMeanVelocity: Math.Round(effectiveMeanVelocity, 2, MidpointRounding.AwayFromZero),
            VelocityStdDev: Math.Round(stdDev, 2, MidpointRounding.AwayFromZero),
            MinSprints: Math.Round(minSprints, 2, MidpointRounding.AwayFromZero),
            MaxSprints: Math.Round(maxSprints, 2, MidpointRounding.AwayFromZero),
            P50: p50,
            P85: p85,
            P95: p95,
            Histogram: histogram);
    }

    private static DateOnly ParseStartDate(string? startDateIso)
    {
        if (!string.IsNullOrWhiteSpace(startDateIso) &&
            DateOnly.TryParseExact(startDateIso.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
        {
            return parsed;
        }
        return new DateOnly(2026, 11, 30);
    }
}
