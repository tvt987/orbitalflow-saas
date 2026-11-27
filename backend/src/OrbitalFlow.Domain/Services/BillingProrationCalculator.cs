using OrbitalFlow.Domain.Entities;

namespace OrbitalFlow.Domain.Services;

public sealed record BillingPlanDefinition(
    string Id,
    string Name,
    long SeatPriceCents,
    long IncludedApiCalls,
    string SlaUptime);

public sealed record UsageTierBreakdown(
    string TierId,
    string Label,
    long UnitsInTier,
    decimal UnitPriceUsd,
    long AmountCents);

public sealed record ProrationBreakdown(
    bool HasChange,
    int SeatDelta,
    decimal ProrationFactor,
    long UnusedCreditCents,
    long NewChargeCents,
    long NetProrationCents);

public sealed record PromoCouponDefinition(
    string Code,
    string Label,
    string Type,
    long Value,
    long? MaxDiscountCents = null);

public sealed record BillingProrationReport(
    string TenantId,
    BillingPlanDefinition Plan,
    long BaseSeatSubtotalCents,
    ProrationBreakdown Proration,
    IReadOnlyList<UsageTierBreakdown> UsageTiers,
    long UsageSubtotalCents,
    long SubtotalCents,
    string? AppliedCouponCode,
    long DiscountCents,
    long TaxableAmountCents,
    string TaxLabel,
    decimal TaxRatePercent,
    long TaxCents,
    long TotalDueCents,
    decimal EffectiveCostPer1kCallsUsd);

public static class BillingProrationCalculator
{
    public static readonly IReadOnlyDictionary<string, BillingPlanDefinition> Plans =
        new Dictionary<string, BillingPlanDefinition>(StringComparer.OrdinalIgnoreCase)
        {
            ["starter"] = new("starter", "Starter Cloud", 2900, 100_000, "99.9%"),
            ["growth"] = new("growth", "Growth Scale", 5900, 100_000, "99.95%"),
            ["enterprise"] = new("enterprise", "Enterprise Dedicated", 9900, 100_000, "99.99%")
        };

    public static readonly IReadOnlyDictionary<string, PromoCouponDefinition> Coupons =
        new Dictionary<string, PromoCouponDefinition>(StringComparer.OrdinalIgnoreCase)
        {
            ["ORBIT20"] = new("ORBIT20", "20% Partner Discount (cap $1,500)", "percent", 20, 150_000),
            ["SCALE10"] = new("SCALE10", "10% Annual Commitment", "percent", 10),
            ["CREDIT250"] = new("CREDIT250", "$250 Infrastructure Credit", "fixed_cents", 25_000)
        };

    public static (IReadOnlyList<UsageTierBreakdown> Breakdowns, long TotalUsageCents) CalculateGraduatedUsage(
        long totalCalls)
    {
        var safeCalls = Math.Max(0L, totalCalls);

        var tierSpecs = new (string Id, string Label, long From, long? UpTo, decimal UnitPriceUsd)[]
        {
            ("tier_1", "Tier 1 (0 - 100,000 calls)", 0, 100_000, 0.0m),
            ("tier_2", "Tier 2 (100,001 - 1,000,000 calls)", 100_000, 1_000_000, 0.002m),
            ("tier_3", "Tier 3 (1,000,001+ calls)", 1_000_000, null, 0.0012m)
        };

        var breakdowns = new List<UsageTierBreakdown>(tierSpecs.Length);
        long totalCents = 0;

        foreach (var tier in tierSpecs)
        {
            var upper = tier.UpTo ?? long.MaxValue;
            var units = Math.Max(0L, Math.Min(safeCalls, upper) - tier.From);
            var amountCents = (long)Math.Round(units * (tier.UnitPriceUsd * 100m), MidpointRounding.AwayFromZero);
            totalCents += amountCents;
            breakdowns.Add(new UsageTierBreakdown(tier.Id, tier.Label, units, tier.UnitPriceUsd, amountCents));
        }

        return (breakdowns, totalCents);
    }

    public static ProrationBreakdown CalculateMidCycleProration(
        int currentSeats,
        int targetSeats,
        long seatPriceCents,
        int daysRemaining,
        int daysInCycle)
    {
        var safeCurrent = Math.Max(1, currentSeats);
        var safeTarget = Math.Max(1, targetSeats);
        var safeCycle = Math.Max(1, daysInCycle);
        var safeRemaining = Math.Clamp(daysRemaining, 0, safeCycle);
        var safePrice = Math.Max(0L, seatPriceCents);

        var seatDelta = safeTarget - safeCurrent;
        var factor = Math.Round((decimal)safeRemaining / safeCycle, 6, MidpointRounding.AwayFromZero);

        if (seatDelta == 0 || safeRemaining == 0)
        {
            return new ProrationBreakdown(false, 0, factor, 0, 0, 0);
        }

        var ratio = (decimal)safeRemaining / safeCycle;
        var unusedCredit = -(long)Math.Round(safeCurrent * safePrice * ratio, MidpointRounding.AwayFromZero);
        var newCharge = (long)Math.Round(safeTarget * safePrice * ratio, MidpointRounding.AwayFromZero);

        return new ProrationBreakdown(
            HasChange: true,
            SeatDelta: seatDelta,
            ProrationFactor: factor,
            UnusedCreditCents: unusedCredit,
            NewChargeCents: newCharge,
            NetProrationCents: newCharge + unusedCredit);
    }

    public static BillingProrationReport CalculateInvoice(UsageRecord record)
    {
        if (!Plans.TryGetValue(record.PlanId, out var plan))
        {
            plan = Plans["growth"];
        }

        var safeCurrentSeats = Math.Max(1, record.CurrentSeats);
        var safeTargetSeats = Math.Max(1, record.TargetSeats);
        var safeApiCalls = Math.Max(0L, record.ApiCallsCount);
        var safeTaxRate = Math.Clamp(record.TaxRatePercent, 0m, 50m);

        var baseSeatSubtotal = safeCurrentSeats * plan.SeatPriceCents;
        var proration = CalculateMidCycleProration(
            safeCurrentSeats,
            safeTargetSeats,
            plan.SeatPriceCents,
            record.DaysRemaining,
            record.DaysInCycle);

        var (tiers, usageSubtotal) = CalculateGraduatedUsage(safeApiCalls);
        var subtotal = baseSeatSubtotal + proration.NetProrationCents + usageSubtotal;

        PromoCouponDefinition? coupon = null;
        if (!string.IsNullOrWhiteSpace(record.CouponCode) &&
            Coupons.TryGetValue(record.CouponCode.Trim(), out var matched))
        {
            coupon = matched;
        }

        long discountCents = 0;
        if (coupon is not null && subtotal > 0)
        {
            if (coupon.Type == "percent")
            {
                discountCents = (long)Math.Round(subtotal * (coupon.Value / 100m), MidpointRounding.AwayFromZero);
                if (coupon.MaxDiscountCents.HasValue)
                {
                    discountCents = Math.Min(discountCents, coupon.MaxDiscountCents.Value);
                }
            }
            else
            {
                discountCents = Math.Min(subtotal, coupon.Value);
            }
        }

        var taxableAmount = Math.Max(0L, subtotal - discountCents);
        var taxCents = (long)Math.Round(taxableAmount * (safeTaxRate / 100m), MidpointRounding.AwayFromZero);
        var totalDue = taxableAmount + taxCents;

        var effectivePer1k = safeApiCalls > 0
            ? Math.Round((usageSubtotal / 100m / safeApiCalls) * 1000m, 4, MidpointRounding.AwayFromZero)
            : 0m;

        return new BillingProrationReport(
            TenantId: record.TenantId,
            Plan: plan,
            BaseSeatSubtotalCents: baseSeatSubtotal,
            Proration: proration,
            UsageTiers: tiers,
            UsageSubtotalCents: usageSubtotal,
            SubtotalCents: subtotal,
            AppliedCouponCode: coupon?.Code,
            DiscountCents: discountCents,
            TaxableAmountCents: taxableAmount,
            TaxLabel: string.IsNullOrWhiteSpace(record.TaxLabel) ? "VAT" : record.TaxLabel.Trim(),
            TaxRatePercent: safeTaxRate,
            TaxCents: taxCents,
            TotalDueCents: totalDue,
            EffectiveCostPer1kCallsUsd: effectivePer1k);
    }
}
