using System.Text;

namespace OrbitalFlow.Domain.Services;

public sealed record CanaryEvaluationInput(
    string FlagKey,
    string TenantId,
    string TenantRing = "enterprise_ga",
    string TargetRing = "enterprise_ga",
    int RolloutPercent = 50,
    bool Killed = false);

public sealed record CanaryEvaluationResult(
    string FlagKey,
    string TenantId,
    string NormalizedKey,
    string TenantRing,
    string FlagTargetRing,
    int RolloutPercent,
    bool Killed,
    uint Fnv1aHashUint32,
    string Fnv1aHashHex,
    int BucketValue,
    double HashPercent,
    string Assignment,
    string Reason);

public sealed record AbExperimentInput(
    int ControlVisitors,
    int ControlConversions,
    int TreatmentVisitors,
    int TreatmentConversions,
    int ConfidenceLevel = 95,
    double ExpectedTreatmentRatio = 0.5);

public sealed record AbExperimentResult(
    int ControlVisitors,
    int ControlConversions,
    int TreatmentVisitors,
    int TreatmentConversions,
    int TotalVisitors,
    int ConfidenceLevel,
    double Alpha,
    double ZCritical,
    double ControlRate,
    double TreatmentRate,
    double ControlRatePercent,
    double TreatmentRatePercent,
    double AbsoluteLift,
    double AbsoluteLiftPctPts,
    double RelativeLiftPercent,
    double PooledStdError,
    double UnpooledStdError,
    double ZScore,
    double PValue,
    bool IsStatisticallySignificant,
    double CiAbsLowPctPts,
    double CiAbsHighPctPts,
    double CiRelativeLowPercent,
    double CiRelativeHighPercent,
    double ExpectedTreatmentRatio,
    double ObservedTreatmentRatio,
    double SrmChiSquare,
    double SrmPValue,
    string SrmStatus,
    double ObservedPowerPercent,
    string Verdict,
    string VerdictLabel,
    string VerdictDetail);

public static class FeatureFlagsExperimentEngine
{
    private const uint Fnv1aOffsetBasis = 0x811C9DC5u;
    private const uint Fnv1aPrime = 0x01000193u;

    /// <summary>
    /// Deterministic 32-bit FNV-1a hash over UTF-8 bytes — bit-identical with frontend TypeScript engine.
    /// </summary>
    public static uint ComputeFnv1a32(string input)
    {
        var bytes = Encoding.UTF8.GetBytes(input);
        uint hash = Fnv1aOffsetBasis;
        unchecked
        {
            foreach (var b in bytes)
            {
                hash ^= b;
                hash *= Fnv1aPrime;
            }
        }
        return hash;
    }

    public static int GetTenantRingRank(string? ring) =>
        (ring?.Trim().ToLowerInvariant()) switch
        {
            "internal_dogfood" => 0,
            "beta_partners" => 1,
            _ => 2
        };

    public static string NormalizeTenantRing(string? ring) =>
        (ring?.Trim().ToLowerInvariant()) switch
        {
            "internal_dogfood" => "internal_dogfood",
            "beta_partners" => "beta_partners",
            _ => "enterprise_ga"
        };

    public static CanaryEvaluationResult EvaluateCanaryBucket(CanaryEvaluationInput input)
    {
        var cleanFlagKey = input.FlagKey.Trim().ToLowerInvariant();
        var cleanTenantRaw = string.IsNullOrWhiteSpace(input.TenantId) ? "anonymous-tenant" : input.TenantId.Trim();
        var cleanTenantLower = cleanTenantRaw.ToLowerInvariant();
        var normalizedKey = $"{cleanFlagKey}:{cleanTenantLower}";
        var tenantRing = NormalizeTenantRing(input.TenantRing);
        var targetRing = NormalizeTenantRing(input.TargetRing);
        var rolloutPercent = Math.Clamp(input.RolloutPercent, 0, 100);

        var hash = ComputeFnv1a32(normalizedKey);
        var hashHex = hash.ToString("x8");
        var bucketValue = (int)(hash % 10000u);
        var hashPercent = Math.Round(bucketValue / 100.0, 2, MidpointRounding.AwayFromZero);

        string assignment;
        string reason;

        if (input.Killed)
        {
            assignment = "CONTROL";
            reason = "KILL_SWITCH_ACTIVE";
        }
        else if (GetTenantRingRank(tenantRing) > GetTenantRingRank(targetRing))
        {
            assignment = "CONTROL";
            reason = "RING_EXCLUDED";
        }
        else if (rolloutPercent <= 0)
        {
            assignment = "CONTROL";
            reason = "ROLLOUT_ZERO";
        }
        else if (rolloutPercent >= 100)
        {
            assignment = "TREATMENT";
            reason = "ROLLOUT_FULL";
        }
        else if (hashPercent < rolloutPercent)
        {
            assignment = "TREATMENT";
            reason = "CANARY_MATCH";
        }
        else
        {
            assignment = "CONTROL";
            reason = "CANARY_HOLDOUT";
        }

        return new CanaryEvaluationResult(
            FlagKey: cleanFlagKey,
            TenantId: cleanTenantRaw,
            NormalizedKey: normalizedKey,
            TenantRing: tenantRing,
            FlagTargetRing: targetRing,
            RolloutPercent: rolloutPercent,
            Killed: input.Killed,
            Fnv1aHashUint32: hash,
            Fnv1aHashHex: hashHex,
            BucketValue: bucketValue,
            HashPercent: hashPercent,
            Assignment: assignment,
            Reason: reason);
    }

    /// <summary>
    /// Standard Normal CDF Phi(x) via Abramowitz &amp; Stegun formula 7.1.26 (max |error| &lt; 1.5e-7).
    /// Bit-parity with TypeScript `normalCdf`.
    /// </summary>
    public static double NormalCdf(double x)
    {
        if (double.IsNaN(x)) return 0.5;
        if (double.IsPositiveInfinity(x)) return 1.0;
        if (double.IsNegativeInfinity(x)) return 0.0;
        if (x == 0.0) return 0.5;

        var sign = x < 0.0 ? -1.0 : 1.0;
        var z = Math.Abs(x) / Math.Sqrt(2.0);
        var t = 1.0 / (1.0 + 0.3275911 * z);
        const double a1 = 0.254829592;
        const double a2 = -0.284496736;
        const double a3 = 1.421413741;
        const double a4 = -1.453152027;
        const double a5 = 1.061405429;
        var poly = ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t;
        var erfApprox = 1.0 - poly * Math.Exp(-z * z);
        return Math.Clamp(0.5 * (1.0 + sign * erfApprox), 0.0, 1.0);
    }

    public static double GetZCritical(int confidenceLevel) =>
        confidenceLevel switch
        {
            90 => 1.6448536269514722,
            99 => 2.5758293035489004,
            _ => 1.959963984540054
        };

    public static AbExperimentResult EvaluateAbExperiment(AbExperimentInput input)
    {
        var controlVisitors = Math.Max(1, input.ControlVisitors);
        var treatmentVisitors = Math.Max(1, input.TreatmentVisitors);
        var controlConversions = Math.Clamp(input.ControlConversions, 0, controlVisitors);
        var treatmentConversions = Math.Clamp(input.TreatmentConversions, 0, treatmentVisitors);
        var confidenceLevel = input.ConfidenceLevel is 90 or 99 ? input.ConfidenceLevel : 95;
        var expectedTreatmentRatio = Math.Clamp(input.ExpectedTreatmentRatio, 0.05, 0.95);

        var totalVisitors = controlVisitors + treatmentVisitors;
        var alpha = RoundTo((100 - confidenceLevel) / 100.0, 4);
        var zCritical = GetZCritical(confidenceLevel);

        var controlRate = controlConversions / (double)controlVisitors;
        var treatmentRate = treatmentConversions / (double)treatmentVisitors;
        var absoluteLift = treatmentRate - controlRate;
        var relativeLiftPercent = controlRate > 0.0 ? (absoluteLift / controlRate) * 100.0 : 0.0;

        var pooledRate = (controlConversions + treatmentConversions) / (double)totalVisitors;
        var pooledVariance = pooledRate * (1.0 - pooledRate) * (1.0 / controlVisitors + 1.0 / treatmentVisitors);
        var pooledStdError = Math.Sqrt(Math.Max(0.0, pooledVariance));

        var unpooledVariance =
            (controlRate * (1.0 - controlRate)) / controlVisitors +
            (treatmentRate * (1.0 - treatmentRate)) / treatmentVisitors;
        var unpooledStdError = Math.Sqrt(Math.Max(0.0, unpooledVariance));

        var zScore = pooledStdError > 0.0 ? absoluteLift / pooledStdError : 0.0;
        var pValue = Math.Clamp(2.0 * (1.0 - NormalCdf(Math.Abs(zScore))), 0.0, 1.0);
        var isSignificant = pValue < alpha;

        var ciAbsLow = absoluteLift - zCritical * unpooledStdError;
        var ciAbsHigh = absoluteLift + zCritical * unpooledStdError;
        var ciRelLow = controlRate > 0.0 ? (ciAbsLow / controlRate) * 100.0 : 0.0;
        var ciRelHigh = controlRate > 0.0 ? (ciAbsHigh / controlRate) * 100.0 : 0.0;

        // Pearson Chi-Square SRM Check (df = 1)
        var expectedControl = totalVisitors * (1.0 - expectedTreatmentRatio);
        var expectedTreatment = totalVisitors * expectedTreatmentRatio;
        var srmChiSquare =
            Math.Pow(controlVisitors - expectedControl, 2) / expectedControl +
            Math.Pow(treatmentVisitors - expectedTreatment, 2) / expectedTreatment;
        var srmPValue = Math.Clamp(2.0 * (1.0 - NormalCdf(Math.Sqrt(Math.Max(0.0, srmChiSquare)))), 0.0, 1.0);
        var srmStatus = srmPValue < 0.001 ? "SRM_ALERT" : "SRM_PASS";
        var observedTreatmentRatio = treatmentVisitors / (double)totalVisitors;

        var absZ = Math.Abs(zScore);
        var observedPower = 1.0 - NormalCdf(zCritical - absZ) + NormalCdf(-zCritical - absZ);

        string verdict;
        string verdictLabel;
        string verdictDetail;

        if (srmStatus == "SRM_ALERT")
        {
            verdict = "INVESTIGATE_SRM";
            verdictLabel = "Investigate SRM";
            verdictDetail = $"Sample Ratio Mismatch detected (chi2={RoundTo(srmChiSquare, 2)}, p_srm={FormatPValue(srmPValue)} < 0.001). Traffic split ({RoundTo((1.0 - observedTreatmentRatio) * 100.0, 1)}% / {RoundTo(observedTreatmentRatio * 100.0, 1)}%) invalidates Z-test p-value.";
        }
        else if (isSignificant && absoluteLift > 0.0)
        {
            verdict = "SHIP";
            verdictLabel = "Ship Treatment";
            verdictDetail = $"Statistically significant +{RoundTo(relativeLiftPercent, 2)}% relative lift at {confidenceLevel}% confidence (p={FormatPValue(pValue)} < alpha={alpha}) with healthy SRM balance.";
        }
        else if (isSignificant && absoluteLift < 0.0)
        {
            verdict = "HOLD";
            verdictLabel = "Hold · Regression";
            verdictDetail = $"Statistically significant negative regression ({RoundTo(relativeLiftPercent, 2)}%, p={FormatPValue(pValue)} < alpha={alpha}). Do not ship.";
        }
        else
        {
            verdict = "HOLD";
            verdictLabel = "Hold · Collect Data";
            verdictDetail = $"Inconclusive result at {confidenceLevel}% confidence (p={FormatPValue(pValue)} >= alpha={alpha}; CI [{RoundTo(ciRelLow, 1)}%, {RoundTo(ciRelHigh, 1)}%] crosses 0%).";
        }

        return new AbExperimentResult(
            ControlVisitors: controlVisitors,
            ControlConversions: controlConversions,
            TreatmentVisitors: treatmentVisitors,
            TreatmentConversions: treatmentConversions,
            TotalVisitors: totalVisitors,
            ConfidenceLevel: confidenceLevel,
            Alpha: alpha,
            ZCritical: RoundTo(zCritical, 4),
            ControlRate: RoundTo(controlRate, 6),
            TreatmentRate: RoundTo(treatmentRate, 6),
            ControlRatePercent: RoundTo(controlRate * 100.0, 2),
            TreatmentRatePercent: RoundTo(treatmentRate * 100.0, 2),
            AbsoluteLift: RoundTo(absoluteLift, 6),
            AbsoluteLiftPctPts: RoundTo(absoluteLift * 100.0, 2),
            RelativeLiftPercent: RoundTo(relativeLiftPercent, 2),
            PooledStdError: RoundTo(pooledStdError, 6),
            UnpooledStdError: RoundTo(unpooledStdError, 6),
            ZScore: RoundTo(zScore, 4),
            PValue: RoundTo(pValue, 6),
            IsStatisticallySignificant: isSignificant,
            CiAbsLowPctPts: RoundTo(ciAbsLow * 100.0, 2),
            CiAbsHighPctPts: RoundTo(ciAbsHigh * 100.0, 2),
            CiRelativeLowPercent: RoundTo(ciRelLow, 2),
            CiRelativeHighPercent: RoundTo(ciRelHigh, 2),
            ExpectedTreatmentRatio: RoundTo(expectedTreatmentRatio, 4),
            ObservedTreatmentRatio: RoundTo(observedTreatmentRatio, 4),
            SrmChiSquare: RoundTo(srmChiSquare, 3),
            SrmPValue: RoundTo(srmPValue, 6),
            SrmStatus: srmStatus,
            ObservedPowerPercent: RoundTo(Math.Clamp(observedPower * 100.0, 0.0, 100.0), 1),
            Verdict: verdict,
            VerdictLabel: verdictLabel,
            VerdictDetail: verdictDetail);
    }

    private static string FormatPValue(double p)
    {
        if (p < 0.0001) return "< 0.0001";
        if (p < 0.01) return p.ToString("F4", System.Globalization.CultureInfo.InvariantCulture);
        return p.ToString("F3", System.Globalization.CultureInfo.InvariantCulture);
    }

    private static double RoundTo(double value, int decimals) =>
        Math.Round(value, decimals, MidpointRounding.AwayFromZero);
}
