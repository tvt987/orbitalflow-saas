using OrbitalFlow.Domain.Services;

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

public sealed record SprintForecastRequest(
    int RemainingStoryPoints,
    IReadOnlyList<int>? HistoricalThroughputs = null,
    double ScopeCreepPercent = 0,
    double TeamCapacityPercent = 0,
    int Iterations = 500,
    int SprintLengthDays = 14,
    uint Seed = 20261127,
    string? StartDateIso = null);

public sealed record WebhookDlqReplayRequest(
    long? TimestampUnix = null);

public sealed record WebhookDlqReplayResponse(
    string EventId,
    string TenantId,
    string Provider,
    string EventType,
    string QueueStatus,
    int HttpStatus,
    string StatusLabel,
    string SignatureHeader,
    string SignatureHex,
    long TimestampUnix,
    bool SignatureVerified,
    int AttemptCount,
    string ReplayedByRole);

public sealed record ExperimentEvaluateRequest(
    int ControlVisitors,
    int ControlConversions,
    int TreatmentVisitors,
    int TreatmentConversions,
    int ConfidenceLevel = 95,
    double ExpectedTreatmentRatio = 0.5,
    string? FlagKey = null,
    string? TenantId = null,
    string? TenantRing = null,
    string? TargetRing = null,
    int? RolloutPercent = null,
    bool? Killed = null);

public sealed record ExperimentEvaluateResponse(
    AbExperimentResult Experiment,
    CanaryEvaluationResult? CanaryBucket);

public sealed record FlagKillSwitchRequest(
    string? Reason = null);

public sealed record FlagKillSwitchResponse(
    string FlagKey,
    string Name,
    int PreviousRolloutPercent,
    int RolloutPercent,
    bool Killed,
    string UpdatedAtUtc,
    string TriggeredByRole,
    string AuditEntryId,
    string AuditHash);

public sealed record WipLittlesLawRequest(
    int ActiveWipItems,
    int WipLimit = 3,
    int CompletedItemsInWindow = 4,
    int WindowDays = 8,
    int RemainingStoryPoints = 23,
    double VelocityPointsPerDay = 1.63);
