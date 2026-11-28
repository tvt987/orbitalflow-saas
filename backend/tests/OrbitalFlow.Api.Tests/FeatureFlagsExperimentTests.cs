using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using OrbitalFlow.Api.Contracts;
using OrbitalFlow.Domain.Services;

namespace OrbitalFlow.Api.Tests;

public sealed class FeatureFlagsExperimentTests : IClassFixture<WebApplicationFactory<Program>>
{
    private readonly WebApplicationFactory<Program> _factory;

    public FeatureFlagsExperimentTests(WebApplicationFactory<Program> factory)
    {
        _factory = factory;
    }

    private static HttpRequestMessage WithTenantHeaders(
        HttpMethod method,
        string url,
        string? tenantId,
        string? role,
        object? jsonBody = null)
    {
        var req = new HttpRequestMessage(method, url);
        if (tenantId is not null) req.Headers.Add("X-Tenant-Id", tenantId);
        if (role is not null) req.Headers.Add("X-Role", role);
        if (jsonBody is not null)
        {
            req.Content = JsonContent.Create(jsonBody);
        }
        return req;
    }

    [Fact]
    public void ComputeFnv1a32_MatchesCanonicalReferenceVectorsAndTsBitParity()
    {
        Assert.Equal(0x811C9DC5u, FeatureFlagsExperimentEngine.ComputeFnv1a32(string.Empty));
        Assert.Equal(0xE40C292Cu, FeatureFlagsExperimentEngine.ComputeFnv1a32("a"));
        Assert.Equal(0xBF9CF968u, FeatureFlagsExperimentEngine.ComputeFnv1a32("foobar"));
    }

    [Fact]
    public void NormalCdf_AbramowitzStegunMatchesCanonicalStandardNormalQuantiles()
    {
        Assert.Equal(0.5, FeatureFlagsExperimentEngine.NormalCdf(0.0), precision: 6);
        Assert.Equal(0.975, FeatureFlagsExperimentEngine.NormalCdf(1.9599639845), precision: 5);
        Assert.Equal(0.025, FeatureFlagsExperimentEngine.NormalCdf(-1.9599639845), precision: 5);
        Assert.Equal(0.995, FeatureFlagsExperimentEngine.NormalCdf(2.5758293035), precision: 5);
        Assert.Equal(1.0, FeatureFlagsExperimentEngine.NormalCdf(1.75) + FeatureFlagsExperimentEngine.NormalCdf(-1.75), precision: 6);
    }

    [Fact]
    public void EvaluateCanaryBucket_EnforcesKillSwitchAndTenantRingPrecedence()
    {
        var killed = FeatureFlagsExperimentEngine.EvaluateCanaryBucket(new CanaryEvaluationInput(
            FlagKey: "stripe-tiered-proration",
            TenantId: "org-acme",
            TenantRing: "internal_dogfood",
            TargetRing: "enterprise_ga",
            RolloutPercent: 100,
            Killed: true));
        Assert.Equal("CONTROL", killed.Assignment);
        Assert.Equal("KILL_SWITCH_ACTIVE", killed.Reason);

        var ringExcluded = FeatureFlagsExperimentEngine.EvaluateCanaryBucket(new CanaryEvaluationInput(
            FlagKey: "zero-downtime-schema-v4",
            TenantId: "org-nordic",
            TenantRing: "enterprise_ga",
            TargetRing: "internal_dogfood",
            RolloutPercent: 100,
            Killed: false));
        Assert.Equal("CONTROL", ringExcluded.Assignment);
        Assert.Equal("RING_EXCLUDED", ringExcluded.Reason);

        var dogfoodAllowed = FeatureFlagsExperimentEngine.EvaluateCanaryBucket(new CanaryEvaluationInput(
            FlagKey: "ai-sprint-copilot-v2",
            TenantId: "org-pacific",
            TenantRing: "internal_dogfood",
            TargetRing: "beta_partners",
            RolloutPercent: 100,
            Killed: false));
        Assert.Equal("TREATMENT", dogfoodAllowed.Assignment);
        Assert.Equal("ROLLOUT_FULL", dogfoodAllowed.Reason);
    }

    [Fact]
    public void EvaluateCanaryBucket_PreservesUniform50PercentDistributionAcross2000Tenants()
    {
        var treatmentCount = 0;
        for (var i = 0; i < 2000; i++)
        {
            var eval = FeatureFlagsExperimentEngine.EvaluateCanaryBucket(new CanaryEvaluationInput(
                FlagKey: "redis-lua-voucher-engine",
                TenantId: $"tenant-prod-{i}",
                TenantRing: "enterprise_ga",
                TargetRing: "enterprise_ga",
                RolloutPercent: 50,
                Killed: false));
            if (eval.Assignment == "TREATMENT") treatmentCount++;
        }

        Assert.InRange(treatmentCount, 910, 1090);
    }

    [Fact]
    public async Task EvaluateExperimentEndpoint_WinnerShipPreset_ReturnsShipWithPositiveLiftAndSrmPass()
    {
        using var client = _factory.CreateClient();
        var req = new ExperimentEvaluateRequest(
            ControlVisitors: 12400,
            ControlConversions: 744,
            TreatmentVisitors: 12410,
            TreatmentConversions: 855,
            ConfidenceLevel: 95,
            ExpectedTreatmentRatio: 0.5);

        var res = await client.PostAsJsonAsync("/api/v1/experiments/evaluate", req);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var body = await res.Content.ReadFromJsonAsync<ExperimentEvaluateResponse>();
        Assert.NotNull(body);
        Assert.Null(body.CanaryBucket);
        Assert.Equal(6.0, body.Experiment.ControlRatePercent);
        Assert.Equal(6.89, body.Experiment.TreatmentRatePercent);
        Assert.InRange(body.Experiment.RelativeLiftPercent, 14.7, 14.9);
        Assert.InRange(body.Experiment.PValue, 0.003, 0.005);
        Assert.True(body.Experiment.IsStatisticallySignificant);
        Assert.True(body.Experiment.CiRelativeLowPercent > 0);
        Assert.Equal("SRM_PASS", body.Experiment.SrmStatus);
        Assert.Equal("SHIP", body.Experiment.Verdict);
    }

    [Fact]
    public async Task EvaluateExperimentEndpoint_UnderpoweredNoisePreset_ReturnsHoldWithCiCrossingZero()
    {
        using var client = _factory.CreateClient();
        var req = new ExperimentEvaluateRequest(
            ControlVisitors: 2450,
            ControlConversions: 147,
            TreatmentVisitors: 2460,
            TreatmentConversions: 165,
            ConfidenceLevel: 95);

        var res = await client.PostAsJsonAsync("/api/v1/experiments/evaluate", req);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var body = await res.Content.ReadFromJsonAsync<ExperimentEvaluateResponse>();
        Assert.NotNull(body);
        Assert.InRange(body.Experiment.PValue, 0.29, 0.33);
        Assert.False(body.Experiment.IsStatisticallySignificant);
        Assert.True(body.Experiment.CiRelativeLowPercent < 0);
        Assert.True(body.Experiment.CiRelativeHighPercent > 0);
        Assert.Equal("SRM_PASS", body.Experiment.SrmStatus);
        Assert.Equal("HOLD", body.Experiment.Verdict);
    }

    [Fact]
    public async Task EvaluateExperimentEndpoint_SrmTrafficBugPreset_TriggersSrmAlertOverridingNaivePValue()
    {
        using var client = _factory.CreateClient();
        var req = new ExperimentEvaluateRequest(
            ControlVisitors: 10620,
            ControlConversions: 531,
            TreatmentVisitors: 9380,
            TreatmentConversions: 544,
            ConfidenceLevel: 95);

        var res = await client.PostAsJsonAsync("/api/v1/experiments/evaluate", req);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var body = await res.Content.ReadFromJsonAsync<ExperimentEvaluateResponse>();
        Assert.NotNull(body);
        Assert.True(body.Experiment.PValue < 0.05);
        Assert.True(body.Experiment.SrmChiSquare > 50);
        Assert.True(body.Experiment.SrmPValue < 0.001);
        Assert.Equal("SRM_ALERT", body.Experiment.SrmStatus);
        Assert.Equal("INVESTIGATE_SRM", body.Experiment.Verdict);
    }

    [Fact]
    public async Task EvaluateExperimentEndpoint_SignificantNegativeLift_ReturnsHoldRegression()
    {
        using var client = _factory.CreateClient();
        var req = new ExperimentEvaluateRequest(
            ControlVisitors: 10000,
            ControlConversions: 800,
            TreatmentVisitors: 10020,
            TreatmentConversions: 640,
            ConfidenceLevel: 95);

        var res = await client.PostAsJsonAsync("/api/v1/experiments/evaluate", req);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var body = await res.Content.ReadFromJsonAsync<ExperimentEvaluateResponse>();
        Assert.NotNull(body);
        Assert.True(body.Experiment.RelativeLiftPercent < -15);
        Assert.True(body.Experiment.IsStatisticallySignificant);
        Assert.Equal("HOLD", body.Experiment.Verdict);
        Assert.Contains("Regression", body.Experiment.VerdictLabel, StringComparison.Ordinal);
    }

    [Fact]
    public async Task EvaluateExperimentEndpoint_WidensConfidenceIntervalAcross90_95_99Levels()
    {
        using var client = _factory.CreateClient();

        async Task<AbExperimentResult> EvalAt(int conf)
        {
            var r = await client.PostAsJsonAsync(
                "/api/v1/experiments/evaluate",
                new ExperimentEvaluateRequest(8000, 480, 8020, 545, ConfidenceLevel: conf));
            Assert.Equal(HttpStatusCode.OK, r.StatusCode);
            var payload = await r.Content.ReadFromJsonAsync<ExperimentEvaluateResponse>();
            Assert.NotNull(payload);
            return payload.Experiment;
        }

        var e90 = await EvalAt(90);
        var e95 = await EvalAt(95);
        var e99 = await EvalAt(99);

        var w90 = e90.CiRelativeHighPercent - e90.CiRelativeLowPercent;
        var w95 = e95.CiRelativeHighPercent - e95.CiRelativeLowPercent;
        var w99 = e99.CiRelativeHighPercent - e99.CiRelativeLowPercent;

        Assert.True(w90 < w95);
        Assert.True(w95 < w99);
    }

    [Fact]
    public async Task EvaluateExperimentEndpoint_IncludesDeterministicFnv1aCanaryBucketWhenFlagAndTenantProvided()
    {
        using var client = _factory.CreateClient();
        var req = new ExperimentEvaluateRequest(
            ControlVisitors: 12400,
            ControlConversions: 744,
            TreatmentVisitors: 12410,
            TreatmentConversions: 855,
            ConfidenceLevel: 95,
            FlagKey: "redis-lua-voucher-engine",
            TenantId: "org-acme",
            TenantRing: "enterprise_ga",
            TargetRing: "enterprise_ga",
            RolloutPercent: 50,
            Killed: false);

        var res = await client.PostAsJsonAsync("/api/v1/experiments/evaluate", req);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var body = await res.Content.ReadFromJsonAsync<ExperimentEvaluateResponse>();
        Assert.NotNull(body);
        Assert.NotNull(body.CanaryBucket);
        Assert.Equal("redis-lua-voucher-engine:org-acme", body.CanaryBucket.NormalizedKey);
        Assert.Equal(8, body.CanaryBucket.Fnv1aHashHex.Length);
        Assert.InRange(body.CanaryBucket.HashPercent, 0.0, 99.99);
        Assert.Contains(body.CanaryBucket.Assignment, new[] { "CONTROL", "TREATMENT" });
    }

    [Fact]
    public async Task EvaluateExperimentEndpoint_RejectsInvalidVisitorsConversionsOrConfidenceWith400()
    {
        using var client = _factory.CreateClient();

        var zeroVisitors = await client.PostAsJsonAsync(
            "/api/v1/experiments/evaluate",
            new ExperimentEvaluateRequest(0, 0, 1000, 50));
        Assert.Equal(HttpStatusCode.BadRequest, zeroVisitors.StatusCode);

        var conversionsExceedVisitors = await client.PostAsJsonAsync(
            "/api/v1/experiments/evaluate",
            new ExperimentEvaluateRequest(100, 120, 100, 10));
        Assert.Equal(HttpStatusCode.BadRequest, conversionsExceedVisitors.StatusCode);

        var invalidConfidence = await client.PostAsJsonAsync(
            "/api/v1/experiments/evaluate",
            new ExperimentEvaluateRequest(1000, 50, 1000, 60, ConfidenceLevel: 88));
        Assert.Equal(HttpStatusCode.BadRequest, invalidConfidence.StatusCode);

        var invalidSplitRatio = await client.PostAsJsonAsync(
            "/api/v1/experiments/evaluate",
            new ExperimentEvaluateRequest(1000, 50, 1000, 60, ExpectedTreatmentRatio: 0.99));
        Assert.Equal(HttpStatusCode.BadRequest, invalidSplitRatio.StatusCode);
    }

    [Fact]
    public async Task ListFlagsEndpoint_ReturnsFourSeededEnterpriseFlags()
    {
        using var client = _factory.CreateClient();
        var res = await client.GetAsync("/api/v1/flags");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
        Assert.Equal(4, doc.RootElement.GetProperty("count").GetInt32());
    }

    [Fact]
    public async Task FlagKillSwitchEndpoint_OwnerDropsRolloutToZeroAndAppendsVerifiedSha256AuditEntry()
    {
        using var factory = new WebApplicationFactory<Program>();
        using var client = factory.CreateClient();

        using var req = WithTenantHeaders(
            HttpMethod.Post,
            "/api/v1/flags/stripe-tiered-proration/kill-switch",
            "org-acme",
            "Owner",
            new FlagKillSwitchRequest("Elevated checkout latency observed on canary cohort"));

        var res = await client.SendAsync(req);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var body = await res.Content.ReadFromJsonAsync<FlagKillSwitchResponse>();
        Assert.NotNull(body);
        Assert.Equal("stripe-tiered-proration", body.FlagKey);
        Assert.Equal(80, body.PreviousRolloutPercent);
        Assert.Equal(0, body.RolloutPercent);
        Assert.True(body.Killed);
        Assert.Equal("Owner", body.TriggeredByRole);
        Assert.Equal(64, body.AuditHash.Length);

        using var auditReq = WithTenantHeaders(HttpMethod.Get, "/api/v1/tenants/org-acme/audit/verify", "org-acme", "Viewer");
        var auditRes = await client.SendAsync(auditReq);
        Assert.Equal(HttpStatusCode.OK, auditRes.StatusCode);
        using var auditDoc = JsonDocument.Parse(await auditRes.Content.ReadAsStringAsync());
        Assert.True(auditDoc.RootElement.GetProperty("valid").GetBoolean());
        var entries = auditDoc.RootElement.GetProperty("entries");
        var last = entries[entries.GetArrayLength() - 1];
        Assert.Equal("flag.kill_switch_activated", last.GetProperty("action").GetString());
        Assert.Equal("allowed", last.GetProperty("outcome").GetString());
    }

    [Fact]
    public async Task FlagKillSwitchEndpoint_AdminTriggersKillSwitchSuccessfully()
    {
        using var factory = new WebApplicationFactory<Program>();
        using var client = factory.CreateClient();

        using var req = WithTenantHeaders(
            HttpMethod.Post,
            "/api/v1/flags/redis-lua-voucher-engine/kill-switch",
            "org-acme",
            "Admin",
            new FlagKillSwitchRequest("Emergency rollback"));

        var res = await client.SendAsync(req);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<FlagKillSwitchResponse>();
        Assert.NotNull(body);
        Assert.Equal(0, body.RolloutPercent);
        Assert.True(body.Killed);
        Assert.Equal("Admin", body.TriggeredByRole);
    }

    [Fact]
    public async Task FlagKillSwitchEndpoint_BlocksViewerBillingViewerAndEngineerWith403AndLogsDeniedAudit()
    {
        using var factory = new WebApplicationFactory<Program>();
        using var client = factory.CreateClient();

        foreach (var blockedRole in new[] { "Viewer", "Billing Viewer", "Engineer", "Member" })
        {
            using var req = WithTenantHeaders(
                HttpMethod.Post,
                "/api/v1/flags/redis-lua-voucher-engine/kill-switch",
                "org-acme",
                blockedRole,
                new FlagKillSwitchRequest());

            var res = await client.SendAsync(req);
            Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);

            var err = await res.Content.ReadFromJsonAsync<PolicyErrorResponse>();
            Assert.NotNull(err);
            Assert.Equal("INSUFFICIENT_ROLE", err.ReasonCode);
            Assert.Equal(["Admin", "Owner"], err.RequiredRoles);
        }

        using var auditReq = WithTenantHeaders(HttpMethod.Get, "/api/v1/tenants/org-acme/audit/verify", "org-acme", "Viewer");
        var auditRes = await client.SendAsync(auditReq);
        using var auditDoc = JsonDocument.Parse(await auditRes.Content.ReadAsStringAsync());
        Assert.True(auditDoc.RootElement.GetProperty("valid").GetBoolean());
        var entries = auditDoc.RootElement.GetProperty("entries");
        var last = entries[entries.GetArrayLength() - 1];
        Assert.Equal("rbac.denied.flag:manage", last.GetProperty("action").GetString());
        Assert.Equal("denied", last.GetProperty("outcome").GetString());
    }

    [Fact]
    public async Task FlagKillSwitchEndpoint_Returns404ForUnknownFlagKey()
    {
        using var client = _factory.CreateClient();
        using var req = WithTenantHeaders(
            HttpMethod.Post,
            "/api/v1/flags/non-existent-flag/kill-switch",
            "org-acme",
            "Owner",
            new FlagKillSwitchRequest());

        var res = await client.SendAsync(req);
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
    }
}
