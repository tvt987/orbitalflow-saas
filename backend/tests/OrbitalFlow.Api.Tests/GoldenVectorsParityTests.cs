using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using OrbitalFlow.Api.Contracts;
using OrbitalFlow.Domain.Entities;
using OrbitalFlow.Domain.Services;

namespace OrbitalFlow.Api.Tests;

public sealed class GoldenVectorsParityTests : IClassFixture<WebApplicationFactory<Program>>
{
    private readonly WebApplicationFactory<Program> _factory;

    public GoldenVectorsParityTests(WebApplicationFactory<Program> factory)
    {
        _factory = factory;
    }

    private static JsonDocument LoadGoldenVectors()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            var candidate = Path.Combine(dir.FullName, "tests", "golden_vectors.json");
            if (File.Exists(candidate) && File.Exists(Path.Combine(dir.FullName, "package.json")))
            {
                return JsonDocument.Parse(File.ReadAllText(candidate));
            }
            dir = dir.Parent;
        }
        throw new FileNotFoundException("Could not locate shared tests/golden_vectors.json from test base directory.");
    }

    public static IEnumerable<object[]> GetKahnCpmVectorIds()
    {
        using var doc = LoadGoldenVectors();
        foreach (var vec in doc.RootElement.GetProperty("kahnAndCpmVectors").EnumerateArray())
        {
            yield return [vec.GetProperty("id").GetString()!];
        }
    }

    public static IEnumerable<object[]> GetLittlesLawVectorIds()
    {
        using var doc = LoadGoldenVectors();
        foreach (var vec in doc.RootElement.GetProperty("littlesLawWipVectors").EnumerateArray())
        {
            yield return [vec.GetProperty("id").GetString()!];
        }
    }

    public static IEnumerable<object[]> GetMonteCarloScenarioIds()
    {
        using var doc = LoadGoldenVectors();
        foreach (var sc in doc.RootElement.GetProperty("monteCarloVectors").GetProperty("scenarios").EnumerateArray())
        {
            yield return [sc.GetProperty("id").GetString()!];
        }
    }

    public static IEnumerable<object[]> GetRbacEvaluationIndices()
    {
        using var doc = LoadGoldenVectors();
        var len = doc.RootElement.GetProperty("rbacAndTenantIsolationVectors").GetProperty("evaluations").GetArrayLength();
        for (var i = 0; i < len; i++)
        {
            yield return [i];
        }
    }

    [Fact]
    public void SharedGoldenVectors_SchemaAndCountsAreValid()
    {
        using var doc = LoadGoldenVectors();
        Assert.Equal("wave11.orbitalflow.golden.v1", doc.RootElement.GetProperty("schemaVersion").GetString());
        Assert.True(doc.RootElement.GetProperty("kahnAndCpmVectors").GetArrayLength() >= 5);
        Assert.True(doc.RootElement.GetProperty("littlesLawWipVectors").GetArrayLength() >= 4);
    }

    [Theory]
    [MemberData(nameof(GetKahnCpmVectorIds))]
    public void KahnTopologicalSortAndCpmSchedule_MatchesSharedGoldenVector(string vectorId)
    {
        using var doc = LoadGoldenVectors();
        var vec = doc.RootElement.GetProperty("kahnAndCpmVectors")
            .EnumerateArray()
            .First(v => v.GetProperty("id").GetString() == vectorId);

        var issues = new List<SprintIssue>();
        foreach (var t in vec.GetProperty("tasks").EnumerateArray())
        {
            var deps = t.GetProperty("dependencies").EnumerateArray().Select(x => x.GetString()!).ToList();
            var offset = t.TryGetProperty("startOffsetDays", out var offEl) ? offEl.GetInt32() : 0;
            issues.Add(new SprintIssue(
                Id: t.GetProperty("id").GetString()!,
                Key: t.GetProperty("key").GetString()!,
                TenantId: "org-acme",
                Title: t.GetProperty("title").GetString()!,
                Description: string.Empty,
                Assignee: "T. Van Tinh",
                Status: t.GetProperty("status").GetString()!,
                Priority: "high",
                StoryPoints: 5,
                DurationDays: t.GetProperty("durationDays").GetInt32(),
                Dependencies: deps,
                Tags: ["golden"],
                Comments: [],
                CompletedDay: null,
                StartOffsetDays: offset));
        }

        var expected = vec.GetProperty("expected");
        var actual = CpmScheduler.Compute(issues);

        Assert.Equal(expected.GetProperty("hasCycle").GetBoolean(), actual.HasCycle);
        Assert.Equal(
            expected.GetProperty("cycleTaskIds").EnumerateArray().Select(x => x.GetString()!).ToList(),
            actual.CycleTaskIds);
        Assert.Equal(expected.GetProperty("projectDurationDays").GetInt32(), actual.ProjectDurationDays);

        if (!actual.HasCycle)
        {
            Assert.Equal(
                expected.GetProperty("topoOrder").EnumerateArray().Select(x => x.GetString()!).ToList(),
                actual.Nodes.Select(n => n.TaskId).ToList());
            Assert.Equal(
                expected.GetProperty("criticalPathIds").EnumerateArray().Select(x => x.GetString()!).ToList(),
                actual.CriticalPathIds);
            Assert.Equal(expected.GetProperty("criticalTaskCount").GetInt32(), actual.CriticalTaskCount);
            Assert.Equal(expected.GetProperty("averageSlackDays").GetDouble(), actual.AverageSlackDays, precision: 2);

            var nodeLookup = actual.Nodes.ToDictionary(n => n.TaskId, StringComparer.Ordinal);
            foreach (var prop in expected.GetProperty("nodes").EnumerateObject())
            {
                var node = nodeLookup[prop.Name];
                var exp = prop.Value;
                Assert.Equal(exp.GetProperty("es").GetInt32(), node.EarlyStart);
                Assert.Equal(exp.GetProperty("ef").GetInt32(), node.EarlyFinish);
                Assert.Equal(exp.GetProperty("ls").GetInt32(), node.LateStart);
                Assert.Equal(exp.GetProperty("lf").GetInt32(), node.LateFinish);
                Assert.Equal(exp.GetProperty("totalFloat").GetInt32(), node.TotalFloat);
                Assert.Equal(exp.GetProperty("freeFloat").GetInt32(), node.FreeFloat);
                Assert.Equal(exp.GetProperty("isCritical").GetBoolean(), node.IsCritical);
            }
        }
    }

    [Theory]
    [MemberData(nameof(GetLittlesLawVectorIds))]
    public async Task LittlesLawWipAnalyzerAndEndpoint_MatchesSharedGoldenVector(string vectorId)
    {
        using var doc = LoadGoldenVectors();
        using var client = _factory.CreateClient();
        var vec = doc.RootElement.GetProperty("littlesLawWipVectors")
            .EnumerateArray()
            .First(v => v.GetProperty("id").GetString() == vectorId);

        var inp = vec.GetProperty("input");
        var exp = vec.GetProperty("expected");

        var domainInput = new LittlesLawWipInput(
            ActiveWipItems: inp.GetProperty("activeWipItems").GetInt32(),
            WipLimit: inp.GetProperty("wipLimit").GetInt32(),
            CompletedItemsInWindow: inp.GetProperty("completedItemsInWindow").GetInt32(),
            WindowDays: inp.GetProperty("windowDays").GetInt32(),
            RemainingStoryPoints: inp.GetProperty("remainingStoryPoints").GetInt32(),
            VelocityPointsPerDay: inp.GetProperty("velocityPointsPerDay").GetDouble());

        var res = LittlesLawWipAnalyzer.Analyze(domainInput);
        Assert.Equal(exp.GetProperty("throughputItemsPerDay").GetDouble(), res.ThroughputItemsPerDay, precision: 4);
        Assert.Equal(exp.GetProperty("cycleTimeDays").GetDouble(), res.CycleTimeDays, precision: 2);
        Assert.Equal(exp.GetProperty("leadTimeDays").GetDouble(), res.LeadTimeDays, precision: 2);
        Assert.Equal(exp.GetProperty("wipUtilizationRatio").GetDouble(), res.WipUtilizationRatio, precision: 4);
        Assert.Equal(exp.GetProperty("queueWaitDays").GetDouble(), res.QueueWaitDays, precision: 2);
        Assert.Equal(exp.GetProperty("congestionStatus").GetString(), res.CongestionStatus);

        var apiRes = await client.PostAsJsonAsync("/api/v1/sprints/wip-littles-law", new WipLittlesLawRequest(
            ActiveWipItems: domainInput.ActiveWipItems,
            WipLimit: domainInput.WipLimit,
            CompletedItemsInWindow: domainInput.CompletedItemsInWindow,
            WindowDays: domainInput.WindowDays,
            RemainingStoryPoints: domainInput.RemainingStoryPoints,
            VelocityPointsPerDay: domainInput.VelocityPointsPerDay));
        Assert.Equal(HttpStatusCode.OK, apiRes.StatusCode);
        var apiBody = await apiRes.Content.ReadFromJsonAsync<LittlesLawWipResult>();
        Assert.NotNull(apiBody);
        Assert.Equal(res, apiBody);
    }

    [Fact]
    public async Task LittlesLawWipEndpoint_RejectsNegativeWipOrZeroWindowWith400()
    {
        using var client = _factory.CreateClient();
        var badWip = await client.PostAsJsonAsync("/api/v1/sprints/wip-littles-law", new WipLittlesLawRequest(-1));
        Assert.Equal(HttpStatusCode.BadRequest, badWip.StatusCode);

        var badWindow = await client.PostAsJsonAsync("/api/v1/sprints/wip-littles-law", new WipLittlesLawRequest(3, WipLimit: 3, WindowDays: 0));
        Assert.Equal(HttpStatusCode.BadRequest, badWindow.StatusCode);
    }

    [Fact]
    public void Mulberry32Prng_MatchesFirst5GoldenSequenceBitForBit()
    {
        using var doc = LoadGoldenVectors();
        var mcSection = doc.RootElement.GetProperty("monteCarloVectors");
        var rng = MonteCarloForecastEngine.CreateMulberry32(20261127u);
        var actualFirst5 = Enumerable.Range(0, 5)
            .Select(_ => Math.Round(rng(), 10, MidpointRounding.AwayFromZero))
            .ToList();
        var expectedFirst5 = mcSection.GetProperty("mulberry32Seed20261127First5")
            .EnumerateArray()
            .Select(x => x.GetDouble())
            .ToList();
        Assert.Equal(expectedFirst5, actualFirst5);
    }

    [Theory]
    [MemberData(nameof(GetMonteCarloScenarioIds))]
    public void MonteCarlo500RunForecast_MatchesSharedGoldenScenario(string scenarioId)
    {
        using var doc = LoadGoldenVectors();
        var sc = doc.RootElement.GetProperty("monteCarloVectors")
            .GetProperty("scenarios")
            .EnumerateArray()
            .First(s => s.GetProperty("id").GetString() == scenarioId);

        var inp = sc.GetProperty("input");
        var exp = sc.GetProperty("expected");
        var hist = inp.GetProperty("historicalThroughputs").EnumerateArray().Select(x => x.GetInt32()).ToList();

        var res = MonteCarloForecastEngine.Simulate(new MonteCarloForecastInput(
            RemainingStoryPoints: inp.GetProperty("remainingStoryPoints").GetInt32(),
            HistoricalThroughputs: hist,
            ScopeCreepPercent: inp.GetProperty("scopeCreepPercent").GetDouble(),
            TeamCapacityPercent: inp.GetProperty("teamCapacityPercent").GetDouble(),
            Iterations: inp.GetProperty("iterations").GetInt32(),
            SprintLengthDays: inp.GetProperty("sprintLengthDays").GetInt32(),
            Seed: inp.GetProperty("seed").GetUInt32(),
            StartDateIso: inp.GetProperty("startDateIso").GetString()));

        Assert.Equal(exp.GetProperty("effectiveStoryPoints").GetInt32(), res.EffectiveStoryPoints);
        Assert.Equal(exp.GetProperty("meanVelocityPerSprint").GetDouble(), res.MeanVelocityPerSprint);
        Assert.Equal(exp.GetProperty("effectiveMeanVelocity").GetDouble(), res.EffectiveMeanVelocity);
        Assert.Equal(exp.GetProperty("velocityStdDev").GetDouble(), res.VelocityStdDev);
        Assert.Equal(exp.GetProperty("minSprints").GetDouble(), res.MinSprints);
        Assert.Equal(exp.GetProperty("maxSprints").GetDouble(), res.MaxSprints);

        Assert.Equal(exp.GetProperty("p50").GetProperty("sprints").GetDouble(), res.P50.Sprints);
        Assert.Equal(exp.GetProperty("p50").GetProperty("days").GetInt32(), res.P50.Days);
        Assert.Equal(exp.GetProperty("p50").GetProperty("projectedDateIso").GetString(), res.P50.ProjectedDateIso);

        Assert.Equal(exp.GetProperty("p85").GetProperty("sprints").GetDouble(), res.P85.Sprints);
        Assert.Equal(exp.GetProperty("p85").GetProperty("days").GetInt32(), res.P85.Days);
        Assert.Equal(exp.GetProperty("p85").GetProperty("projectedDateIso").GetString(), res.P85.ProjectedDateIso);

        Assert.Equal(exp.GetProperty("p95").GetProperty("sprints").GetDouble(), res.P95.Sprints);
        Assert.Equal(exp.GetProperty("p95").GetProperty("days").GetInt32(), res.P95.Days);
        Assert.Equal(exp.GetProperty("p95").GetProperty("projectedDateIso").GetString(), res.P95.ProjectedDateIso);
    }

    [Theory]
    [MemberData(nameof(GetRbacEvaluationIndices))]
    public void RbacPolicyEvaluator_MatchesSharedGoldenEvaluation(int index)
    {
        using var doc = LoadGoldenVectors();
        var ev = doc.RootElement.GetProperty("rbacAndTenantIsolationVectors")
            .GetProperty("evaluations")[index];

        var res = RbacPolicyEvaluator.Evaluate(
            actorTenantId: ev.GetProperty("actorTenantId").GetString(),
            resourceTenantId: ev.GetProperty("resourceTenantId").GetString()!,
            rawRole: ev.GetProperty("role").GetString(),
            capability: ev.GetProperty("capability").GetString()!);

        Assert.Equal(ev.GetProperty("expectedAllowed").GetBoolean(), res.Allowed);
        Assert.Equal(ev.GetProperty("expectedReasonCode").GetString(), res.ReasonCode);
    }

    [Fact]
    public async Task CrossTenantRequest_Logs403TenantMismatchToSha256AuditChainAndMatchesCanonicalHashes()
    {
        using var doc = LoadGoldenVectors();
        var rbacSection = doc.RootElement.GetProperty("rbacAndTenantIsolationVectors");

        using var isolatedFactory = new WebApplicationFactory<Program>();
        using var client = isolatedFactory.CreateClient();
        using var crossReq = new HttpRequestMessage(HttpMethod.Get, "/api/v1/tenants/org-acme/issues");
        crossReq.Headers.Add("X-Tenant-Id", "org-nordic");
        crossReq.Headers.Add("X-Role", "Owner");
        var crossRes = await client.SendAsync(crossReq);
        Assert.Equal(HttpStatusCode.Forbidden, crossRes.StatusCode);
        var crossErr = await crossRes.Content.ReadFromJsonAsync<PolicyErrorResponse>();
        Assert.NotNull(crossErr);
        Assert.Equal("TENANT_MISMATCH", crossErr.ReasonCode);

        using var verifyReq = new HttpRequestMessage(HttpMethod.Get, "/api/v1/tenants/org-acme/audit/verify");
        verifyReq.Headers.Add("X-Tenant-Id", "org-acme");
        verifyReq.Headers.Add("X-Role", "Viewer");
        var verifyRes = await client.SendAsync(verifyReq);
        Assert.Equal(HttpStatusCode.OK, verifyRes.StatusCode);
        using var verifyDoc = JsonDocument.Parse(await verifyRes.Content.ReadAsStringAsync());
        Assert.True(verifyDoc.RootElement.GetProperty("valid").GetBoolean());
        var entries = verifyDoc.RootElement.GetProperty("entries");
        var lastAudit = entries[entries.GetArrayLength() - 1];
        Assert.Equal("denied", lastAudit.GetProperty("outcome").GetString());
        Assert.Contains("Cross-tenant access denied", lastAudit.GetProperty("detail").GetString() ?? string.Empty, StringComparison.OrdinalIgnoreCase);

        var chainSection = rbacSection.GetProperty("canonicalAuditChain");
        Assert.Equal(AuditHashChainLedger.GenesisHash, chainSection.GetProperty("genesisHash").GetString());
        foreach (var e in chainSection.GetProperty("entries").EnumerateArray())
        {
            var computed = AuditHashChainLedger.ComputeEntryHash(
                seq: e.GetProperty("seq").GetInt32(),
                id: e.GetProperty("id").GetString()!,
                timestampUtc: e.GetProperty("timestampUtc").GetString()!,
                tenantId: e.GetProperty("tenantId").GetString()!,
                actor: e.GetProperty("actor").GetString()!,
                role: e.GetProperty("role").GetString()!,
                action: e.GetProperty("action").GetString()!,
                category: e.GetProperty("category").GetString()!,
                target: e.GetProperty("target").GetString()!,
                outcome: e.GetProperty("outcome").GetString()!,
                detail: e.GetProperty("detail").GetString()!,
                prevHash: e.GetProperty("prevHash").GetString()!);
            Assert.Equal(e.GetProperty("expectedHash").GetString(), computed);
        }
    }

    [Fact]
    public void BillingProrationAndFnv1a_MatchAllSharedGoldenVectors()
    {
        using var doc = LoadGoldenVectors();
        var section = doc.RootElement.GetProperty("billingAndFlagsVectors");

        foreach (var inv in section.GetProperty("prorationInvoices").EnumerateArray())
        {
            var exp = inv.GetProperty("expected");
            var report = BillingProrationCalculator.CalculateInvoice(new UsageRecord(
                TenantId: "org-acme",
                PlanId: inv.GetProperty("planId").GetString()!,
                CurrentSeats: inv.GetProperty("currentSeats").GetInt32(),
                TargetSeats: inv.GetProperty("targetSeats").GetInt32(),
                DaysRemaining: inv.GetProperty("daysRemaining").GetInt32(),
                DaysInCycle: inv.GetProperty("daysInCycle").GetInt32(),
                ApiCallsCount: inv.GetProperty("apiCallsCount").GetInt64(),
                TaxRatePercent: inv.GetProperty("taxRatePercent").GetDecimal(),
                TaxLabel: inv.GetProperty("taxLabel").GetString()!,
                CouponCode: inv.GetProperty("couponCode").GetString()));

            Assert.Equal(exp.GetProperty("baseSeatSubtotalCents").GetInt64(), report.BaseSeatSubtotalCents);
            Assert.Equal(exp.GetProperty("netProrationCents").GetInt64(), report.Proration.NetProrationCents);
            Assert.Equal(exp.GetProperty("usageSubtotalCents").GetInt64(), report.UsageSubtotalCents);
            Assert.Equal(exp.GetProperty("subtotalCents").GetInt64(), report.SubtotalCents);
            Assert.Equal(exp.GetProperty("discountCents").GetInt64(), report.DiscountCents);
            Assert.Equal(exp.GetProperty("taxableAmountCents").GetInt64(), report.TaxableAmountCents);
            Assert.Equal(exp.GetProperty("taxCents").GetInt64(), report.TaxCents);
            Assert.Equal(exp.GetProperty("totalDueCents").GetInt64(), report.TotalDueCents);
        }

        foreach (var fnv in section.GetProperty("fnv1aVectors").EnumerateArray())
        {
            var input = fnv.GetProperty("input").GetString()!;
            var h = FeatureFlagsExperimentEngine.ComputeFnv1a32(input);
            Assert.Equal(fnv.GetProperty("expectedUint32").GetUInt32(), h);
            Assert.Equal(fnv.GetProperty("expectedHex").GetString(), h.ToString("x8"));
        }
    }
}
