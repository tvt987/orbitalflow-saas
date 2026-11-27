using System.Collections.Concurrent;
using System.Text.RegularExpressions;
using OrbitalFlow.Api.Contracts;
using OrbitalFlow.Domain.Entities;
using OrbitalFlow.Domain.Services;

namespace OrbitalFlow.Api.Data;

public sealed class InMemoryTenantStore
{
    private readonly ConcurrentDictionary<string, Tenant> _tenants = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, List<SprintIssue>> _issuesByTenant = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, List<AuditEntry>> _auditByTenant = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, object> _locks = new(StringComparer.OrdinalIgnoreCase);

    public InMemoryTenantStore()
    {
        Seed();
    }

    public Tenant? GetTenant(string tenantId) =>
        _tenants.TryGetValue(tenantId, out var tenant) ? tenant : null;

    public IReadOnlyList<SprintIssue> GetIssues(string tenantId)
    {
        var gate = GetLock(tenantId);
        lock (gate)
        {
            return _issuesByTenant.TryGetValue(tenantId, out var list)
                ? [.. list]
                : [];
        }
    }

    public (SprintIssue? Created, string? Error) CreateIssue(
        string tenantId,
        CreateIssueRequest request,
        string actor,
        string role)
    {
        var tenant = GetTenant(tenantId);
        if (tenant is null)
        {
            return (null, $"Tenant '{tenantId}' not found.");
        }

        if (string.IsNullOrWhiteSpace(request.Title))
        {
            return (null, "Issue title is required.");
        }

        var gate = GetLock(tenantId);
        lock (gate)
        {
            var list = _issuesByTenant.GetOrAdd(tenantId, _ => []);
            var maxNumber = 100;
            foreach (var existing in list)
            {
                var match = Regex.Match(existing.Key, @"-(\d+)$");
                if (match.Success && int.TryParse(match.Groups[1].Value, out var num) && num > maxNumber)
                {
                    maxNumber = num;
                }
            }

            var key = $"{tenant.Prefix}-{maxNumber + 1}";
            var id = $"{tenant.Id}-{key.ToLowerInvariant()}";
            var existingIds = list.Select(i => i.Id).ToHashSet(StringComparer.Ordinal);
            var validDeps = (request.Dependencies ?? [])
                .Where(d => existingIds.Contains(d))
                .Distinct(StringComparer.Ordinal)
                .ToList();

            var created = new SprintIssue(
                Id: id,
                Key: key,
                TenantId: tenant.Id,
                Title: request.Title.Trim(),
                Description: request.Description?.Trim() ?? string.Empty,
                Assignee: string.IsNullOrWhiteSpace(request.Assignee) ? "Unassigned" : request.Assignee.Trim(),
                Status: "backlog",
                Priority: NormalizePriority(request.Priority),
                StoryPoints: Math.Clamp(request.StoryPoints, 1, 21),
                DurationDays: Math.Clamp(request.DurationDays, 1, 30),
                Dependencies: validDeps,
                Tags: request.Tags is { Count: > 0 } ? [.. request.Tags] : ["engineering"],
                Comments: []);

            var candidateList = new List<SprintIssue>(list) { created };
            if (CpmScheduler.Compute(candidateList).HasCycle)
            {
                return (null, "Circular dependency detected in issue graph.");
            }

            list.Add(created);
            AppendAuditInternal(
                tenant.Id,
                actor,
                role,
                "issue.created",
                "delivery",
                created.Key,
                "allowed",
                $"Created {created.Key} ({created.StoryPoints} pts, {created.DurationDays}d) via .NET 10 API.");

            return (created, null);
        }
    }

    public AuditEntry RecordAudit(
        string tenantId,
        string actor,
        string role,
        string action,
        string category,
        string target,
        string outcome,
        string detail)
    {
        var gate = GetLock(tenantId);
        lock (gate)
        {
            return AppendAuditInternal(tenantId, actor, role, action, category, target, outcome, detail);
        }
    }

    public (AuditChainVerificationResult Report, IReadOnlyList<AuditEntry> Entries) VerifyAuditChain(string tenantId)
    {
        var gate = GetLock(tenantId);
        lock (gate)
        {
            var chain = _auditByTenant.GetOrAdd(tenantId, _ => []);
            var snapshot = chain.ToList();
            return (AuditHashChainLedger.Verify(snapshot), snapshot);
        }
    }

    private AuditEntry AppendAuditInternal(
        string tenantId,
        string actor,
        string role,
        string action,
        string category,
        string target,
        string outcome,
        string detail)
    {
        var chain = _auditByTenant.GetOrAdd(tenantId, _ => []);
        return AuditHashChainLedger.Append(chain, tenantId, actor, role, action, category, target, outcome, detail);
    }

    private object GetLock(string tenantId) =>
        _locks.GetOrAdd(tenantId, _ => new object());

    private static string NormalizePriority(string? priority)
    {
        return (priority?.Trim().ToLowerInvariant()) switch
        {
            "urgent" => "urgent",
            "high" => "high",
            "medium" => "medium",
            "low" => "low",
            _ => "high"
        };
    }

    private void Seed()
    {
        var acme = new Tenant(
            Id: "org-acme",
            Slug: "acme-fintech",
            Name: "Acme Fintech Ltd",
            Prefix: "ACM",
            Region: "eu-west-2 (London)",
            PlanId: "growth",
            TaxLabel: "UK VAT",
            TaxRatePercent: 20m,
            WebhookEndpointUrl: "https://hooks.acmefintech.co.uk/v2/orbital-events",
            WebhookSigningSecret: "whsec_acme_live_9f8a7c6b5d4e3f2a1b0c9d8e7f6a5b4c",
            WipLimits: new WipLimits(99, 3, 2, 99),
            PrimaryActor: "claire.vance@acmefintech.co.uk");

        var nordic = new Tenant(
            Id: "org-nordic",
            Slug: "nordic-health",
            Name: "Nordic Health Ops",
            Prefix: "NHO",
            Region: "eu-north-1 (Stockholm)",
            PlanId: "enterprise",
            TaxLabel: "EU SE VAT",
            TaxRatePercent: 25m,
            WebhookEndpointUrl: "https://ingress.nordichealth.se/webhooks/orbital",
            WebhookSigningSecret: "whsec_nordic_live_4c3b2a1908f7e6d5c4b3a29182736455",
            WipLimits: new WipLimits(99, 3, 2, 99),
            PrimaryActor: "erik.lindqvist@nordichealth.se");

        var pacific = new Tenant(
            Id: "org-pacific",
            Slug: "pacific-retail",
            Name: "Pacific Retail Group",
            Prefix: "PRG",
            Region: "ap-southeast-1 (Singapore)",
            PlanId: "growth",
            TaxLabel: "SG GST",
            TaxRatePercent: 9m,
            WebhookEndpointUrl: "https://erp.pacificretail.sg/api/webhooks/orbitalflow",
            WebhookSigningSecret: "whsec_pacific_live_778899aabbccddeeff00112233445566",
            WipLimits: new WipLimits(99, 3, 2, 99),
            PrimaryActor: "minh.tran@pacificretail.sg");

        foreach (var t in new[] { acme, nordic, pacific })
        {
            _tenants[t.Id] = t;
        }

        _issuesByTenant[acme.Id] =
        [
            new SprintIssue("acm-101", "ACM-101", acme.Id, "PostgreSQL RLS tenant_id policy & composite index migration", "Enforce FORCE ROW LEVEL SECURITY.", "T. Van Tinh", "done", "urgent", 5, 3, [], ["postgresql", "rls"], [], 3),
            new SprintIssue("acm-102", "ACM-102", acme.Id, "Redis distributed idempotency lock for SEPA ledger payouts", "Atomic SET NX PX + Lua release.", "M. Kovacs", "done", "urgent", 8, 4, ["acm-101"], ["redis", "concurrency"], [], 6),
            new SprintIssue("acm-103", "ACM-103", acme.Id, "Webhook HMAC-SHA256 replay window verifier middleware", "Constant-time digest check.", "S. Patel", "in_review", "high", 5, 2, ["acm-101"], ["security", "crypto"], []),
            new SprintIssue("acm-104", "ACM-104", acme.Id, "Graduated usage billing aggregator (Dapper batch upsert)", "Integer-cent graduated API billing.", "T. Van Tinh", "in_progress", "urgent", 8, 4, ["acm-102"], ["dotnet", "billing"], []),
            new SprintIssue("acm-105", "ACM-105", acme.Id, "Stripe proration invoice PDF & CSV ledger reconciliation", "A4 print & formula-safe CSV.", "C. Vance", "in_progress", "high", 5, 2, ["acm-103"], ["billing", "export"], []),
            new SprintIssue("acm-106", "ACM-106", acme.Id, "SOC2 hash-chained audit export & load test at 5,000 RPS", "Verify sub-45ms p99 SLA.", "T. Van Tinh", "backlog", "high", 5, 3, ["acm-104", "acm-105"], ["sla", "audit"], [])
        ];

        _issuesByTenant[nordic.Id] =
        [
            new SprintIssue("nho-201", "NHO-201", nordic.Id, "FHIR R4 patient record schema partitioning by clinic_tenant", "Partition tables by tenant.", "E. Lindqvist", "done", "urgent", 8, 3, [], ["postgresql", "fhir"], [], 2),
            new SprintIssue("nho-202", "NHO-202", nordic.Id, "Zero-trust RBAC policy guard & Viewer lockout audit hooks", "Role matrix enforcement.", "A. Bergstrom", "done", "high", 5, 3, ["nho-201"], ["rbac", "compliance"], [], 5),
            new SprintIssue("nho-203", "NHO-203", nordic.Id, "Clinical telemetry API metering & burst rate limiter", "Redis token bucket.", "T. Van Tinh", "in_progress", "urgent", 8, 4, ["nho-202"], ["redis", "metering"], [])
        ];

        _issuesByTenant[pacific.Id] =
        [
            new SprintIssue("prg-301", "PRG-301", pacific.Id, "700-store POS voucher optimistic concurrency token guard", "Prevent voucher double-spending.", "T. Van Tinh", "done", "urgent", 8, 3, [], ["concurrency", "pos"], [], 3),
            new SprintIssue("prg-302", "PRG-302", pacific.Id, "Dapper SQL read-replica routing for flash-sale promotions", "High-throughput read path.", "M. Tran", "in_progress", "urgent", 5, 3, ["prg-301"], ["dapper", "sql"], [])
        ];

        // Seed verified SHA-256 hash-chained audit entries per tenant
        foreach (var tenant in new[] { acme, nordic, pacific })
        {
            var chain = new List<AuditEntry>();
            AuditHashChainLedger.Append(
                chain,
                tenant.Id,
                tenant.PrimaryActor,
                "Owner",
                "org.rls_policy_verified",
                "governance",
                $"tenant_id={tenant.Id}",
                "allowed",
                "Verified PostgreSQL Row-Level Security isolation across 14 tenant tables.",
                "2026-11-27T07:10:00.0000000Z");

            AuditHashChainLedger.Append(
                chain,
                tenant.Id,
                "tinh@orbitalflow.dev",
                "Admin",
                "system.control_plane_boot",
                "security",
                tenant.Slug,
                "allowed",
                "Initialized OrbitalFlow .NET 10 tenant control plane and SHA-256 ledger.",
                "2026-11-27T08:00:00.0000000Z");

            _auditByTenant[tenant.Id] = chain;
        }
    }
}
