namespace OrbitalFlow.Domain.Entities;

public sealed record WipLimits(
    int Backlog = 99,
    int InProgress = 3,
    int InReview = 2,
    int Done = 99);

public sealed record Tenant(
    string Id,
    string Slug,
    string Name,
    string Prefix,
    string Region,
    string PlanId,
    string TaxLabel,
    decimal TaxRatePercent,
    string WebhookEndpointUrl,
    string WebhookSigningSecret,
    WipLimits WipLimits,
    string PrimaryActor);
