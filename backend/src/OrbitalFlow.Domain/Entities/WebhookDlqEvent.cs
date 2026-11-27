namespace OrbitalFlow.Domain.Entities;

public sealed record WebhookDlqAttempt(
    int Attempt,
    string TimestampUtc,
    string Outcome,
    int? HttpStatus,
    string StatusLabel,
    int LatencyMs,
    int BackoffDelayMs,
    string SignatureHeader,
    string ResponseSnippet);

public sealed record WebhookDlqEvent(
    string Id,
    string TenantId,
    string Provider,
    string EventType,
    string EndpointUrl,
    string SigningSecret,
    string PayloadJson,
    string QueueStatus,
    string LatestOutcome,
    int? HttpStatus,
    string StatusLabel,
    string SignatureHeader,
    long SignatureTimestampUnix,
    bool SignatureVerified,
    string CreatedAtUtc,
    string LastAttemptAtUtc,
    IReadOnlyList<WebhookDlqAttempt> Attempts,
    string? FailureReason);
