using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using OrbitalFlow.Domain.Entities;

namespace OrbitalFlow.Domain.Services;

public sealed record AuditChainVerificationResult(
    bool Valid,
    int TotalEntries,
    int? BrokenAtIndex,
    string? LatestHash,
    string Reason);

public static class AuditHashChainLedger
{
    public const string GenesisHash = "0000000000000000000000000000000000000000000000000000000000000000";

    private static readonly JsonSerializerOptions CanonicalJsonOptions = new()
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    public static string ComputeEntryHash(
        int seq,
        string id,
        string timestampUtc,
        string tenantId,
        string actor,
        string role,
        string action,
        string category,
        string target,
        string outcome,
        string detail,
        string prevHash)
    {
        var canonicalBody = JsonSerializer.Serialize(new
        {
            seq,
            id,
            timestampUtc,
            tenantId,
            actor,
            role,
            action,
            category,
            target,
            outcome,
            detail,
            prevHash
        }, CanonicalJsonOptions);

        var payload = $"{prevHash}|{canonicalBody}";
        var hashBytes = SHA256.HashData(Encoding.UTF8.GetBytes(payload));
        return Convert.ToHexStringLower(hashBytes);
    }

    public static AuditEntry Append(
        IList<AuditEntry> chain,
        string tenantId,
        string actor,
        string role,
        string action,
        string category,
        string target,
        string outcome,
        string detail,
        string? timestampUtc = null)
    {
        var prev = chain.Count > 0 ? chain[^1] : null;
        var seq = prev is not null ? prev.Seq + 1 : 1;
        var prevHash = prev is not null ? prev.Hash : GenesisHash;
        var id = $"aud_{seq:D5}";
        var ts = timestampUtc ?? DateTimeOffset.UtcNow.ToString("O");

        var hash = ComputeEntryHash(
            seq, id, ts, tenantId, actor, role, action, category, target, outcome, detail, prevHash);

        var entry = new AuditEntry(
            Seq: seq,
            Id: id,
            TimestampUtc: ts,
            TenantId: tenantId,
            Actor: actor,
            Role: role,
            Action: action,
            Category: category,
            Target: target,
            Outcome: outcome,
            Detail: detail,
            PrevHash: prevHash,
            Hash: hash);

        chain.Add(entry);
        return entry;
    }

    public static AuditChainVerificationResult Verify(IReadOnlyList<AuditEntry> chain)
    {
        if (chain.Count == 0)
        {
            return new AuditChainVerificationResult(
                Valid: true,
                TotalEntries: 0,
                BrokenAtIndex: null,
                LatestHash: GenesisHash,
                Reason: "Empty audit ledger verified.");
        }

        for (var i = 0; i < chain.Count; i++)
        {
            var entry = chain[i];
            var expectedPrev = i == 0 ? GenesisHash : chain[i - 1].Hash;
            if (!string.Equals(entry.PrevHash, expectedPrev, StringComparison.Ordinal))
            {
                return new AuditChainVerificationResult(
                    Valid: false,
                    TotalEntries: chain.Count,
                    BrokenAtIndex: i,
                    LatestHash: chain[^1].Hash,
                    Reason: $"Broken prevHash chain link at seq #{entry.Seq} ({entry.Id}).");
            }

            var recomputed = ComputeEntryHash(
                entry.Seq,
                entry.Id,
                entry.TimestampUtc,
                entry.TenantId,
                entry.Actor,
                entry.Role,
                entry.Action,
                entry.Category,
                entry.Target,
                entry.Outcome,
                entry.Detail,
                entry.PrevHash);

            if (!string.Equals(entry.Hash, recomputed, StringComparison.Ordinal))
            {
                return new AuditChainVerificationResult(
                    Valid: false,
                    TotalEntries: chain.Count,
                    BrokenAtIndex: i,
                    LatestHash: chain[^1].Hash,
                    Reason: $"Tampered payload SHA-256 mismatch at seq #{entry.Seq} ({entry.Id}).");
            }
        }

        return new AuditChainVerificationResult(
            Valid: true,
            TotalEntries: chain.Count,
            BrokenAtIndex: null,
            LatestHash: chain[^1].Hash,
            Reason: $"All {chain.Count} chained entries verified against SHA-256 hashes.");
    }
}
