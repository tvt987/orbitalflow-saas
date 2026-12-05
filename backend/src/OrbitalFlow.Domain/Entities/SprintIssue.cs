namespace OrbitalFlow.Domain.Entities;

public sealed record IssueComment(
    string Id,
    string Author,
    string Role,
    string Body,
    DateTimeOffset CreatedAtUtc);

public sealed record SprintIssue(
    string Id,
    string Key,
    string TenantId,
    string Title,
    string Description,
    string Assignee,
    string Status,
    string Priority,
    int StoryPoints,
    int DurationDays,
    IReadOnlyList<string> Dependencies,
    IReadOnlyList<string> Tags,
    IReadOnlyList<IssueComment> Comments,
    int? CompletedDay = null,
    int StartOffsetDays = 0);
