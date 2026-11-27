namespace OrbitalFlow.Domain.Entities;

public sealed record WebhookEndpoint(
    string Id,
    string TenantId,
    string Url,
    string SigningSecret,
    bool Active);
