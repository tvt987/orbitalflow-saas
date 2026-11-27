namespace OrbitalFlow.Domain.Entities;

public sealed record AuditEntry(
    int Seq,
    string Id,
    string TimestampUtc,
    string TenantId,
    string Actor,
    string Role,
    string Action,
    string Category,
    string Target,
    string Outcome,
    string Detail,
    string PrevHash,
    string Hash);
