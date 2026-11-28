using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using OrbitalFlow.Api.Contracts;
using OrbitalFlow.Domain.Entities;
using OrbitalFlow.Domain.Services;

namespace OrbitalFlow.Api.Tests;

public sealed class OrbitalFlowApiIntegrationTests : IClassFixture<WebApplicationFactory<Program>>
{
    private readonly WebApplicationFactory<Program> _factory;

    public OrbitalFlowApiIntegrationTests(WebApplicationFactory<Program> factory)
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
    public async Task HealthEndpoint_ReturnsHealthyNet10Status()
    {
        using var client = _factory.CreateClient();
        var response = await client.GetAsync("/health");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal("healthy", doc.RootElement.GetProperty("status").GetString());
        Assert.Equal("5.0.0", doc.RootElement.GetProperty("version").GetString());
        Assert.Equal(".NET 10", doc.RootElement.GetProperty("runtime").GetString());
    }

    [Fact]
    public async Task OpenApiEndpoint_ServesValidV1JsonDocument()
    {
        using var client = _factory.CreateClient();
        var response = await client.GetAsync("/openapi/v1.json");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var paths = doc.RootElement.GetProperty("paths");
        Assert.True(paths.TryGetProperty("/health", out _));
        Assert.True(paths.TryGetProperty("/api/v1/tenants/{tenantId}/issues", out _));
        Assert.True(paths.TryGetProperty("/api/v1/tenants/{tenantId}/gantt/cpm", out _));
        Assert.True(paths.TryGetProperty("/api/v1/tenants/{tenantId}/billing/prorate", out _));
        Assert.True(paths.TryGetProperty("/api/v1/tenants/{tenantId}/webhooks/sign", out _));
        Assert.True(paths.TryGetProperty("/api/v1/tenants/{tenantId}/audit/verify", out _));
        Assert.True(paths.TryGetProperty("/api/v1/sprints/forecast", out _));
        Assert.True(paths.TryGetProperty("/api/v1/webhooks/dlq/{eventId}/replay", out _));
        Assert.True(paths.TryGetProperty("/api/v1/experiments/evaluate", out _));
        Assert.True(paths.TryGetProperty("/api/v1/flags", out _));
        Assert.True(paths.TryGetProperty("/api/v1/flags/{flagKey}/kill-switch", out _));
    }

    [Fact]
    public async Task GetIssues_WithMatchingTenantHeader_ReturnsScopedTenantIssuesOnly()
    {
        using var client = _factory.CreateClient();
        using var req = WithTenantHeaders(HttpMethod.Get, "/api/v1/tenants/org-acme/issues", "org-acme", "Viewer");
        var res = await client.SendAsync(req);

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
        var issues = doc.RootElement.GetProperty("issues");
        Assert.True(issues.GetArrayLength() >= 6);
        foreach (var item in issues.EnumerateArray())
        {
            Assert.Equal("org-acme", item.GetProperty("tenantId").GetString());
        }
    }

    [Fact]
    public async Task GetIssues_WithCrossTenantHeader_Returns403TenantMismatch()
    {
        using var client = _factory.CreateClient();
        using var req = WithTenantHeaders(HttpMethod.Get, "/api/v1/tenants/org-acme/issues", "org-nordic", "Owner");
        var res = await client.SendAsync(req);

        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
        var body = await res.Content.ReadFromJsonAsync<PolicyErrorResponse>();
        Assert.NotNull(body);
        Assert.Equal("TENANT_MISMATCH", body.ReasonCode);
    }

    [Fact]
    public async Task GetIssues_WithoutTenantHeader_Returns403Forbidden()
    {
        using var client = _factory.CreateClient();
        using var req = WithTenantHeaders(HttpMethod.Get, "/api/v1/tenants/org-acme/issues", null, "Owner");
        var res = await client.SendAsync(req);

        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
    }

    [Fact]
    public async Task PostIssue_AsViewerRole_Returns403ForbiddenAndLogsAuditDenial()
    {
        using var factory = new WebApplicationFactory<Program>();
        using var client = factory.CreateClient();

        var payload = new CreateIssueRequest("Unauthorized mutation", "Should be blocked", "Viewer", "high", 3, 2);
        using var postReq = WithTenantHeaders(HttpMethod.Post, "/api/v1/tenants/org-acme/issues", "org-acme", "Viewer", payload);
        var postRes = await client.SendAsync(postReq);

        Assert.Equal(HttpStatusCode.Forbidden, postRes.StatusCode);
        var error = await postRes.Content.ReadFromJsonAsync<PolicyErrorResponse>();
        Assert.NotNull(error);
        Assert.Equal("INSUFFICIENT_ROLE", error.ReasonCode);
        Assert.Contains("Member", error.RequiredRoles);

        using var auditReq = WithTenantHeaders(HttpMethod.Get, "/api/v1/tenants/org-acme/audit/verify", "org-acme", "Viewer");
        var auditRes = await client.SendAsync(auditReq);
        Assert.Equal(HttpStatusCode.OK, auditRes.StatusCode);

        using var auditDoc = JsonDocument.Parse(await auditRes.Content.ReadAsStringAsync());
        Assert.True(auditDoc.RootElement.GetProperty("valid").GetBoolean());
        var entries = auditDoc.RootElement.GetProperty("entries");
        var lastEntry = entries[entries.GetArrayLength() - 1];
        Assert.Equal("denied", lastEntry.GetProperty("outcome").GetString());
        Assert.Equal("rbac.denied.issue:write", lastEntry.GetProperty("action").GetString());
    }

    [Fact]
    public async Task PostIssue_AsMemberRole_CreatesIssueWithIncrementedKeyAndPersists()
    {
        using var factory = new WebApplicationFactory<Program>();
        using var client = factory.CreateClient();

        var payload = new CreateIssueRequest(
            Title: "Add OpenTelemetry OTLP trace exporter",
            Description: "## Spec\nExport traces to Grafana Tempo.",
            Assignee: "T. Van Tinh",
            Priority: "urgent",
            StoryPoints: 8,
            DurationDays: 3,
            Dependencies: ["acm-104"]);

        using var postReq = WithTenantHeaders(HttpMethod.Post, "/api/v1/tenants/org-acme/issues", "org-acme", "Member", payload);
        var postRes = await client.SendAsync(postReq);

        Assert.Equal(HttpStatusCode.Created, postRes.StatusCode);
        var created = await postRes.Content.ReadFromJsonAsync<SprintIssue>();
        Assert.NotNull(created);
        Assert.Equal("ACM-107", created.Key);
        Assert.Equal("org-acme", created.TenantId);
        Assert.Equal(8, created.StoryPoints);
        Assert.Equal("backlog", created.Status);
    }

    [Fact]
    public async Task PostIssue_WithEmptyTitle_Returns400BadRequest()
    {
        using var client = _factory.CreateClient();
        var payload = new CreateIssueRequest("   ", null, "Tinh", "medium", 3, 2);
        using var req = WithTenantHeaders(HttpMethod.Post, "/api/v1/tenants/org-acme/issues", "org-acme", "Owner", payload);
        var res = await client.SendAsync(req);

        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task GetGanttCpm_ComputesExactCriticalPathFloatAndEdges()
    {
        using var factory = new WebApplicationFactory<Program>();
        using var client = factory.CreateClient();
        using var req = WithTenantHeaders(HttpMethod.Get, "/api/v1/tenants/org-acme/gantt/cpm", "org-acme", "Viewer");
        var res = await client.SendAsync(req);

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var cpm = await res.Content.ReadFromJsonAsync<CpmScheduleResult>();
        Assert.NotNull(cpm);
        Assert.False(cpm.HasCycle);
        Assert.Equal(14, cpm.ProjectDurationDays);
        Assert.Equal(["ACM-101", "ACM-102", "ACM-104", "ACM-106"], cpm.CriticalPathKeys);
        Assert.Equal(4, cpm.CriticalTaskCount);
        Assert.True(cpm.DependencyEdges.Count >= 6);
        Assert.Contains(cpm.DependencyEdges, e => e.FromKey == "ACM-101" && e.ToKey == "ACM-102" && e.IsCriticalEdge);
        Assert.Contains(cpm.DependencyEdges, e => e.FromKey == "ACM-101" && e.ToKey == "ACM-103" && !e.IsCriticalEdge);
    }

    [Fact]
    public void CpmScheduler_DetectsCircularDependencyCycles()
    {
        var cyclicIssues = new List<SprintIssue>
        {
            new("t1", "CYC-1", "org-acme", "Task A", "", "Tinh", "backlog", "high", 3, 2, ["t2"], [], []),
            new("t2", "CYC-2", "org-acme", "Task B", "", "Tinh", "backlog", "high", 3, 2, ["t1"], [], [])
        };

        var result = CpmScheduler.Compute(cyclicIssues);
        Assert.True(result.HasCycle);
        Assert.Equal(2, result.CycleTaskIds.Count);
        Assert.Equal(0, result.ProjectDurationDays);
    }

    [Fact]
    public async Task BillingProrateEndpoint_ComputesExactIntegerCentGraduatedUsageAndProration()
    {
        using var client = _factory.CreateClient();
        var body = new BillingProrateRequest(
            PlanId: "growth",
            CurrentSeats: 18,
            TargetSeats: 24,
            DaysRemaining: 14,
            DaysInCycle: 30,
            ApiCallsCount: 1_420_000,
            TaxRatePercent: 20m,
            TaxLabel: "UK VAT",
            CouponCode: "SCALE10");

        using var req = WithTenantHeaders(HttpMethod.Post, "/api/v1/tenants/org-acme/billing/prorate", "org-acme", "Owner", body);
        var res = await client.SendAsync(req);

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var report = await res.Content.ReadFromJsonAsync<BillingProrationReport>();
        Assert.NotNull(report);

        // Base seats: 18 * 5900 = 106,200 cents
        Assert.Equal(106_200, report.BaseSeatSubtotalCents);
        // Proration: 6 * 5900 * (14/30) = +16,520 cents
        Assert.True(report.Proration.HasChange);
        Assert.Equal(6, report.Proration.SeatDelta);
        Assert.Equal(16_520, report.Proration.NetProrationCents);
        // Usage: 100k*0 + 900k*0.002 ($1,800 = 180,000c) + 420k*0.0012 ($504 = 50,400c) = 230,400 cents
        Assert.Equal(230_400, report.UsageSubtotalCents);
        Assert.Equal(353_120, report.SubtotalCents);
        // SCALE10 = 10% of 353,120 = 35,312 cents
        Assert.Equal("SCALE10", report.AppliedCouponCode);
        Assert.Equal(35_312, report.DiscountCents);
        Assert.Equal(317_808, report.TaxableAmountCents);
        // 20% UK VAT = 63,562 cents
        Assert.Equal(63_562, report.TaxCents);
        Assert.Equal(381_370, report.TotalDueCents);
    }

    [Fact]
    public async Task BillingProrateEndpoint_SupportsSeatDowngradeAndCappedOrbit20Coupon()
    {
        using var client = _factory.CreateClient();
        var body = new BillingProrateRequest(
            PlanId: "enterprise",
            CurrentSeats: 100,
            TargetSeats: 80,
            DaysRemaining: 15,
            DaysInCycle: 30,
            ApiCallsCount: 500_000,
            TaxRatePercent: 0m,
            TaxLabel: "Reverse Charge",
            CouponCode: "ORBIT20");

        using var req = WithTenantHeaders(HttpMethod.Post, "/api/v1/tenants/org-nordic/billing/prorate", "org-nordic", "Admin", body);
        var res = await client.SendAsync(req);

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var report = await res.Content.ReadFromJsonAsync<BillingProrationReport>();
        Assert.NotNull(report);
        Assert.Equal(-20, report.Proration.SeatDelta);
        Assert.Equal(-99_000, report.Proration.NetProrationCents);
        // ORBIT20 capped at $1,500 (150,000 cents)
        Assert.Equal(150_000, report.DiscountCents);
    }

    [Fact]
    public async Task WebhookSignEndpoint_ProducesRealRfc2104HmacSha256Signature()
    {
        using var client = _factory.CreateClient();
        const string payloadJson = "{\"event\":\"invoice.paid\",\"total_cents\":381370}";
        const long ts = 1795779900;

        var signReqBody = new WebhookSignRequest("invoice.paid", payloadJson, ts);
        using var req = WithTenantHeaders(HttpMethod.Post, "/api/v1/tenants/org-acme/webhooks/sign", "org-acme", "Member", signReqBody);
        var res = await client.SendAsync(req);

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var signed = await res.Content.ReadFromJsonAsync<WebhookSignResponse>();
        Assert.NotNull(signed);
        Assert.True(signed.Verified);
        Assert.Equal(ts, signed.TimestampUnix);

        // Independently verify HMAC-SHA256 using raw .NET cryptography
        const string acmeSecret = "whsec_acme_live_9f8a7c6b5d4e3f2a1b0c9d8e7f6a5b4c";
        var expectedHex = Convert.ToHexStringLower(
            HMACSHA256.HashData(
                Encoding.UTF8.GetBytes(acmeSecret),
                Encoding.UTF8.GetBytes($"{ts}.{payloadJson}")));

        Assert.Equal(expectedHex, signed.SignatureHex);
        Assert.Equal($"t={ts},v1={expectedHex}", signed.SignatureHeader);
    }

    [Fact]
    public async Task WebhookSignEndpoint_BlocksViewerRoleWith403()
    {
        using var client = _factory.CreateClient();
        var body = new WebhookSignRequest("invoice.paid", "{\"ok\":true}", 1795779900);
        using var req = WithTenantHeaders(HttpMethod.Post, "/api/v1/tenants/org-acme/webhooks/sign", "org-acme", "Viewer", body);
        var res = await client.SendAsync(req);

        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
    }

    [Fact]
    public void WebhookSigner_RejectsTamperedPayloadAndStaleReplayTimestamp()
    {
        const string secret = "whsec_test_secret_12345";
        const string payload = "{\"amount\":5000}";
        const long issuedAt = 1795780000;

        var signed = WebhookSigner.Sign(secret, payload, issuedAt);

        var ok = WebhookSigner.Verify(secret, payload, signed.SignatureHeader, issuedAt + 60);
        Assert.True(ok.Valid);
        Assert.Equal("VERIFIED", ok.Reason);

        var tampered = WebhookSigner.Verify(secret, "{\"amount\":99999}", signed.SignatureHeader, issuedAt + 60);
        Assert.False(tampered.Valid);
        Assert.Equal("SIGNATURE_MISMATCH", tampered.Reason);

        var replayed = WebhookSigner.Verify(secret, payload, signed.SignatureHeader, issuedAt + 600, toleranceSeconds: 300);
        Assert.False(replayed.Valid);
        Assert.Equal("TIMESTAMP_OUT_OF_TOLERANCE", replayed.Reason);
    }

    [Fact]
    public async Task AuditVerifyEndpoint_ReturnsValidSha256ChainAfterMultipleOperations()
    {
        using var factory = new WebApplicationFactory<Program>();
        using var client = factory.CreateClient();

        // Trigger a valid creation and a signed webhook to grow the hash chain
        using var createReq = WithTenantHeaders(
            HttpMethod.Post,
            "/api/v1/tenants/org-pacific/issues",
            "org-pacific",
            "Admin",
            new CreateIssueRequest("POS Redis cluster failover drill", null, "M. Tran", "high", 5, 2));
        var createRes = await client.SendAsync(createReq);
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);

        using var verifyReq = WithTenantHeaders(HttpMethod.Get, "/api/v1/tenants/org-pacific/audit/verify", "org-pacific", "Viewer");
        var verifyRes = await client.SendAsync(verifyReq);
        Assert.Equal(HttpStatusCode.OK, verifyRes.StatusCode);

        using var doc = JsonDocument.Parse(await verifyRes.Content.ReadAsStringAsync());
        Assert.True(doc.RootElement.GetProperty("valid").GetBoolean());
        Assert.True(doc.RootElement.GetProperty("totalEntries").GetInt32() >= 3);
        Assert.Equal(64, doc.RootElement.GetProperty("latestHash").GetString()!.Length);
    }

    [Fact]
    public void AuditHashChainLedger_DetectsPayloadTamperingAndBrokenPrevHashLink()
    {
        var chain = new List<AuditEntry>();
        AuditHashChainLedger.Append(chain, "org-acme", "claire", "Owner", "a1", "governance", "t1", "allowed", "First");
        AuditHashChainLedger.Append(chain, "org-acme", "tinh", "Admin", "a2", "delivery", "ACM-101", "allowed", "Second");
        AuditHashChainLedger.Append(chain, "org-acme", "tinh", "Admin", "a3", "billing", "INV-1", "allowed", "Third");

        Assert.True(AuditHashChainLedger.Verify(chain).Valid);

        // Tamper payload detail of entry #2
        var tamperedPayload = chain.ToList();
        tamperedPayload[1] = tamperedPayload[1] with { Detail = "FORGED DETAIL" };
        var payloadReport = AuditHashChainLedger.Verify(tamperedPayload);
        Assert.False(payloadReport.Valid);
        Assert.Equal(1, payloadReport.BrokenAtIndex);
        Assert.Contains("mismatch", payloadReport.Reason, StringComparison.OrdinalIgnoreCase);

        // Break prevHash link on entry #3
        var brokenLink = chain.ToList();
        brokenLink[2] = brokenLink[2] with { PrevHash = AuditHashChainLedger.GenesisHash };
        var linkReport = AuditHashChainLedger.Verify(brokenLink);
        Assert.False(linkReport.Valid);
        Assert.Equal(2, linkReport.BrokenAtIndex);
        Assert.Contains("prevHash", linkReport.Reason, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void RbacPolicyEvaluator_EnforcesRoleHierarchyAndTenantIsolationDeterministically()
    {
        Assert.True(RbacPolicyEvaluator.Evaluate("org-acme", "org-acme", "Owner", "org:settings").Allowed);
        Assert.False(RbacPolicyEvaluator.Evaluate("org-acme", "org-acme", "Admin", "org:settings").Allowed);
        Assert.True(RbacPolicyEvaluator.Evaluate("org-acme", "org-acme", "Admin", "billing:manage").Allowed);
        Assert.False(RbacPolicyEvaluator.Evaluate("org-acme", "org-acme", "Member", "billing:manage").Allowed);
        Assert.True(RbacPolicyEvaluator.Evaluate("org-acme", "org-acme", "Member", "issue:write").Allowed);
        Assert.False(RbacPolicyEvaluator.Evaluate("org-acme", "org-acme", "Viewer", "issue:write").Allowed);

        var mismatch = RbacPolicyEvaluator.Evaluate("org-pacific", "org-acme", "Owner", "issue:read");
        Assert.False(mismatch.Allowed);
        Assert.Equal("TENANT_MISMATCH", mismatch.ReasonCode);
    }

    // --- v3.0 Monte Carlo Sprint Delivery Forecast & Webhook DLQ Replay Tests ---

    [Fact]
    public async Task SprintForecastEndpoint_ReturnsDeterministic500RunP50P85P95AndHistogram()
    {
        using var client = _factory.CreateClient();
        var reqBody = new SprintForecastRequest(
            RemainingStoryPoints: 135,
            HistoricalThroughputs: [21, 24, 27, 23, 29, 25, 31, 22, 26, 28],
            ScopeCreepPercent: 10,
            TeamCapacityPercent: 0,
            Iterations: 500,
            SprintLengthDays: 14,
            Seed: 20261127,
            StartDateIso: "2026-11-30");

        var res = await client.PostAsJsonAsync("/api/v1/sprints/forecast", reqBody);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var result = await res.Content.ReadFromJsonAsync<MonteCarloForecastResult>();
        Assert.NotNull(result);
        Assert.Equal(500, result.Iterations);
        Assert.Equal(20261127u, result.Seed);
        Assert.Equal(149, result.EffectiveStoryPoints);
        Assert.True(result.MinSprints <= result.P50.Sprints);
        Assert.True(result.P50.Sprints <= result.P85.Sprints);
        Assert.True(result.P85.Sprints <= result.P95.Sprints);
        Assert.True(result.P95.Sprints <= result.MaxSprints);
        Assert.Equal(500, result.Histogram.Sum(b => b.Count));
        Assert.Equal(100.0, result.Histogram[^1].CumulativeProbabilityPercent);
    }

    [Fact]
    public async Task SprintForecastEndpoint_IdenticalSeedProducesBitIdenticalResults()
    {
        using var client = _factory.CreateClient();
        var reqBody = new SprintForecastRequest(
            RemainingStoryPoints: 140,
            ScopeCreepPercent: 15,
            TeamCapacityPercent: -10,
            Iterations: 500,
            Seed: 88442211,
            StartDateIso: "2026-11-30");

        var res1 = await client.PostAsJsonAsync("/api/v1/sprints/forecast", reqBody);
        var res2 = await client.PostAsJsonAsync("/api/v1/sprints/forecast", reqBody);

        var f1 = await res1.Content.ReadFromJsonAsync<MonteCarloForecastResult>();
        var f2 = await res2.Content.ReadFromJsonAsync<MonteCarloForecastResult>();
        Assert.NotNull(f1);
        Assert.NotNull(f2);
        Assert.Equal(f1.P50, f2.P50);
        Assert.Equal(f1.P85, f2.P85);
        Assert.Equal(f1.P95, f2.P95);
        Assert.Equal(f1.Histogram.Count, f2.Histogram.Count);
    }

    [Fact]
    public async Task SprintForecastEndpoint_HigherScopeCreepStrictlyIncreasesForecastDuration()
    {
        using var client = _factory.CreateClient();
        var baselineReq = new SprintForecastRequest(135, ScopeCreepPercent: 0, TeamCapacityPercent: 0, Seed: 20261127);
        var creptReq = new SprintForecastRequest(135, ScopeCreepPercent: 40, TeamCapacityPercent: 0, Seed: 20261127);

        var baseResult = await (await client.PostAsJsonAsync("/api/v1/sprints/forecast", baselineReq))
            .Content.ReadFromJsonAsync<MonteCarloForecastResult>();
        var creptResult = await (await client.PostAsJsonAsync("/api/v1/sprints/forecast", creptReq))
            .Content.ReadFromJsonAsync<MonteCarloForecastResult>();

        Assert.NotNull(baseResult);
        Assert.NotNull(creptResult);
        Assert.True(creptResult.EffectiveStoryPoints > baseResult.EffectiveStoryPoints);
        Assert.True(creptResult.P50.Sprints > baseResult.P50.Sprints);
        Assert.True(creptResult.P85.Days > baseResult.P85.Days);
        Assert.True(creptResult.P95.Days > baseResult.P95.Days);
    }

    [Fact]
    public async Task SprintForecastEndpoint_HigherTeamCapacityStrictlyReducesForecastDuration()
    {
        using var client = _factory.CreateClient();
        var slowReq = new SprintForecastRequest(135, ScopeCreepPercent: 0, TeamCapacityPercent: -20, Seed: 20261127);
        var fastReq = new SprintForecastRequest(135, ScopeCreepPercent: 0, TeamCapacityPercent: 30, Seed: 20261127);

        var slowResult = await (await client.PostAsJsonAsync("/api/v1/sprints/forecast", slowReq))
            .Content.ReadFromJsonAsync<MonteCarloForecastResult>();
        var fastResult = await (await client.PostAsJsonAsync("/api/v1/sprints/forecast", fastReq))
            .Content.ReadFromJsonAsync<MonteCarloForecastResult>();

        Assert.NotNull(slowResult);
        Assert.NotNull(fastResult);
        Assert.True(fastResult.EffectiveMeanVelocity > slowResult.EffectiveMeanVelocity);
        Assert.True(fastResult.P50.Days < slowResult.P50.Days);
        Assert.True(fastResult.P85.Days < slowResult.P85.Days);
        Assert.True(fastResult.P95.Days < slowResult.P95.Days);
    }

    [Fact]
    public async Task SprintForecastEndpoint_RejectsInvalidStoryPointsOrOutOfRangeSlidersWith400()
    {
        using var client = _factory.CreateClient();
        var badPoints = await client.PostAsJsonAsync("/api/v1/sprints/forecast", new SprintForecastRequest(0));
        Assert.Equal(HttpStatusCode.BadRequest, badPoints.StatusCode);

        var badScope = await client.PostAsJsonAsync("/api/v1/sprints/forecast", new SprintForecastRequest(100, ScopeCreepPercent: 150));
        Assert.Equal(HttpStatusCode.BadRequest, badScope.StatusCode);

        var badCap = await client.PostAsJsonAsync("/api/v1/sprints/forecast", new SprintForecastRequest(100, TeamCapacityPercent: -80));
        Assert.Equal(HttpStatusCode.BadRequest, badCap.StatusCode);
    }

    [Fact]
    public async Task WebhookDlqListEndpoint_ReturnsSeededStripeSlackGitHubDeliveries()
    {
        using var client = _factory.CreateClient();
        var res = await client.GetAsync("/api/v1/webhooks/dlq?tenantId=org-acme");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
        Assert.True(doc.RootElement.GetProperty("count").GetInt32() >= 4);
        Assert.True(doc.RootElement.GetProperty("dlqCount").GetInt32() >= 3);
    }

    [Fact]
    public async Task WebhookDlqReplayEndpoint_OwnerReplaysFailedEventWithFreshVerifiedHmacSignature()
    {
        using var factory = new WebApplicationFactory<Program>();
        using var client = factory.CreateClient();
        const long replayTs = 1795795000;

        using var req = WithTenantHeaders(
            HttpMethod.Post,
            "/api/v1/webhooks/dlq/dlq_str_9101/replay",
            "org-acme",
            "Owner",
            new WebhookDlqReplayRequest(replayTs));

        var res = await client.SendAsync(req);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var body = await res.Content.ReadFromJsonAsync<WebhookDlqReplayResponse>();
        Assert.NotNull(body);
        Assert.Equal("dlq_str_9101", body.EventId);
        Assert.Equal("stripe", body.Provider);
        Assert.Equal("replayed", body.QueueStatus);
        Assert.Equal(200, body.HttpStatus);
        Assert.Equal("200 OK", body.StatusLabel);
        Assert.True(body.SignatureVerified);
        Assert.Equal(replayTs, body.TimestampUnix);
        Assert.Equal(64, body.SignatureHex.Length);
        Assert.StartsWith($"t={replayTs},v1=", body.SignatureHeader);
        Assert.Equal(4, body.AttemptCount);
    }

    [Fact]
    public async Task WebhookDlqReplayEndpoint_AdminReplaysTimeoutGitHubEventAndLogsAuditAllowed()
    {
        using var factory = new WebApplicationFactory<Program>();
        using var client = factory.CreateClient();

        using var req = WithTenantHeaders(
            HttpMethod.Post,
            "/api/v1/webhooks/dlq/dlq_ghb_9103/replay",
            "org-acme",
            "Admin",
            new WebhookDlqReplayRequest(1795795200));

        var res = await client.SendAsync(req);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var body = await res.Content.ReadFromJsonAsync<WebhookDlqReplayResponse>();
        Assert.NotNull(body);
        Assert.Equal("github", body.Provider);
        Assert.Equal("replayed", body.QueueStatus);
        Assert.Equal("Admin", body.ReplayedByRole);
        Assert.True(body.SignatureVerified);

        using var auditReq = WithTenantHeaders(HttpMethod.Get, "/api/v1/tenants/org-acme/audit/verify", "org-acme", "Viewer");
        var auditRes = await client.SendAsync(auditReq);
        using var auditDoc = JsonDocument.Parse(await auditRes.Content.ReadAsStringAsync());
        Assert.True(auditDoc.RootElement.GetProperty("valid").GetBoolean());
        var entries = auditDoc.RootElement.GetProperty("entries");
        var last = entries[entries.GetArrayLength() - 1];
        Assert.Equal("webhook.dlq_replayed", last.GetProperty("action").GetString());
        Assert.Equal("allowed", last.GetProperty("outcome").GetString());
    }

    [Fact]
    public async Task WebhookDlqReplayEndpoint_BlocksViewerAndBillingViewerWith403AndLogsDeniedAudit()
    {
        using var factory = new WebApplicationFactory<Program>();
        using var client = factory.CreateClient();

        foreach (var viewerRole in new[] { "Viewer", "Billing Viewer" })
        {
            using var req = WithTenantHeaders(
                HttpMethod.Post,
                "/api/v1/webhooks/dlq/dlq_str_9101/replay",
                "org-acme",
                viewerRole,
                new WebhookDlqReplayRequest(1795795300));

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
        Assert.Equal("rbac.denied.webhook:dlq_replay", last.GetProperty("action").GetString());
        Assert.Equal("denied", last.GetProperty("outcome").GetString());
    }

    [Fact]
    public async Task WebhookDlqReplayEndpoint_BlocksEngineerAndMemberWith403Forbidden()
    {
        using var client = _factory.CreateClient();

        foreach (var engRole in new[] { "Engineer", "Member" })
        {
            using var req = WithTenantHeaders(
                HttpMethod.Post,
                "/api/v1/webhooks/dlq/dlq_slk_9102/replay",
                "org-acme",
                engRole,
                new WebhookDlqReplayRequest(1795795400));

            var res = await client.SendAsync(req);
            Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);

            var err = await res.Content.ReadFromJsonAsync<PolicyErrorResponse>();
            Assert.NotNull(err);
            Assert.Equal("INSUFFICIENT_ROLE", err.ReasonCode);
            Assert.Equal(["Admin", "Owner"], err.RequiredRoles);
        }
    }

    [Fact]
    public async Task WebhookDlqReplayEndpoint_Returns404ForUnknownEventId()
    {
        using var client = _factory.CreateClient();
        using var req = WithTenantHeaders(
            HttpMethod.Post,
            "/api/v1/webhooks/dlq/dlq_does_not_exist/replay",
            "org-acme",
            "Owner",
            new WebhookDlqReplayRequest());

        var res = await client.SendAsync(req);
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
    }

    [Fact]
    public async Task WebhookDlqReplayEndpoint_RejectsCrossTenantHeaderMismatchWith403()
    {
        using var client = _factory.CreateClient();
        using var req = WithTenantHeaders(
            HttpMethod.Post,
            "/api/v1/webhooks/dlq/dlq_str_9101/replay",
            "org-nordic",
            "Owner",
            new WebhookDlqReplayRequest());

        var res = await client.SendAsync(req);
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);

        var err = await res.Content.ReadFromJsonAsync<PolicyErrorResponse>();
        Assert.NotNull(err);
        Assert.Equal("TENANT_MISMATCH", err.ReasonCode);
    }
}
