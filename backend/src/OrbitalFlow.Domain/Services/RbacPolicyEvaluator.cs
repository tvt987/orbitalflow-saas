namespace OrbitalFlow.Domain.Services;

public enum RbacRole
{
    Viewer = 0,
    Member = 1,
    Admin = 2,
    Owner = 3
}

public sealed record RbacPolicyResult(
    bool Allowed,
    string Role,
    string Capability,
    string ReasonCode,
    string Message,
    IReadOnlyList<string> RequiredRoles);

public static class RbacPolicyEvaluator
{
    private static readonly Dictionary<RbacRole, HashSet<string>> Matrix = new()
    {
        [RbacRole.Viewer] = new(StringComparer.OrdinalIgnoreCase)
        {
            "issue:read",
            "billing:read",
            "apikey:read",
            "webhook:read",
            "audit:read"
        },
        [RbacRole.Member] = new(StringComparer.OrdinalIgnoreCase)
        {
            "issue:read",
            "issue:write",
            "billing:read",
            "invoice:export",
            "apikey:read",
            "webhook:read",
            "webhook:replay",
            "audit:read"
        },
        [RbacRole.Admin] = new(StringComparer.OrdinalIgnoreCase)
        {
            "issue:read",
            "issue:write",
            "issue:delete",
            "sprint:manage",
            "billing:read",
            "billing:manage",
            "invoice:export",
            "apikey:read",
            "apikey:create",
            "apikey:rotate",
            "apikey:revoke",
            "webhook:read",
            "webhook:manage",
            "webhook:replay",
            "webhook:dlq_replay",
            "flag:manage",
            "audit:read",
            "audit:export",
            "member:manage"
        },
        [RbacRole.Owner] = new(StringComparer.OrdinalIgnoreCase)
        {
            "issue:read",
            "issue:write",
            "issue:delete",
            "sprint:manage",
            "billing:read",
            "billing:manage",
            "invoice:export",
            "apikey:read",
            "apikey:create",
            "apikey:rotate",
            "apikey:revoke",
            "webhook:read",
            "webhook:manage",
            "webhook:replay",
            "webhook:dlq_replay",
            "flag:manage",
            "audit:read",
            "audit:export",
            "org:settings",
            "member:manage"
        }
    };

    public static bool TryParseRole(string? rawRole, out RbacRole role)
    {
        if (string.IsNullOrWhiteSpace(rawRole))
        {
            role = RbacRole.Viewer;
            return false;
        }

        var normalized = rawRole.Trim()
            .Replace(" ", string.Empty, StringComparison.Ordinal)
            .Replace("-", string.Empty, StringComparison.Ordinal)
            .Replace("_", string.Empty, StringComparison.Ordinal);

        if (string.Equals(normalized, "Engineer", StringComparison.OrdinalIgnoreCase))
        {
            role = RbacRole.Member;
            return true;
        }

        if (string.Equals(normalized, "BillingViewer", StringComparison.OrdinalIgnoreCase))
        {
            role = RbacRole.Viewer;
            return true;
        }

        return Enum.TryParse(normalized, ignoreCase: true, out role) && Enum.IsDefined(role);
    }

    public static IReadOnlyList<string> GetAllowedRoles(string capability)
    {
        var allowed = new List<string>();
        foreach (var role in new[] { RbacRole.Viewer, RbacRole.Member, RbacRole.Admin, RbacRole.Owner })
        {
            if (Matrix[role].Contains(capability))
            {
                allowed.Add(role.ToString());
            }
        }
        return allowed;
    }

    public static RbacPolicyResult Evaluate(
        string? actorTenantId,
        string resourceTenantId,
        string? rawRole,
        string capability)
    {
        var requiredRoles = GetAllowedRoles(capability);

        if (string.IsNullOrWhiteSpace(actorTenantId) ||
            !string.Equals(actorTenantId.Trim(), resourceTenantId.Trim(), StringComparison.OrdinalIgnoreCase))
        {
            return new RbacPolicyResult(
                Allowed: false,
                Role: rawRole ?? "Unknown",
                Capability: capability,
                ReasonCode: "TENANT_MISMATCH",
                Message: $"Cross-tenant access denied: header X-Tenant-Id '{actorTenantId ?? "<missing>"}' cannot access tenant '{resourceTenantId}'.",
                RequiredRoles: requiredRoles);
        }

        if (!TryParseRole(rawRole, out var parsedRole))
        {
            return new RbacPolicyResult(
                Allowed: false,
                Role: rawRole ?? "<missing>",
                Capability: capability,
                ReasonCode: "INVALID_ROLE",
                Message: $"Role '{rawRole ?? "<missing>"}' is not recognized. Valid roles: Viewer, Member, Admin, Owner.",
                RequiredRoles: requiredRoles);
        }

        if (!Matrix[parsedRole].Contains(capability))
        {
            var minRole = requiredRoles.Count > 0 ? requiredRoles[0] : nameof(RbacRole.Owner);
            return new RbacPolicyResult(
                Allowed: false,
                Role: parsedRole.ToString(),
                Capability: capability,
                ReasonCode: "INSUFFICIENT_ROLE",
                Message: $"Role '{parsedRole}' lacks capability '{capability}'. Requires {minRole} or higher.",
                RequiredRoles: requiredRoles);
        }

        return new RbacPolicyResult(
            Allowed: true,
            Role: parsedRole.ToString(),
            Capability: capability,
            ReasonCode: "ALLOWED",
            Message: $"Authorized '{capability}' for role '{parsedRole}' in tenant '{resourceTenantId}'.",
            RequiredRoles: requiredRoles);
    }
}
