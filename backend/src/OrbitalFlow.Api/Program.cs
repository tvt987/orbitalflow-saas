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
    version = "2.0.0",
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

app.Run();

public partial class Program;
