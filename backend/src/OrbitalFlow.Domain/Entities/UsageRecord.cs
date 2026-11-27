namespace OrbitalFlow.Domain.Entities;

public sealed record UsageRecord(
    string TenantId,
    string PlanId,
    int CurrentSeats,
    int TargetSeats,
    int DaysRemaining,
    int DaysInCycle,
    long ApiCallsCount,
    decimal TaxRatePercent,
    string TaxLabel,
    string? CouponCode);
