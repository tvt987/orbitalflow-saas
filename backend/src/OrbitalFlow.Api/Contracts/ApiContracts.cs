namespace OrbitalFlow.Api.Contracts;

public sealed record CreateIssueRequest(
    string Title,
    string? Description,
    string? Assignee,
    string? Priority,
    int StoryPoints = 5,
    int DurationDays = 2,
    IReadOnlyList<string>? Dependencies = null,
    IReadOnlyList<string>? Tags = null);

public sealed record BillingProrateRequest(
    string PlanId,
    int CurrentSeats,
    int TargetSeats,
    int DaysRemaining,
    int DaysInCycle = 30,
    long ApiCallsCount = 0,
    decimal TaxRatePercent = 20m,
    string TaxLabel = "UK VAT",
    string? CouponCode = null);

public sealed record WebhookSignRequest(
    string EventType,
    string Payload,
    long? TimestampUnix = null,
    string? CustomSecret = null);

public sealed record WebhookSignResponse(
    string TenantId,
    string EventType,
    string EndpointUrl,
    string SignatureHeader,
    string SignatureHex,
    long TimestampUnix,
    bool Verified);

public sealed record PolicyErrorResponse(
    string Error,
    string ReasonCode,
    string Message,
    IReadOnlyList<string> RequiredRoles);
