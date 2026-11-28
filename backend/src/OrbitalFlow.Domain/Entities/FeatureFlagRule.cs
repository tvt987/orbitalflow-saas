namespace OrbitalFlow.Domain.Entities;

public sealed record FeatureFlagRule(
    string Key,
    string Name,
    string Description,
    string OwnerTeam,
    int RolloutPercent,
    int LastActiveRolloutPercent,
    string TargetRing,
    bool Killed,
    string UpdatedAtUtc,
    string? LinkedExperimentId = null);
