/**
 * Sprint Kanban & Critical Path Method (CPM) Gantt Engine
 * Computes ES/EF/LS/LF, Total Float, Free Float, Critical Path, Cycle Detection,
 * Kanban WIP enforcement, and Sprint Burnup / Velocity curves.
 */

export type TaskStatus = 'backlog' | 'in_progress' | 'in_review' | 'done';
export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low';

export interface IssueComment {
  id: string;
  author: string;
  role: 'Owner' | 'Admin' | 'Member' | 'Viewer';
  body: string;
  createdAtIso: string;
}

export interface SprintTask {
  id: string;
  key: string;
  orgId: string;
  title: string;
  assignee: string;
  status: TaskStatus;
  priority: TaskPriority;
  storyPoints: number;
  durationDays: number;
  dependencies: string[];
  /** Optional War-Room SNET (Start No Earlier Than) horizontal drag offset in days */
  startOffsetDays?: number;
  completedDay?: number;
  tags: string[];
  description?: string;
  comments?: IssueComment[];
}

export interface GanttDependencyEdge {
  id: string;
  fromTaskId: string;
  toTaskId: string;
  fromKey: string;
  toKey: string;
  fromRowIndex: number;
  toRowIndex: number;
  fromXDay: number;
  toXDay: number;
  isCriticalEdge: boolean;
}

export interface WipLimits {
  backlog: number;
  in_progress: number;
  in_review: number;
  done: number;
}

export interface CpmNode {
  taskId: string;
  key: string;
  title: string;
  status: TaskStatus;
  durationDays: number;
  dependencies: string[];
  dependents: string[];
  earlyStart: number;
  earlyFinish: number;
  lateStart: number;
  lateFinish: number;
  totalFloat: number;
  freeFloat: number;
  isCritical: boolean;
}

export interface CpmScheduleResult {
  hasCycle: boolean;
  cycleTaskIds: string[];
  projectDurationDays: number;
  nodes: CpmNode[];
  nodeMap: Record<string, CpmNode>;
  criticalPathIds: string[];
  criticalTaskCount: number;
  averageSlackDays: number;
}

export interface StageTransitionValidation {
  allowed: boolean;
  reason?: string;
  code: 'OK' | 'TASK_NOT_FOUND' | 'WIP_LIMIT_EXCEEDED' | 'INCOMPLETE_DEPENDENCIES' | 'SAME_STATUS';
  currentWip?: number;
  wipLimit?: number;
  blockingDependencies?: string[];
}

export interface BurnupPoint {
  day: number;
  totalScopePoints: number;
  idealCompletedPoints: number;
  actualCompletedPoints: number;
}

export interface SprintBurnupSummary {
  sprintDays: number;
  totalPoints: number;
  completedPoints: number;
  remainingPoints: number;
  completionPct: number;
  velocityPointsPerDay: number;
  projectedFinishDay: number;
  slaStatus: 'on_track' | 'at_risk' | 'breached';
  series: BurnupPoint[];
}

export type WipCongestionStatus = 'FLOW_HEALTHY' | 'AT_CAPACITY' | 'BOTTLENECK_OVERLOAD';

export interface LittlesLawWipInput {
  activeWipItems: number;
  wipLimit: number;
  completedItemsInWindow: number;
  windowDays: number;
  remainingStoryPoints: number;
  velocityPointsPerDay: number;
}

export interface LittlesLawWipResult {
  activeWipItems: number;
  wipLimit: number;
  throughputItemsPerDay: number;
  cycleTimeDays: number;
  leadTimeDays: number;
  wipUtilizationRatio: number;
  queueWaitDays: number;
  congestionStatus: WipCongestionStatus;
}

/**
 * Computes exact Little's Law (W = L / lambda) cycle time, Kingman-inspired WIP
 * congestion wait penalty, and story-point lead time — bit-identical with .NET 10
 * LittlesLawWipAnalyzer.
 */
export function computeLittlesLawWip(input: LittlesLawWipInput): LittlesLawWipResult {
  const activeWipItems = Math.max(0, Math.round(input.activeWipItems));
  const wipLimit = Math.max(1, Math.round(input.wipLimit));
  const windowDays = Math.max(1, Math.round(input.windowDays));
  const completedItems = Math.max(0, Math.round(input.completedItemsInWindow));
  const remainingPts = Math.max(0, Math.round(input.remainingStoryPoints));
  const velocityPtsPerDay = Math.max(0.1, Number(input.velocityPointsPerDay) || 0.1);

  const rawThroughput = completedItems > 0 ? completedItems / windowDays : 0.25;
  const throughputItemsPerDay = Number(rawThroughput.toFixed(4));
  const cycleTimeDays =
    activeWipItems === 0 ? 0 : Number((activeWipItems / rawThroughput).toFixed(2));
  const leadTimeDays =
    remainingPts === 0 ? 0 : Number((remainingPts / velocityPtsPerDay).toFixed(2));
  const rawUtil = activeWipItems / wipLimit;
  const wipUtilizationRatio = Number(rawUtil.toFixed(4));

  const overloadExcess = Math.max(0, activeWipItems - wipLimit);
  const queueWaitDays =
    overloadExcess === 0 ? 0 : Number((overloadExcess / rawThroughput).toFixed(2));

  let congestionStatus: WipCongestionStatus = 'FLOW_HEALTHY';
  if (rawUtil > 1.0) {
    congestionStatus = 'BOTTLENECK_OVERLOAD';
  } else if (rawUtil >= 0.8) {
    congestionStatus = 'AT_CAPACITY';
  }

  return {
    activeWipItems,
    wipLimit,
    throughputItemsPerDay,
    cycleTimeDays,
    leadTimeDays,
    wipUtilizationRatio,
    queueWaitDays,
    congestionStatus,
  };
}

export const DEFAULT_WIP_LIMITS: WipLimits = {
  backlog: 99,
  in_progress: 3,
  in_review: 2,
  done: 99,
};

export const STATUS_ORDER: readonly TaskStatus[] = ['backlog', 'in_progress', 'in_review', 'done'] as const;

/**
 * Computes full Critical Path Method (CPM) schedule via Kahn's Topological Sort +
 * Forward Pass (ES/EF) + Backward Pass (LS/LF) + Total/Free Float.
 */
export function computeCpmSchedule(tasks: readonly SprintTask[]): CpmScheduleResult {
  if (tasks.length === 0) {
    return {
      hasCycle: false,
      cycleTaskIds: [],
      projectDurationDays: 0,
      nodes: [],
      nodeMap: {},
      criticalPathIds: [],
      criticalTaskCount: 0,
      averageSlackDays: 0,
    };
  }

  const taskById = new Map<string, SprintTask>();
  for (const t of tasks) {
    taskById.set(t.id, t);
  }

  // Filter valid dependencies belonging to this task set
  const validDeps = new Map<string, string[]>();
  const dependents = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const t of tasks) {
    validDeps.set(t.id, []);
    dependents.set(t.id, []);
    inDegree.set(t.id, 0);
  }

  for (const t of tasks) {
    const seen = new Set<string>();
    for (const depId of t.dependencies) {
      if (taskById.has(depId) && !seen.has(depId)) {
        seen.add(depId);
        validDeps.get(t.id)!.push(depId);
        dependents.get(depId)!.push(t.id);
        inDegree.set(t.id, (inDegree.get(t.id) ?? 0) + 1);
      }
    }
  }

  // Kahn's topological sort
  const queue: string[] = [];
  for (const t of tasks) {
    if ((inDegree.get(t.id) ?? 0) === 0) {
      queue.push(t.id);
    }
  }

  const topoOrder: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    topoOrder.push(current);
    for (const next of dependents.get(current) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        queue.push(next);
      }
    }
  }

  if (topoOrder.length !== tasks.length) {
    const inOrder = new Set(topoOrder);
    const cycleTaskIds = tasks.filter((t) => !inOrder.has(t.id)).map((t) => t.id);
    return {
      hasCycle: true,
      cycleTaskIds,
      projectDurationDays: 0,
      nodes: [],
      nodeMap: {},
      criticalPathIds: [],
      criticalTaskCount: 0,
      averageSlackDays: 0,
    };
  }

  // Forward pass: Early Start & Early Finish
  const es = new Map<string, number>();
  const ef = new Map<string, number>();

  for (const id of topoOrder) {
    const task = taskById.get(id)!;
    const duration = Math.max(1, Math.round(task.durationDays));
    const deps = validDeps.get(id) ?? [];
    let earlyStart = Math.max(0, Math.round(task.startOffsetDays ?? 0));
    for (const d of deps) {
      earlyStart = Math.max(earlyStart, ef.get(d) ?? 0);
    }
    es.set(id, earlyStart);
    ef.set(id, earlyStart + duration);
  }

  let projectDurationDays = 0;
  for (const val of ef.values()) {
    if (val > projectDurationDays) projectDurationDays = val;
  }

  // Backward pass: Late Finish & Late Start
  const ls = new Map<string, number>();
  const lf = new Map<string, number>();

  for (let i = topoOrder.length - 1; i >= 0; i--) {
    const id = topoOrder[i];
    const task = taskById.get(id)!;
    const duration = Math.max(1, Math.round(task.durationDays));
    const succs = dependents.get(id) ?? [];
    let lateFinish = projectDurationDays;
    if (succs.length > 0) {
      lateFinish = Infinity;
      for (const s of succs) {
        lateFinish = Math.min(lateFinish, ls.get(s) ?? projectDurationDays);
      }
    }
    lf.set(id, lateFinish);
    ls.set(id, lateFinish - duration);
  }

  // Assemble nodes & compute Total Float and Free Float
  const nodeMap: Record<string, CpmNode> = {};
  const nodes: CpmNode[] = [];

  let totalSlackSum = 0;
  let criticalTaskCount = 0;

  for (const id of topoOrder) {
    const task = taskById.get(id)!;
    const duration = Math.max(1, Math.round(task.durationDays));
    const earlyStart = es.get(id) ?? 0;
    const earlyFinish = ef.get(id) ?? duration;
    const lateStart = ls.get(id) ?? 0;
    const lateFinish = lf.get(id) ?? duration;
    const totalFloat = lateStart - earlyStart;
    const succs = dependents.get(id) ?? [];
    const minSuccEs =
      succs.length > 0
        ? Math.min(...succs.map((s) => es.get(s) ?? projectDurationDays))
        : projectDurationDays;
    const freeFloat = Math.max(0, minSuccEs - earlyFinish);
    const isCritical = totalFloat === 0;

    if (isCritical) criticalTaskCount++;
    totalSlackSum += totalFloat;

    const node: CpmNode = {
      taskId: id,
      key: task.key,
      title: task.title,
      status: task.status,
      durationDays: duration,
      dependencies: [...(validDeps.get(id) ?? [])],
      dependents: [...succs],
      earlyStart,
      earlyFinish,
      lateStart,
      lateFinish,
      totalFloat,
      freeFloat,
      isCritical,
    };
    nodeMap[id] = node;
    nodes.push(node);
  }

  // Reconstruct primary critical path chain (supports both ES=0 roots and SNET-constrained critical starts)
  const criticalPathIds: string[] = [];
  const criticalStarts = nodes
    .filter(
      (n) =>
        n.isCritical &&
        !n.dependencies.some(
          (dId) => nodeMap[dId]?.isCritical && nodeMap[dId].earlyFinish === n.earlyStart
        )
    )
    .sort((a, b) => a.earlyStart - b.earlyStart);
  if (criticalStarts.length > 0) {
    let cursor: CpmNode | undefined = criticalStarts[0];
    const visited = new Set<string>();
    while (cursor && !visited.has(cursor.taskId)) {
      const currentNode: CpmNode = cursor;
      visited.add(currentNode.taskId);
      criticalPathIds.push(currentNode.taskId);
      const nextId: string | undefined = currentNode.dependents.find(
        (dId) => nodeMap[dId]?.isCritical && nodeMap[dId].earlyStart === currentNode.earlyFinish
      );
      cursor = nextId ? nodeMap[nextId] : undefined;
    }
  }

  return {
    hasCycle: false,
    cycleTaskIds: [],
    projectDurationDays,
    nodes,
    nodeMap,
    criticalPathIds,
    criticalTaskCount,
    averageSlackDays: Number((totalSlackSum / nodes.length).toFixed(2)),
  };
}

/**
 * Checks whether adding dependency `depId` to `taskId` would introduce a cycle.
 */
export function wouldCreateCycle(
  tasks: readonly SprintTask[],
  taskId: string,
  candidateDepId: string
): boolean {
  if (taskId === candidateDepId) return true;
  const simulated = tasks.map((t) =>
    t.id === taskId ? { ...t, dependencies: [...new Set([...t.dependencies, candidateDepId])] } : t
  );
  return computeCpmSchedule(simulated).hasCycle;
}

/**
 * Validates moving a task to a target Kanban status against WIP limits and dependency readiness.
 */
export function validateStageTransition(
  tasks: readonly SprintTask[],
  taskId: string,
  targetStatus: TaskStatus,
  wipLimits: WipLimits = DEFAULT_WIP_LIMITS,
  enforceDepCompletionOnDone = false
): StageTransitionValidation {
  const task = tasks.find((t) => t.id === taskId);
  if (!task) {
    return { allowed: false, code: 'TASK_NOT_FOUND', reason: `Task "${taskId}" not found.` };
  }
  if (task.status === targetStatus) {
    return { allowed: false, code: 'SAME_STATUS', reason: `Task "${task.key}" is already in ${targetStatus}.` };
  }

  const currentWip = tasks.filter((t) => t.status === targetStatus).length;
  const wipLimit = wipLimits[targetStatus];
  if (currentWip >= wipLimit) {
    return {
      allowed: false,
      code: 'WIP_LIMIT_EXCEEDED',
      reason: `WIP limit reached for "${targetStatus}" (${currentWip}/${wipLimit}). Finish or move an active item first.`,
      currentWip,
      wipLimit,
    };
  }

  if (enforceDepCompletionOnDone && targetStatus === 'done' && task.dependencies.length > 0) {
    const taskMap = new Map(tasks.map((t) => [t.id, t]));
    const blocking = task.dependencies
      .map((depId) => taskMap.get(depId))
      .filter((d): d is SprintTask => Boolean(d && d.status !== 'done'))
      .map((d) => d.key);

    if (blocking.length > 0) {
      return {
        allowed: false,
        code: 'INCOMPLETE_DEPENDENCIES',
        reason: `Cannot mark "${task.key}" Done while dependencies remain open: ${blocking.join(', ')}.`,
        blockingDependencies: blocking,
      };
    }
  }

  return { allowed: true, code: 'OK', currentWip, wipLimit };
}

/**
 * Pure immutable stage transition.
 */
export function transitionTaskStage(
  tasks: readonly SprintTask[],
  taskId: string,
  targetStatus: TaskStatus,
  wipLimits: WipLimits = DEFAULT_WIP_LIMITS,
  currentSprintDay = 7
): { tasks: SprintTask[]; validation: StageTransitionValidation } {
  const validation = validateStageTransition(tasks, taskId, targetStatus, wipLimits, false);
  if (!validation.allowed) {
    return { tasks: [...tasks], validation };
  }

  const updated = tasks.map((t) => {
    if (t.id !== taskId) return t;
    return {
      ...t,
      status: targetStatus,
      completedDay: targetStatus === 'done' ? t.completedDay ?? currentSprintDay : undefined,
    };
  });

  return { tasks: updated, validation };
}

/**
 * Pure immutable task creation with deterministic key numbering.
 */
export function createSprintTask(
  tasks: readonly SprintTask[],
  input: {
    orgId: string;
    orgPrefix: string;
    title: string;
    assignee: string;
    priority: TaskPriority;
    storyPoints: number;
    durationDays: number;
    dependencies: string[];
    tags?: string[];
  }
): { tasks: SprintTask[]; created: SprintTask; error?: string } {
  const trimmedTitle = input.title.trim();
  if (!trimmedTitle) {
    throw new Error('Task title is required.');
  }

  const existingNumbers = tasks
    .map((t) => {
      const m = t.key.match(/-(\d+)$/);
      return m ? parseInt(m[1], 10) : 100;
    });
  const nextNum = (existingNumbers.length > 0 ? Math.max(...existingNumbers) : 100) + 1;
  const key = `${input.orgPrefix}-${nextNum}`;
  const id = `${input.orgId}-${key.toLowerCase()}`;

  const created: SprintTask = {
    id,
    key,
    orgId: input.orgId,
    title: trimmedTitle,
    assignee: input.assignee.trim() || 'Unassigned',
    status: 'backlog',
    priority: input.priority,
    storyPoints: Math.max(1, Math.min(21, Math.round(input.storyPoints))),
    durationDays: Math.max(1, Math.min(30, Math.round(input.durationDays))),
    dependencies: input.dependencies.filter((d) => tasks.some((t) => t.id === d)),
    tags: input.tags && input.tags.length > 0 ? input.tags : ['engineering'],
  };

  const nextTasks = [...tasks, created];
  if (computeCpmSchedule(nextTasks).hasCycle) {
    return { tasks: [...tasks], created, error: 'Dependency cycle detected.' };
  }
  return { tasks: nextTasks, created };
}

/**
 * Computes Sprint Burnup & Velocity projection curve for SVG telemetry charts.
 */
export function computeSprintBurnup(
  tasks: readonly SprintTask[],
  sprintDays = 14,
  currentDay = 8
): SprintBurnupSummary {
  const safeSprintDays = Math.max(1, sprintDays);
  const clampedDay = Math.max(1, Math.min(safeSprintDays, currentDay));
  const totalPoints = tasks.reduce((sum, t) => sum + t.storyPoints, 0);
  const completedTasks = tasks.filter((t) => t.status === 'done');
  const completedPoints = completedTasks.reduce((sum, t) => sum + t.storyPoints, 0);
  const remainingPoints = Math.max(0, totalPoints - completedPoints);
  const completionPct = totalPoints > 0 ? Number(((completedPoints / totalPoints) * 100).toFixed(1)) : 0;

  const series: BurnupPoint[] = [];
  for (let day = 0; day <= safeSprintDays; day++) {
    const ideal = Number(((totalPoints * day) / safeSprintDays).toFixed(1));
    let actual = 0;
    if (day <= clampedDay) {
      actual = completedTasks
        .filter((t) => (t.completedDay ?? clampedDay) <= day)
        .reduce((sum, t) => sum + t.storyPoints, 0);
    } else {
      actual = completedPoints;
    }
    series.push({
      day,
      totalScopePoints: totalPoints,
      idealCompletedPoints: ideal,
      actualCompletedPoints: actual,
    });
  }

  const velocityPointsPerDay = Number((completedPoints / clampedDay).toFixed(2));
  const projectedFinishDay =
    velocityPointsPerDay > 0
      ? Math.ceil(totalPoints / velocityPointsPerDay)
      : safeSprintDays + 7;

  let slaStatus: 'on_track' | 'at_risk' | 'breached' = 'on_track';
  if (remainingPoints === 0) {
    slaStatus = 'on_track';
  } else if (projectedFinishDay > safeSprintDays + 2) {
    slaStatus = 'breached';
  } else if (projectedFinishDay > safeSprintDays) {
    slaStatus = 'at_risk';
  }

  return {
    sprintDays: safeSprintDays,
    totalPoints,
    completedPoints,
    remainingPoints,
    completionPct,
    velocityPointsPerDay,
    projectedFinishDay,
    slaStatus,
    series,
  };
}

export interface SprintTaskUpdatePatch {
  title?: string;
  assignee?: string;
  priority?: TaskPriority;
  storyPoints?: number;
  durationDays?: number;
  description?: string;
  dependencies?: string[];
  tags?: string[];
}

/**
 * Pure immutable task detail update with validation & dependency cycle prevention.
 */
export function updateSprintTask(
  tasks: readonly SprintTask[],
  taskId: string,
  patch: SprintTaskUpdatePatch
): { tasks: SprintTask[]; updated: SprintTask | null; error?: string } {
  const existing = tasks.find((t) => t.id === taskId);
  if (!existing) {
    return { tasks: [...tasks], updated: null, error: `Task "${taskId}" not found.` };
  }

  const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
  if (!nextTitle) {
    return { tasks: [...tasks], updated: null, error: 'Task title cannot be empty.' };
  }

  const nextDeps =
    patch.dependencies !== undefined
      ? [...new Set(patch.dependencies.filter((d) => d !== taskId && tasks.some((t) => t.id === d)))]
      : existing.dependencies;

  const updatedTask: SprintTask = {
    ...existing,
    title: nextTitle,
    assignee: patch.assignee !== undefined ? patch.assignee.trim() || 'Unassigned' : existing.assignee,
    priority: patch.priority ?? existing.priority,
    storyPoints:
      patch.storyPoints !== undefined
        ? Math.max(1, Math.min(21, Math.round(patch.storyPoints)))
        : existing.storyPoints,
    durationDays:
      patch.durationDays !== undefined
        ? Math.max(1, Math.min(30, Math.round(patch.durationDays)))
        : existing.durationDays,
    description: patch.description !== undefined ? patch.description : existing.description,
    dependencies: nextDeps,
    tags: patch.tags !== undefined ? patch.tags : existing.tags,
  };

  const nextTasks = tasks.map((t) => (t.id === taskId ? updatedTask : t));
  if (patch.dependencies !== undefined && computeCpmSchedule(nextTasks).hasCycle) {
    return {
      tasks: [...tasks],
      updated: null,
      error: 'Circular dependency detected — update rejected.',
    };
  }

  return { tasks: nextTasks, updated: updatedTask };
}

/**
 * Pure immutable append of a threaded team comment to a SprintTask.
 */
export function addTaskComment(
  tasks: readonly SprintTask[],
  taskId: string,
  input: {
    author: string;
    role: 'Owner' | 'Admin' | 'Member' | 'Viewer';
    body: string;
    createdAtIso?: string;
    id?: string;
  }
): { tasks: SprintTask[]; comment: IssueComment | null; error?: string } {
  const existing = tasks.find((t) => t.id === taskId);
  if (!existing) {
    return { tasks: [...tasks], comment: null, error: `Task "${taskId}" not found.` };
  }
  const cleanBody = input.body.trim();
  if (!cleanBody) {
    return { tasks: [...tasks], comment: null, error: 'Comment body cannot be empty.' };
  }

  const prevComments = existing.comments ?? [];
  const comment: IssueComment = {
    id: input.id ?? `cmt_${existing.key.toLowerCase()}_${prevComments.length + 1}_${Date.now().toString(36)}`,
    author: input.author.trim() || 'Team Member',
    role: input.role,
    body: cleanBody,
    createdAtIso: input.createdAtIso ?? new Date().toISOString(),
  };

  const nextTasks = tasks.map((t) =>
    t.id === taskId ? { ...t, comments: [...prevComments, comment] } : t
  );

  return { tasks: nextTasks, comment };
}

/**
 * Computes deterministic SVG dependency connector edges from a solved CPM schedule.
 * An edge is critical iff both endpoints are critical AND predecessor EF === dependent ES.
 */
export function computeGanttDependencyEdges(schedule: CpmScheduleResult): GanttDependencyEdge[] {
  if (schedule.hasCycle || schedule.nodes.length === 0) return [];

  const rowIndexById = new Map<string, number>();
  schedule.nodes.forEach((node, idx) => rowIndexById.set(node.taskId, idx));

  const edges: GanttDependencyEdge[] = [];
  for (const node of schedule.nodes) {
    const toRowIndex = rowIndexById.get(node.taskId);
    if (toRowIndex === undefined) continue;

    for (const depId of node.dependencies) {
      const pred = schedule.nodeMap[depId];
      const fromRowIndex = rowIndexById.get(depId);
      if (!pred || fromRowIndex === undefined) continue;

      const isCriticalEdge =
        pred.isCritical && node.isCritical && pred.earlyFinish === node.earlyStart;

      edges.push({
        id: `${pred.taskId}->${node.taskId}`,
        fromTaskId: pred.taskId,
        toTaskId: node.taskId,
        fromKey: pred.key,
        toKey: node.key,
        fromRowIndex,
        toRowIndex,
        fromXDay: pred.earlyFinish,
        toXDay: node.earlyStart,
        isCriticalEdge,
      });
    }
  }

  return edges;
}
