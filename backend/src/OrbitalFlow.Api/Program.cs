using OrbitalFlow.Api.Contracts;
using OrbitalFlow.Api.Data;
using OrbitalFlow.Domain.Entities;
using OrbitalFlow.Domain.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddOpenApi();
builder.Services.AddSingleton<InMemoryTenantStore>();
builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
    {
        policy.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod();
    });
});

var app = builder.Build();

app.UseCors();

// Expose OpenAPI 3.1 JSON specification at /openapi/v1.json in all environments
app.MapOpenApi("/openapi/v1.json");

// Health probe
app.MapGet("/health", () => Results.Ok(new
{
    status = "healthy",
    service = "OrbitalFlow.Api",
    version = "5.0.0",
    runtime = ".NET 10",
    timestampUtc = DateTimeOffset.UtcNow
}))
.WithName("HealthCheck")
.WithTags("System");

static (bool Allowed, IResult? ErrorResult, string Role, string Actor) EnforceTenantAndRbac(
    HttpContext ctx,
    InMemoryTenantStore store,
    string tenantId,
    string capability,
    string target)
{
    var tenant = store.GetTenant(tenantId);
    if (tenant is null)
    {
        return (false, Results.NotFound(new { error = "TENANT_NOT_FOUND", message = $"Tenant '{tenantId}' does not exist." }), "Unknown", "anonymous");
    }

    var headerTenant = ctx.Request.Headers["X-Tenant-Id"].FirstOrDefault();
    var headerRole = ctx.Request.Headers["X-Role"].FirstOrDefault() ?? "Viewer";
    var actor = ctx.Request.Headers["X-Actor"].FirstOrDefault() ?? tenant.PrimaryActor;

    var policy = RbacPolicyEvaluator.Evaluate(headerTenant, tenant.Id, headerRole, capability);
    if (!policy.Allowed)
    {
        store.RecordAudit(
            tenant.Id,
            actor,
            policy.Role,
            $"rbac.denied.{capability}",
            "governance",
            target,
            "denied",
            policy.Message);

        var payload = new PolicyErrorResponse(
            Error: "Forbidden",
            ReasonCode: policy.ReasonCode,
            Message: policy.Message,
            RequiredRoles: policy.RequiredRoles);

        return (false, Results.Json(payload, statusCode: StatusCodes.Status403Forbidden), policy.Role, actor);
    }

    return (true, null, policy.Role, actor);
}

var tenantsGroup = app.MapGroup("/api/v1/tenants/{tenantId}").WithTags("Multi-Tenant Control Plane");

// GET /api/v1/tenants/{tenantId}/issues
tenantsGroup.MapGet("/issues", (string tenantId, HttpContext ctx, InMemoryTenantStore store) =>
{
    var auth = EnforceTenantAndRbac(ctx, store, tenantId, "issue:read", "issues:list");
    if (!auth.Allowed) return auth.ErrorResult!;

    var issues = store.GetIssues(tenantId);
    return Results.Ok(new
    {
        tenantId,
        count = issues.Count,
        issues
    });
})
.WithName("ListTenantIssues");

// POST /api/v1/tenants/{tenantId}/issues
tenantsGroup.MapPost("/issues", (string tenantId, CreateIssueRequest req, HttpContext ctx, InMemoryTenantStore store) =>
{
    var auth = EnforceTenantAndRbac(ctx, store, tenantId, "issue:write", "issues:create");
    if (!auth.Allowed) return auth.ErrorResult!;

    var (created, error) = store.CreateIssue(tenantId, req, auth.Actor, auth.Role);
    if (error is not null || created is null)
    {
        return Results.BadRequest(new { error = "VALIDATION_FAILED", message = error });
    }

    return Results.Created($"/api/v1/tenants/{tenantId}/issues/{created.Id}", created);
})
.WithName("CreateTenantIssue");

// GET /api/v1/tenants/{tenantId}/gantt/cpm
tenantsGroup.MapGet("/gantt/cpm", (string tenantId, HttpContext ctx, InMemoryTenantStore store) =>
{
    var auth = EnforceTenantAndRbac(ctx, store, tenantId, "issue:read", "gantt:cpm");
    if (!auth.Allowed) return auth.ErrorResult!;

    var issues = store.GetIssues(tenantId);
    var schedule = CpmScheduler.Compute(issues);
    return Results.Ok(schedule);
})
.WithName("ComputeTenantCpmGantt");

// POST /api/v1/tenants/{tenantId}/billing/prorate
tenantsGroup.MapPost("/billing/prorate", (string tenantId, BillingProrateRequest req, HttpContext ctx, InMemoryTenantStore store) =>
{
    var auth = EnforceTenantAndRbac(ctx, store, tenantId, "billing:read", "billing:prorate");
    if (!auth.Allowed) return auth.ErrorResult!;

    var usageRecord = new UsageRecord(
        TenantId: tenantId,
        PlanId: string.IsNullOrWhiteSpace(req.PlanId) ? "growth" : req.PlanId,
        CurrentSeats: req.CurrentSeats,
        TargetSeats: req.TargetSeats,
        DaysRemaining: req.DaysRemaining,
        DaysInCycle: req.DaysInCycle <= 0 ? 30 : req.DaysInCycle,
        ApiCallsCount: req.ApiCallsCount,
        TaxRatePercent: req.TaxRatePercent,
        TaxLabel: req.TaxLabel,
        CouponCode: req.CouponCode);

    var report = BillingProrationCalculator.CalculateInvoice(usageRecord);
    store.RecordAudit(
        tenantId,
        auth.Actor,
        auth.Role,
        "billing.proration_computed",
        "billing",
        $"{req.CurrentSeats}->{req.TargetSeats} seats",
        "allowed",
        $"Calculated invoice total {report.TotalDueCents} cents ({req.ApiCallsCount} calls, coupon={report.AppliedCouponCode ?? "none"}).");

    return Results.Ok(report);
})
.WithName("ComputeBillingProration");

// POST /api/v1/tenants/{tenantId}/webhooks/sign
tenantsGroup.MapPost("/webhooks/sign", (string tenantId, WebhookSignRequest req, HttpContext ctx, InMemoryTenantStore store) =>
{
    var auth = EnforceTenantAndRbac(ctx, store, tenantId, "webhook:replay", $"webhook:{req.EventType}");
    if (!auth.Allowed) return auth.ErrorResult!;

    if (string.IsNullOrWhiteSpace(req.Payload))
    {
        return Results.BadRequest(new { error = "VALIDATION_FAILED", message = "Webhook payload is required." });
    }

    var tenant = store.GetTenant(tenantId)!;
    var secret = string.IsNullOrWhiteSpace(req.CustomSecret) ? tenant.WebhookSigningSecret : req.CustomSecret;
    var ts = req.TimestampUnix ?? DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    var signed = WebhookSigner.Sign(secret, req.Payload, ts);
    var verification = WebhookSigner.Verify(secret, req.Payload, signed.SignatureHeader, ts);

    store.RecordAudit(
        tenantId,
        auth.Actor,
        auth.Role,
        "webhook.signed",
        "security",
        string.IsNullOrWhiteSpace(req.EventType) ? "custom.event" : req.EventType,
        "allowed",
        $"Signed webhook payload with HMAC-SHA256 (t={ts}, prefix={signed.SignatureHex[..12]}...).");

    return Results.Ok(new WebhookSignResponse(
        TenantId: tenantId,
        EventType: string.IsNullOrWhiteSpace(req.EventType) ? "custom.event" : req.EventType,
        EndpointUrl: tenant.WebhookEndpointUrl,
        SignatureHeader: signed.SignatureHeader,
        SignatureHex: signed.SignatureHex,
        TimestampUnix: signed.TimestampUnix,
        Verified: verification.Valid));
})
.WithName("SignTenantWebhook");

// GET /api/v1/tenants/{tenantId}/audit/verify
tenantsGroup.MapGet("/audit/verify", (string tenantId, HttpContext ctx, InMemoryTenantStore store) =>
{
    var auth = EnforceTenantAndRbac(ctx, store, tenantId, "audit:read", "audit:verify");
    if (!auth.Allowed) return auth.ErrorResult!;

    var (report, entries) = store.VerifyAuditChain(tenantId);
    return Results.Ok(new
    {
        tenantId,
        report.Valid,
        report.TotalEntries,
        report.BrokenAtIndex,
        report.LatestHash,
        report.Reason,
        entries
    });
})
.WithName("VerifyTenantAuditChain");

// POST /api/v1/sprints/forecast — Seeded deterministic 500-run Monte Carlo P50/P85/P95 forecast
app.MapPost("/api/v1/sprints/forecast", (SprintForecastRequest req) =>
{
    if (req.RemainingStoryPoints <= 0 || req.RemainingStoryPoints > 10_000)
    {
        return Results.BadRequest(new
        {
            error = "VALIDATION_FAILED",
            message = "RemainingStoryPoints must be between 1 and 10000."
        });
    }

    if (req.ScopeCreepPercent < 0 || req.ScopeCreepPercent > 100)
    {
        return Results.BadRequest(new
        {
            error = "VALIDATION_FAILED",
            message = "ScopeCreepPercent must be between 0 and 100."
        });
    }

    if (req.TeamCapacityPercent < -50 || req.TeamCapacityPercent > 100)
    {
        return Results.BadRequest(new
        {
            error = "VALIDATION_FAILED",
            message = "TeamCapacityPercent must be between -50 and 100."
        });
    }

    var history = req.HistoricalThroughputs is { Count: > 0 }
        ? req.HistoricalThroughputs
        : MonteCarloForecastEngine.DefaultHistoricalThroughputs;

    var result = MonteCarloForecastEngine.Simulate(new MonteCarloForecastInput(
        RemainingStoryPoints: req.RemainingStoryPoints,
        HistoricalThroughputs: history,
        ScopeCreepPercent: req.ScopeCreepPercent,
        TeamCapacityPercent: req.TeamCapacityPercent,
        Iterations: req.Iterations <= 0 ? 500 : req.Iterations,
        SprintLengthDays: req.SprintLengthDays <= 0 ? 14 : req.SprintLengthDays,
        Seed: req.Seed == 0 ? 20261127u : req.Seed,
        StartDateIso: req.StartDateIso));

    return Results.Ok(result);
})
.WithName("RunMonteCarloSprintForecast")
.WithTags("Sprint Forecasting");

// POST /api/v1/sprints/wip-littles-law — Little's Law WIP cycle-time & bottleneck congestion analyzer
app.MapPost("/api/v1/sprints/wip-littles-law", (WipLittlesLawRequest req) =>
{
    if (req.ActiveWipItems < 0 || req.WipLimit < 1 || req.WindowDays < 1)
    {
        return Results.BadRequest(new
        {
            error = "VALIDATION_FAILED",
            message = "ActiveWipItems must be >= 0, WipLimit >= 1, and WindowDays >= 1."
        });
    }

    var result = LittlesLawWipAnalyzer.Analyze(new LittlesLawWipInput(
        ActiveWipItems: req.ActiveWipItems,
        WipLimit: req.WipLimit,
        CompletedItemsInWindow: req.CompletedItemsInWindow,
        WindowDays: req.WindowDays,
        RemainingStoryPoints: req.RemainingStoryPoints,
        VelocityPointsPerDay: req.VelocityPointsPerDay));

    return Results.Ok(result);
})
.WithName("AnalyzeSprintWipLittlesLaw")
.WithTags("Sprint Forecasting");

// GET /api/v1/webhooks/dlq — Inspect outgoing webhook & DLQ events
app.MapGet("/api/v1/webhooks/dlq", (string? tenantId, InMemoryTenantStore store) =>
{
    var events = store.ListDlqEvents(tenantId);
    return Results.Ok(new
    {
        count = events.Count,
        dlqCount = events.Count(e => e.QueueStatus == "dlq"),
        events
    });
})
.WithName("ListWebhookDlqEvents")
.WithTags("Webhook DLQ Replay");

// POST /api/v1/webhooks/dlq/{eventId}/replay — RBAC-enforced DLQ replay (Owner/Admin only)
app.MapPost("/api/v1/webhooks/dlq/{eventId}/replay", (
    string eventId,
    HttpContext ctx,
    InMemoryTenantStore store,
    WebhookDlqReplayRequest? req) =>
{
    var targetEvent = store.GetDlqEvent(eventId);
    if (targetEvent is null)
    {
        return Results.NotFound(new
        {
            error = "EVENT_NOT_FOUND",
            message = $"Webhook DLQ event '{eventId}' does not exist."
        });
    }

    var tenant = store.GetTenant(targetEvent.TenantId)!;
    var headerTenant = ctx.Request.Headers["X-Tenant-Id"].FirstOrDefault();
    var effectiveTenantId = string.IsNullOrWhiteSpace(headerTenant) ? targetEvent.TenantId : headerTenant;
    var headerRole = ctx.Request.Headers["X-Role"].FirstOrDefault() ?? "Viewer";
    var actor = ctx.Request.Headers["X-Actor"].FirstOrDefault() ?? tenant.PrimaryActor;

    var policy = RbacPolicyEvaluator.Evaluate(effectiveTenantId, targetEvent.TenantId, headerRole, "webhook:dlq_replay");
    if (!policy.Allowed)
    {
        store.RecordAudit(
            targetEvent.TenantId,
            actor,
            policy.Role,
            "rbac.denied.webhook:dlq_replay",
            "governance",
            targetEvent.Id,
            "denied",
            policy.Message);

        var deniedPayload = new PolicyErrorResponse(
            Error: "Forbidden",
            ReasonCode: policy.ReasonCode,
            Message: policy.Message,
            RequiredRoles: policy.RequiredRoles);

        return Results.Json(deniedPayload, statusCode: StatusCodes.Status403Forbidden);
    }

    var (updated, signed, verified) = store.ReplayDlqEvent(
        targetEvent.Id,
        actor,
        policy.Role,
        req?.TimestampUnix);

    if (updated is null || signed is null)
    {
        return Results.NotFound(new { error = "EVENT_NOT_FOUND", message = $"Webhook DLQ event '{eventId}' does not exist." });
    }

    return Results.Ok(new WebhookDlqReplayResponse(
        EventId: updated.Id,
        TenantId: updated.TenantId,
        Provider: updated.Provider,
        EventType: updated.EventType,
        QueueStatus: updated.QueueStatus,
        HttpStatus: updated.HttpStatus ?? 200,
        StatusLabel: updated.StatusLabel,
        SignatureHeader: signed.SignatureHeader,
        SignatureHex: signed.SignatureHex,
        TimestampUnix: signed.TimestampUnix,
        SignatureVerified: verified,
        AttemptCount: updated.Attempts.Count,
        ReplayedByRole: policy.Role));
})
.WithName("ReplayWebhookDlqEvent")
.WithTags("Webhook DLQ Replay");

// POST /api/v1/experiments/evaluate — Two-Proportion Z-Test, Lift %, CI, Pearson Chi-Square SRM & Optional FNV-1a Canary Bucket
app.MapPost("/api/v1/experiments/evaluate", (ExperimentEvaluateRequest req, InMemoryTenantStore store) =>
{
    if (req.ControlVisitors < 1 || req.TreatmentVisitors < 1)
    {
        return Results.BadRequest(new
        {
            error = "VALIDATION_FAILED",
            message = "ControlVisitors and TreatmentVisitors must each be at least 1."
        });
    }

    if (req.ControlConversions < 0 || req.ControlConversions > req.ControlVisitors ||
        req.TreatmentConversions < 0 || req.TreatmentConversions > req.TreatmentVisitors)
    {
        return Results.BadRequest(new
        {
            error = "VALIDATION_FAILED",
            message = "Conversions must be between 0 and the corresponding variant visitor count."
        });
    }

    if (req.ConfidenceLevel is not (90 or 95 or 99))
    {
        return Results.BadRequest(new
        {
            error = "VALIDATION_FAILED",
            message = "ConfidenceLevel must be 90, 95, or 99."
        });
    }

    if (req.ExpectedTreatmentRatio is < 0.05 or > 0.95)
    {
        return Results.BadRequest(new
        {
            error = "VALIDATION_FAILED",
            message = "ExpectedTreatmentRatio must be between 0.05 and 0.95."
        });
    }

    var experiment = FeatureFlagsExperimentEngine.EvaluateAbExperiment(new AbExperimentInput(
        ControlVisitors: req.ControlVisitors,
        ControlConversions: req.ControlConversions,
        TreatmentVisitors: req.TreatmentVisitors,
        TreatmentConversions: req.TreatmentConversions,
        ConfidenceLevel: req.ConfidenceLevel,
        ExpectedTreatmentRatio: req.ExpectedTreatmentRatio));

    CanaryEvaluationResult? canaryBucket = null;
    if (!string.IsNullOrWhiteSpace(req.FlagKey) && !string.IsNullOrWhiteSpace(req.TenantId))
    {
        var existingFlag = store.GetFeatureFlag(req.FlagKey);
        canaryBucket = FeatureFlagsExperimentEngine.EvaluateCanaryBucket(new CanaryEvaluationInput(
            FlagKey: req.FlagKey,
            TenantId: req.TenantId,
            TenantRing: req.TenantRing ?? "enterprise_ga",
            TargetRing: req.TargetRing ?? existingFlag?.TargetRing ?? "enterprise_ga",
            RolloutPercent: req.RolloutPercent ?? existingFlag?.RolloutPercent ?? 50,
            Killed: req.Killed ?? existingFlag?.Killed ?? false));
    }

    return Results.Ok(new ExperimentEvaluateResponse(experiment, canaryBucket));
})
.WithName("EvaluateAbExperiment")
.WithTags("Feature Flags & Experiments");

// GET /api/v1/flags — List enterprise feature flags & canary configurations
app.MapGet("/api/v1/flags", (InMemoryTenantStore store) =>
{
    var flags = store.ListFeatureFlags();
    return Results.Ok(new
    {
        count = flags.Count,
        killedCount = flags.Count(f => f.Killed),
        flags
    });
})
.WithName("ListFeatureFlags")
.WithTags("Feature Flags & Experiments");

// POST /api/v1/flags/{flagKey}/kill-switch — RBAC-enforced 1-click Instant Kill-Switch (Owner/Admin only)
app.MapPost("/api/v1/flags/{flagKey}/kill-switch", (
    string flagKey,
    HttpContext ctx,
    InMemoryTenantStore store,
    FlagKillSwitchRequest? req) =>
{
    var existingFlag = store.GetFeatureFlag(flagKey);
    if (existingFlag is null)
    {
        return Results.NotFound(new
        {
            error = "FLAG_NOT_FOUND",
            message = $"Feature flag '{flagKey}' does not exist."
        });
    }

    var headerTenant = ctx.Request.Headers["X-Tenant-Id"].FirstOrDefault();
    var targetTenantId = string.IsNullOrWhiteSpace(headerTenant) ? "org-acme" : headerTenant.Trim();
    var tenant = store.GetTenant(targetTenantId);
    if (tenant is null)
    {
        return Results.NotFound(new
        {
            error = "TENANT_NOT_FOUND",
            message = $"Tenant '{targetTenantId}' does not exist."
        });
    }

    var headerRole = ctx.Request.Headers["X-Role"].FirstOrDefault() ?? "Viewer";
    var actor = ctx.Request.Headers["X-Actor"].FirstOrDefault() ?? tenant.PrimaryActor;

    var policy = RbacPolicyEvaluator.Evaluate(targetTenantId, tenant.Id, headerRole, "flag:manage");
    if (!policy.Allowed)
    {
        store.RecordAudit(
            tenant.Id,
            actor,
            policy.Role,
            "rbac.denied.flag:manage",
            "governance",
            existingFlag.Key,
            "denied",
            policy.Message);

        var deniedPayload = new PolicyErrorResponse(
            Error: "Forbidden",
            ReasonCode: policy.ReasonCode,
            Message: policy.Message,
            RequiredRoles: policy.RequiredRoles);

        return Results.Json(deniedPayload, statusCode: StatusCodes.Status403Forbidden);
    }

    var (updated, prevRollout, auditEntry) = store.TriggerFlagKillSwitch(
        existingFlag.Key,
        tenant.Id,
        actor,
        policy.Role,
        req?.Reason);

    if (updated is null || auditEntry is null)
    {
        return Results.NotFound(new { error = "FLAG_NOT_FOUND", message = $"Feature flag '{flagKey}' does not exist." });
    }

    return Results.Ok(new FlagKillSwitchResponse(
        FlagKey: updated.Key,
        Name: updated.Name,
        PreviousRolloutPercent: prevRollout,
        RolloutPercent: updated.RolloutPercent,
        Killed: updated.Killed,
        UpdatedAtUtc: updated.UpdatedAtUtc,
        TriggeredByRole: policy.Role,
        AuditEntryId: auditEntry.Id,
        AuditHash: auditEntry.Hash));
})
.WithName("TriggerFeatureFlagKillSwitch")
.WithTags("Feature Flags & Experiments");

app.Run();

public partial class Program;
