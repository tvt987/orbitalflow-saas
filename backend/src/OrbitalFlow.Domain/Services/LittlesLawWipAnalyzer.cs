namespace OrbitalFlow.Domain.Services;

public sealed record LittlesLawWipInput(
    int ActiveWipItems,
    int WipLimit,
    int CompletedItemsInWindow,
    int WindowDays,
    int RemainingStoryPoints,
    double VelocityPointsPerDay);

public sealed record LittlesLawWipResult(
    int ActiveWipItems,
    int WipLimit,
    double ThroughputItemsPerDay,
    double CycleTimeDays,
    double LeadTimeDays,
    double WipUtilizationRatio,
    double QueueWaitDays,
    string CongestionStatus);

/// <summary>
/// Computes exact Little's Law (W = L / lambda) cycle time, WIP bottleneck congestion
/// queue wait, and story-point lead time — bit-identical with TypeScript sprintGanttEngine.
/// </summary>
public static class LittlesLawWipAnalyzer
{
    public static LittlesLawWipResult Analyze(LittlesLawWipInput input)
    {
        var activeWipItems = Math.Max(0, input.ActiveWipItems);
        var wipLimit = Math.Max(1, input.WipLimit);
        var windowDays = Math.Max(1, input.WindowDays);
        var completedItems = Math.Max(0, input.CompletedItemsInWindow);
        var remainingPts = Math.Max(0, input.RemainingStoryPoints);
        var velocityPtsPerDay = Math.Max(0.1, double.IsFinite(input.VelocityPointsPerDay) && input.VelocityPointsPerDay > 0
            ? input.VelocityPointsPerDay
            : 0.1);

        var rawThroughput = completedItems > 0 ? (double)completedItems / windowDays : 0.25;
        var throughputItemsPerDay = Math.Round(rawThroughput, 4, MidpointRounding.AwayFromZero);
        var cycleTimeDays = activeWipItems == 0
            ? 0.0
            : Math.Round(activeWipItems / rawThroughput, 2, MidpointRounding.AwayFromZero);
        var leadTimeDays = remainingPts == 0
            ? 0.0
            : Math.Round(remainingPts / velocityPtsPerDay, 2, MidpointRounding.AwayFromZero);
        var rawUtil = (double)activeWipItems / wipLimit;
        var wipUtilizationRatio = Math.Round(rawUtil, 4, MidpointRounding.AwayFromZero);

        var overloadExcess = Math.Max(0, activeWipItems - wipLimit);
        var queueWaitDays = overloadExcess == 0
            ? 0.0
            : Math.Round(overloadExcess / rawThroughput, 2, MidpointRounding.AwayFromZero);

        var congestionStatus = rawUtil > 1.0
            ? "BOTTLENECK_OVERLOAD"
            : rawUtil >= 0.8
                ? "AT_CAPACITY"
                : "FLOW_HEALTHY";

        return new LittlesLawWipResult(
            ActiveWipItems: activeWipItems,
            WipLimit: wipLimit,
            ThroughputItemsPerDay: throughputItemsPerDay,
            CycleTimeDays: cycleTimeDays,
            LeadTimeDays: leadTimeDays,
            WipUtilizationRatio: wipUtilizationRatio,
            QueueWaitDays: queueWaitDays,
            CongestionStatus: congestionStatus);
    }
}
