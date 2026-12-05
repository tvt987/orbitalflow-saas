using OrbitalFlow.Domain.Entities;

namespace OrbitalFlow.Domain.Services;

public sealed record CpmNode(
    string TaskId,
    string Key,
    string Title,
    string Status,
    int DurationDays,
    IReadOnlyList<string> Dependencies,
    IReadOnlyList<string> Dependents,
    int EarlyStart,
    int EarlyFinish,
    int LateStart,
    int LateFinish,
    int TotalFloat,
    int FreeFloat,
    bool IsCritical);

public sealed record CpmDependencyEdge(
    string FromTaskId,
    string ToTaskId,
    string FromKey,
    string ToKey,
    int FromXDay,
    int ToXDay,
    bool IsCriticalEdge);

public sealed record CpmScheduleResult(
    bool HasCycle,
    IReadOnlyList<string> CycleTaskIds,
    int ProjectDurationDays,
    IReadOnlyList<CpmNode> Nodes,
    IReadOnlyList<string> CriticalPathIds,
    IReadOnlyList<string> CriticalPathKeys,
    int CriticalTaskCount,
    double AverageSlackDays,
    IReadOnlyList<CpmDependencyEdge> DependencyEdges);

public static class CpmScheduler
{
    public static CpmScheduleResult Compute(IReadOnlyList<SprintIssue> issues)
    {
        if (issues.Count == 0)
        {
            return new CpmScheduleResult(
                HasCycle: false,
                CycleTaskIds: [],
                ProjectDurationDays: 0,
                Nodes: [],
                CriticalPathIds: [],
                CriticalPathKeys: [],
                CriticalTaskCount: 0,
                AverageSlackDays: 0,
                DependencyEdges: []);
        }

        var byId = issues.ToDictionary(i => i.Id, StringComparer.Ordinal);
        var validDeps = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        var dependents = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        var inDegree = new Dictionary<string, int>(StringComparer.Ordinal);

        foreach (var issue in issues)
        {
            validDeps[issue.Id] = [];
            dependents[issue.Id] = [];
            inDegree[issue.Id] = 0;
        }

        foreach (var issue in issues)
        {
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var depId in issue.Dependencies)
            {
                if (byId.ContainsKey(depId) && seen.Add(depId))
                {
                    validDeps[issue.Id].Add(depId);
                    dependents[depId].Add(issue.Id);
                    inDegree[issue.Id]++;
                }
            }
        }

        // Kahn's Topological Sort
        var queue = new Queue<string>();
        foreach (var issue in issues)
        {
            if (inDegree[issue.Id] == 0)
            {
                queue.Enqueue(issue.Id);
            }
        }

        var topoOrder = new List<string>(issues.Count);
        while (queue.Count > 0)
        {
            var current = queue.Dequeue();
            topoOrder.Add(current);
            foreach (var next in dependents[current])
            {
                inDegree[next]--;
                if (inDegree[next] == 0)
                {
                    queue.Enqueue(next);
                }
            }
        }

        if (topoOrder.Count != issues.Count)
        {
            var resolved = new HashSet<string>(topoOrder, StringComparer.Ordinal);
            var cycleIds = issues.Where(i => !resolved.Contains(i.Id)).Select(i => i.Id).ToList();
            return new CpmScheduleResult(
                HasCycle: true,
                CycleTaskIds: cycleIds,
                ProjectDurationDays: 0,
                Nodes: [],
                CriticalPathIds: [],
                CriticalPathKeys: [],
                CriticalTaskCount: 0,
                AverageSlackDays: 0,
                DependencyEdges: []);
        }

        // Forward Pass (ES / EF)
        var es = new Dictionary<string, int>(StringComparer.Ordinal);
        var ef = new Dictionary<string, int>(StringComparer.Ordinal);

        foreach (var id in topoOrder)
        {
            var duration = Math.Max(1, byId[id].DurationDays);
            var earlyStart = Math.Max(0, byId[id].StartOffsetDays);
            foreach (var depId in validDeps[id])
            {
                earlyStart = Math.Max(earlyStart, ef[depId]);
            }
            es[id] = earlyStart;
            ef[id] = earlyStart + duration;
        }

        var projectDuration = ef.Values.Max();

        // Backward Pass (LS / LF)
        var ls = new Dictionary<string, int>(StringComparer.Ordinal);
        var lf = new Dictionary<string, int>(StringComparer.Ordinal);

        for (var i = topoOrder.Count - 1; i >= 0; i--)
        {
            var id = topoOrder[i];
            var duration = Math.Max(1, byId[id].DurationDays);
            var succs = dependents[id];
            var lateFinish = succs.Count > 0
                ? succs.Min(s => ls[s])
                : projectDuration;
            lf[id] = lateFinish;
            ls[id] = lateFinish - duration;
        }

        var nodes = new List<CpmNode>(topoOrder.Count);
        var nodeMap = new Dictionary<string, CpmNode>(StringComparer.Ordinal);
        var criticalCount = 0;
        var totalSlackSum = 0;

        foreach (var id in topoOrder)
        {
            var issue = byId[id];
            var duration = Math.Max(1, issue.DurationDays);
            var totalFloat = ls[id] - es[id];
            var succs = dependents[id];
            var minSuccEs = succs.Count > 0 ? succs.Min(s => es[s]) : projectDuration;
            var freeFloat = Math.Max(0, minSuccEs - ef[id]);
            var isCritical = totalFloat == 0;

            if (isCritical) criticalCount++;
            totalSlackSum += totalFloat;

            var node = new CpmNode(
                TaskId: id,
                Key: issue.Key,
                Title: issue.Title,
                Status: issue.Status,
                DurationDays: duration,
                Dependencies: validDeps[id],
                Dependents: succs,
                EarlyStart: es[id],
                EarlyFinish: ef[id],
                LateStart: ls[id],
                LateFinish: lf[id],
                TotalFloat: totalFloat,
                FreeFloat: freeFloat,
                IsCritical: isCritical);

            nodes.Add(node);
            nodeMap[id] = node;
        }

        // Reconstruct primary zero-float critical path chain (supports ES=0 and SNET starts)
        var criticalPathIds = new List<string>();
        var criticalPathKeys = new List<string>();
        var firstCritical = nodes
            .Where(n => n.IsCritical && !n.Dependencies.Any(dId =>
                nodeMap.TryGetValue(dId, out var pred) &&
                pred.IsCritical &&
                pred.EarlyFinish == n.EarlyStart))
            .OrderBy(n => n.EarlyStart)
            .FirstOrDefault();
        if (firstCritical is not null)
        {
            var visited = new HashSet<string>(StringComparer.Ordinal);
            var cursor = firstCritical;
            while (cursor is not null && visited.Add(cursor.TaskId))
            {
                criticalPathIds.Add(cursor.TaskId);
                criticalPathKeys.Add(cursor.Key);
                var nextId = cursor.Dependents.FirstOrDefault(d =>
                    nodeMap.TryGetValue(d, out var cand) &&
                    cand.IsCritical &&
                    cand.EarlyStart == cursor.EarlyFinish);
                cursor = nextId is not null ? nodeMap[nextId] : null;
            }
        }

        // Build SVG/API dependency edges
        var edges = new List<CpmDependencyEdge>();
        foreach (var node in nodes)
        {
            foreach (var depId in node.Dependencies)
            {
                var pred = nodeMap[depId];
                var isCriticalEdge = pred.IsCritical && node.IsCritical && pred.EarlyFinish == node.EarlyStart;
                edges.Add(new CpmDependencyEdge(
                    FromTaskId: pred.TaskId,
                    ToTaskId: node.TaskId,
                    FromKey: pred.Key,
                    ToKey: node.Key,
                    FromXDay: pred.EarlyFinish,
                    ToXDay: node.EarlyStart,
                    IsCriticalEdge: isCriticalEdge));
            }
        }

        return new CpmScheduleResult(
            HasCycle: false,
            CycleTaskIds: [],
            ProjectDurationDays: projectDuration,
            Nodes: nodes,
            CriticalPathIds: criticalPathIds,
            CriticalPathKeys: criticalPathKeys,
            CriticalTaskCount: criticalCount,
            AverageSlackDays: Math.Round((double)totalSlackSum / nodes.Count, 2, MidpointRounding.AwayFromZero),
            DependencyEdges: edges);
    }
}
