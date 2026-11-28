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
    private readonly ConcurrentDictionary<string, WebhookDlqEvent> _dlqEvents = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, FeatureFlagRule> _featureFlags = new(StringComparer.OrdinalIgnoreCase);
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

    public WebhookDlqEvent? GetDlqEvent(string eventId) =>
        _dlqEvents.TryGetValue(eventId, out var ev) ? ev : null;

    public IReadOnlyList<WebhookDlqEvent> ListDlqEvents(string? tenantId = null)
    {
        var query = _dlqEvents.Values.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(tenantId))
        {
            query = query.Where(e => string.Equals(e.TenantId, tenantId.Trim(), StringComparison.OrdinalIgnoreCase));
        }
        return query.OrderBy(e => e.Id, StringComparer.Ordinal).ToList();
    }

    public (WebhookDlqEvent? Updated, SignedWebhookResult? Signed, bool Verified) ReplayDlqEvent(
        string eventId,
        string actor,
        string role,
        long? timestampUnix = null)
    {
        if (!_dlqEvents.TryGetValue(eventId, out var existing))
        {
            return (null, null, false);
        }

        var gate = GetLock(existing.TenantId);
        lock (gate)
        {
            if (!_dlqEvents.TryGetValue(eventId, out var current))
            {
                return (null, null, false);
            }

            var ts = timestampUnix ?? DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            var signed = WebhookSigner.Sign(current.SigningSecret, current.PayloadJson, ts);
            var verify = WebhookSigner.Verify(current.SigningSecret, current.PayloadJson, signed.SignatureHeader, ts);
            var nowIso = DateTimeOffset.FromUnixTimeSeconds(ts).ToString("O");
            var nextAttemptNum = current.Attempts.Count + 1;

            var replayAttempt = new WebhookDlqAttempt(
                Attempt: nextAttemptNum,
                TimestampUtc: nowIso,
                Outcome: "200_ok",
                HttpStatus: 200,
                StatusLabel: "200 OK",
                LatencyMs: 36,
                BackoffDelayMs: 0,
                SignatureHeader: signed.SignatureHeader,
                ResponseSnippet: $"{{\"received\":true,\"replayed\":true,\"attempt\":{nextAttemptNum},\"verified_hmac\":true}}");

            var updated = current with
            {
                QueueStatus = "replayed",
                LatestOutcome = "200_ok",
                HttpStatus = 200,
                StatusLabel = "200 OK",
                SignatureHeader = signed.SignatureHeader,
                SignatureTimestampUnix = ts,
                SignatureVerified = verify.Valid,
                LastAttemptAtUtc = nowIso,
                FailureReason = null,
                Attempts = [.. current.Attempts, replayAttempt]
            };

            _dlqEvents[current.Id] = updated;

            AppendAuditInternal(
                current.TenantId,
                actor,
                role,
                "webhook.dlq_replayed",
                "security",
                current.Id,
                "allowed",
                $"Replayed {current.Provider.ToUpperInvariant()} DLQ event {current.EventType} ({current.Id}) -> HTTP 200 OK with fresh HMAC-SHA256 signature (t={ts}).");

            return (updated, signed, verify.Valid);
        }
    }

    public IReadOnlyList<FeatureFlagRule> ListFeatureFlags() =>
        _featureFlags.Values.OrderBy(f => f.Key, StringComparer.Ordinal).ToList();

    public FeatureFlagRule? GetFeatureFlag(string flagKey) =>
        _featureFlags.TryGetValue(flagKey.Trim(), out var flag) ? flag : null;

    public (FeatureFlagRule? Updated, int PreviousRolloutPercent, AuditEntry? AuditEntry) TriggerFlagKillSwitch(
        string flagKey,
        string tenantId,
        string actor,
        string role,
        string? reason = null)
    {
        var key = flagKey.Trim();
        if (!_featureFlags.TryGetValue(key, out _))
        {
            return (null, 0, null);
        }

        var gate = GetLock(tenantId);
        lock (gate)
        {
            if (!_featureFlags.TryGetValue(key, out var current))
            {
                return (null, 0, null);
            }

            var prevRollout = current.RolloutPercent;
            var nowUtc = DateTimeOffset.UtcNow.ToString("O");
            var updated = current with
            {
                LastActiveRolloutPercent = prevRollout > 0 ? prevRollout : current.LastActiveRolloutPercent,
                RolloutPercent = 0,
                Killed = true,
                UpdatedAtUtc = nowUtc
            };
            _featureFlags[current.Key] = updated;

            var audit = AppendAuditInternal(
                tenantId,
                actor,
                role,
                "flag.kill_switch_activated",
                "security",
                current.Key,
                "allowed",
                $"Instant Kill-Switch activated on '{current.Key}': dropped rollout from {prevRollout}% to 0%.{(string.IsNullOrWhiteSpace(reason) ? string.Empty : $" Reason: {reason.Trim()}")}");

            return (updated, prevRollout, audit);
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

        // Seed realistic Stripe / Slack / GitHub outgoing webhook & DLQ events
        SeedDlqEvent(
            id: "dlq_str_9101",
            tenant: acme,
            provider: "stripe",
            eventType: "invoice.payment_failed",
            endpointUrl: "https://hooks.acmefintech.co.uk/v2/stripe-billing",
            payloadJson: "{\"id\":\"evt_stripe_9101\",\"provider\":\"stripe\",\"tenant_id\":\"org-acme\",\"type\":\"invoice.payment_failed\",\"amount_due_cents\":381370}",
            outcome: "502_bad_gateway",
            httpStatus: 502,
            statusLabel: "502 Bad Gateway",
            latencyMs: 1184,
            timestampUnix: 1795780100,
            failureReason: "Exhausted 4 retries: upstream nginx ingress returned HTTP 502 Bad Gateway.");

        SeedDlqEvent(
            id: "dlq_slk_9102",
            tenant: acme,
            provider: "slack",
            eventType: "incident.sla_breach_alert",
            endpointUrl: "https://hooks.slack.com/services/T04ACM/B09OPS/orbital-sla",
            payloadJson: "{\"id\":\"evt_slack_9102\",\"provider\":\"slack\",\"tenant_id\":\"org-acme\",\"channel\":\"#sre-critical-alerts\",\"severity\":\"P1\"}",
            outcome: "429_rate_limited",
            httpStatus: 429,
            statusLabel: "429 Rate Limited",
            latencyMs: 74,
            timestampUnix: 1795780420,
            failureReason: "Slack workspace burst limit triggered HTTP 429 Rate Limited.");

        SeedDlqEvent(
            id: "dlq_ghb_9103",
            tenant: acme,
            provider: "github",
            eventType: "deployment_status.production",
            endpointUrl: "https://api.github.com/repos/acme-fintech/ledger-core/dispatches",
            payloadJson: "{\"id\":\"evt_github_9103\",\"provider\":\"github\",\"tenant_id\":\"org-acme\",\"repository\":\"acme-fintech/ledger-core\",\"state\":\"success\"}",
            outcome: "timeout",
            httpStatus: null,
            statusLabel: "TIMEOUT",
            latencyMs: 5000,
            timestampUnix: 1795780800,
            failureReason: "Upstream socket timed out after 5,000ms SLA deadline.");

        SeedDlqEvent(
            id: "dlq_str_9104",
            tenant: acme,
            provider: "stripe",
            eventType: "customer.subscription.prorated",
            endpointUrl: "https://hooks.acmefintech.co.uk/v2/stripe-billing",
            payloadJson: "{\"id\":\"evt_stripe_9104\",\"provider\":\"stripe\",\"tenant_id\":\"org-acme\",\"seats_before\":18,\"seats_after\":24,\"net_proration_cents\":16520}",
            outcome: "200_ok",
            httpStatus: 200,
            statusLabel: "200 OK",
            latencyMs: 39,
            timestampUnix: 1795781100,
            failureReason: null);

        SeedDlqEvent(
            id: "dlq_str_9201",
            tenant: nordic,
            provider: "stripe",
            eventType: "invoice.finalized",
            endpointUrl: "https://ingress.nordichealth.se/webhooks/stripe",
            payloadJson: "{\"id\":\"evt_stripe_9201\",\"provider\":\"stripe\",\"tenant_id\":\"org-nordic\",\"invoice_number\":\"INV-NHO-2026-089\",\"eu_vat_percent\":25}",
            outcome: "502_bad_gateway",
            httpStatus: 502,
            statusLabel: "502 Bad Gateway",
            latencyMs: 1210,
            timestampUnix: 1795780200,
            failureReason: "Stockholm FHIR proxy returned HTTP 502 Bad Gateway.");

        SeedDlqEvent(
            id: "dlq_ghb_9301",
            tenant: pacific,
            provider: "github",
            eventType: "release.published",
            endpointUrl: "https://erp.pacificretail.sg/api/webhooks/github-deploy",
            payloadJson: "{\"id\":\"evt_github_9301\",\"provider\":\"github\",\"tenant_id\":\"org-pacific\",\"tag\":\"v3.0.0-pos-sync\",\"stores_targeted\":712}",
            outcome: "timeout",
            httpStatus: null,
            statusLabel: "TIMEOUT",
            latencyMs: 5000,
            timestampUnix: 1795780600,
            failureReason: "Singapore POS cluster ingress timed out during peak traffic.");

        SeedFeatureFlags();
    }

    private void SeedFeatureFlags()
    {
        var seeded = new[]
        {
            new FeatureFlagRule(
                Key: "redis-lua-voucher-engine",
                Name: "Atomic Redis Lua Voucher Engine",
                Description: "Replaces multi-roundtrip locks with atomic SET NX PX + Lua release eliminating voucher double-spend at 5,000+ RPS.",
                OwnerTeam: "Platform Core",
                RolloutPercent: 50,
                LastActiveRolloutPercent: 50,
                TargetRing: "enterprise_ga",
                Killed: false,
                UpdatedAtUtc: "2026-11-28T06:15:00.000Z",
                LinkedExperimentId: "exp_voucher_checkout_v4"),
            new FeatureFlagRule(
                Key: "ai-sprint-copilot-v2",
                Name: "AI Sprint Copilot v2 (Hybrid RAG)",
                Description: "Combines BM25 + semantic vector retrieval for automated story-point risk estimation with <120ms p99 inference.",
                OwnerTeam: "Applied AI",
                RolloutPercent: 25,
                LastActiveRolloutPercent: 25,
                TargetRing: "beta_partners",
                Killed: false,
                UpdatedAtUtc: "2026-11-28T05:40:00.000Z",
                LinkedExperimentId: "exp_copilot_acceptance"),
            new FeatureFlagRule(
                Key: "stripe-tiered-proration",
                Name: "Stripe Tiered Proration Engine",
                Description: "Exact integer-cent graduated usage metering and mid-cycle seat proration with idempotent invoice webhooks.",
                OwnerTeam: "FinOps Billing",
                RolloutPercent: 80,
                LastActiveRolloutPercent: 80,
                TargetRing: "enterprise_ga",
                Killed: false,
                UpdatedAtUtc: "2026-11-28T04:55:00.000Z",
                LinkedExperimentId: "exp_checkout_upgrade_v4"),
            new FeatureFlagRule(
                Key: "zero-downtime-schema-v4",
                Name: "Zero-Downtime PostgreSQL RLS v4",
                Description: "Dual-write tenant partition migration with FORCE ROW LEVEL SECURITY predicate verification in hot transactions.",
                OwnerTeam: "Data Infra",
                RolloutPercent: 15,
                LastActiveRolloutPercent: 15,
                TargetRing: "internal_dogfood",
                Killed: false,
                UpdatedAtUtc: "2026-11-28T03:20:00.000Z")
        };

        foreach (var flag in seeded)
        {
            _featureFlags[flag.Key] = flag;
        }
    }

    private void SeedDlqEvent(
        string id,
        Tenant tenant,
        string provider,
        string eventType,
        string endpointUrl,
        string payloadJson,
        string outcome,
        int? httpStatus,
        string statusLabel,
        int latencyMs,
        long timestampUnix,
        string? failureReason)
    {
        var isDelivered = outcome == "200_ok";
        var attemptCount = isDelivered ? 1 : 3;
        var attempts = new List<WebhookDlqAttempt>(attemptCount);
        var currentTs = timestampUnix;
        SignedWebhookResult latestSigned = WebhookSigner.Sign(tenant.WebhookSigningSecret, payloadJson, currentTs);

        for (var i = 0; i < attemptCount; i++)
        {
            var backoffMs = i == 0 ? 0 : 1000 * (1 << (i - 1));
            currentTs += backoffMs / 1000;
            latestSigned = WebhookSigner.Sign(tenant.WebhookSigningSecret, payloadJson, currentTs);
            var iso = DateTimeOffset.FromUnixTimeSeconds(currentTs).ToString("O");
            attempts.Add(new WebhookDlqAttempt(
                Attempt: i + 1,
                TimestampUtc: iso,
                Outcome: outcome,
                HttpStatus: httpStatus,
                StatusLabel: statusLabel,
                LatencyMs: latencyMs + i * 11,
                BackoffDelayMs: backoffMs,
                SignatureHeader: latestSigned.SignatureHeader,
                ResponseSnippet: isDelivered
                    ? "{\"received\":true,\"idempotent\":true}"
                    : failureReason ?? "Delivery failed"));
        }

        _dlqEvents[id] = new WebhookDlqEvent(
            Id: id,
            TenantId: tenant.Id,
            Provider: provider,
            EventType: eventType,
            EndpointUrl: endpointUrl,
            SigningSecret: tenant.WebhookSigningSecret,
            PayloadJson: payloadJson,
            QueueStatus: isDelivered ? "delivered" : "dlq",
            LatestOutcome: outcome,
            HttpStatus: httpStatus,
            StatusLabel: statusLabel,
            SignatureHeader: latestSigned.SignatureHeader,
            SignatureTimestampUnix: currentTs,
            SignatureVerified: true,
            CreatedAtUtc: attempts[0].TimestampUtc,
            LastAttemptAtUtc: attempts[^1].TimestampUtc,
            Attempts: attempts,
            FailureReason: failureReason);
    }
}
