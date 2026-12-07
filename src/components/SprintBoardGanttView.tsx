import React, {
  Suspense,
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { OrganizationProfile } from '../data/seedData';
import type { PolicyEvaluation, RbacRole } from '../engines/rbacEngine';
import { canPerform } from '../engines/rbacEngine';
import {
  STATUS_ORDER,
  type SprintTask,
  type TaskPriority,
  type TaskStatus,
  addTaskComment,
  computeCpmSchedule,
  computeGanttDependencyEdges,
  computeSprintBurnup,
  createSprintTask,
  transitionTaskStage,
  updateSprintTask,
  wouldCreateCycle,
} from '../engines/sprintGanttEngine';
import type { Translations } from '../i18n/translations';
import {
  AlertTriangleIcon,
  CloseIcon,
  GripVerticalIcon,
  MessageSquareIcon,
  PlusIcon,
  RedoIcon,
  UndoIcon,
} from './Icons';
import { GuardedButton } from './PermissionGuard';

const IssueDetailDrawer = React.lazy(() => import('./IssueDetailDrawer'));

interface SprintBoardGanttViewProps {
  t: Translations;
  org: OrganizationProfile;
  role: RbacRole;
  tasks: SprintTask[];
  canUndoHistory: boolean;
  canRedoHistory: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  onUndo: () => void;
  onRedo: () => void;
  onTasksChange: (
    nextTasks: SprintTask[],
    auditAction: string,
    target: string,
    detail: string,
    historyLabel?: string
  ) => void;
  onRbacDenied: (evaluation: PolicyEvaluation, target: string) => void;
}

type SprintSubTab = 'kanban' | 'gantt' | 'burnup';

interface PointerDragState {
  taskId: string;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  offsetX: number;
  offsetY: number;
  cardWidth: number;
  active: boolean;
}

interface GanttResizeState {
  taskId: string;
  startX: number;
  initialDuration: number;
  previewDuration: number;
}

const GANTT_ROW_H = 58;

const PRIORITY_STYLES: Record<TaskPriority, { bg: string; fg: string }> = {
  urgent: { bg: 'var(--danger-bg)', fg: 'var(--danger-fg)' },
  high: { bg: 'var(--amber-bg)', fg: 'var(--amber-fg)' },
  medium: { bg: 'var(--brand-tint)', fg: 'var(--brand-primary)' },
  low: { bg: 'var(--bg-subtle)', fg: 'var(--ink-muted)' },
};

function findDropZoneAtPoint(x: number, y: number): TaskStatus | null {
  if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') {
    return null;
  }
  const elements = document.elementsFromPoint(x, y);
  for (const el of elements) {
    const status = el.getAttribute('data-kanban-dropzone');
    if (status && STATUS_ORDER.includes(status as TaskStatus)) {
      return status as TaskStatus;
    }
  }
  return null;
}

export const SprintBoardGanttView: React.FC<SprintBoardGanttViewProps> = ({
  t,
  org,
  role,
  tasks,
  canUndoHistory,
  canRedoHistory,
  undoLabel,
  redoLabel,
  onUndo,
  onRedo,
  onTasksChange,
  onRbacDenied,
}) => {
  const [subTab, setSubTab] = useState<SprintSubTab>('kanban');
  const [wipNotice, setWipNotice] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [pointerDrag, setPointerDrag] = useState<PointerDragState | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<TaskStatus | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Gantt interactive resize + SVG measurement
  const ganttTimelineRef = useRef<HTMLDivElement | null>(null);
  const [timelineWidth, setTimelineWidth] = useState(460);
  const [ganttResize, setGanttResize] = useState<GanttResizeState | null>(null);

  // Create issue form state
  const [newTitle, setNewTitle] = useState('');
  const [newAssignee, setNewAssignee] = useState('T. Van Tinh');
  const [newPriority, setNewPriority] = useState<TaskPriority>('high');
  const [newPoints, setNewPoints] = useState(5);
  const [newDuration, setNewDuration] = useState(3);
  const [newDeps, setNewDeps] = useState<string[]>([]);

  // Live preview tasks when resizing a Gantt bar
  const displayTasks = useMemo(() => {
    if (!ganttResize) return tasks;
    return tasks.map((item) =>
      item.id === ganttResize.taskId
        ? { ...item, durationDays: ganttResize.previewDuration }
        : item
    );
  }, [tasks, ganttResize]);

  const deferredDisplayTasks = useDeferredValue(displayTasks);
  const cpm = useMemo(() => computeCpmSchedule(displayTasks), [displayTasks]);
  const deferredCpm = useMemo(() => computeCpmSchedule(deferredDisplayTasks), [deferredDisplayTasks]);
  const dependencyEdges = useMemo(() => computeGanttDependencyEdges(deferredCpm), [deferredCpm]);
  const burnup = useMemo(() => computeSprintBurnup(deferredDisplayTasks, 14, 8), [deferredDisplayTasks]);
  const canWrite = canPerform(role, 'issue:write');

  const selectedTask = useMemo(
    () => (selectedTaskId ? tasks.find((item) => item.id === selectedTaskId) ?? null : null),
    [selectedTaskId, tasks]
  );

  // Clear open drawer if org changes and task no longer belongs to org
  useEffect(() => {
    if (selectedTaskId && !tasks.some((item) => item.id === selectedTaskId)) {
      setSelectedTaskId(null);
    }
  }, [selectedTaskId, tasks]);

  // Measure Gantt timeline container width for crisp SVG dependency arrow rendering
  useEffect(() => {
    if (subTab !== 'gantt') return;
    const node = ganttTimelineRef.current;
    if (!node) return;
    const updateWidth = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 120) setTimelineWidth(Math.round(rect.width));
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateWidth);
      observer.observe(node);
      return () => observer.disconnect();
    }
    return undefined;
  }, [subTab, tasks.length]);

  const triggerWriteDenied = useCallback(
    (target: string) => {
      onRbacDenied(
        {
          allowed: false,
          role,
          capability: 'issue:write',
          reasonCode: 'INSUFFICIENT_ROLE',
          message: `Role "${role}" lacks "issue:write". Requires Member or higher.`,
          requiredRoles: ['Member', 'Admin', 'Owner'],
        },
        target
      );
    },
    [onRbacDenied, role]
  );

  const handleMoveStage = useCallback(
    (task: SprintTask, targetStatus: TaskStatus) => {
      setWipNotice(null);
      const { tasks: next, validation } = transitionTaskStage(
        tasks,
        task.id,
        targetStatus,
        org.wipLimits,
        8
      );
      if (!validation.allowed) {
        if (validation.code !== 'SAME_STATUS') {
          setWipNotice(validation.reason ?? 'Transition blocked.');
        }
        return;
      }
      onTasksChange(
        next,
        'issue.transition',
        task.key,
        `Moved ${task.key} from ${task.status} to ${targetStatus} (WIP ${org.wipLimits[targetStatus]}).`,
        `Move ${task.key} to ${t.sprint.columns[targetStatus]}`
      );
    },
    [onTasksChange, org.wipLimits, t.sprint.columns, tasks]
  );

  const handleAdjustDuration = useCallback(
    (task: SprintTask, delta: number) => {
      const nextDuration = Math.max(1, Math.min(20, task.durationDays + delta));
      if (nextDuration === task.durationDays) return;
      const next = tasks.map((item) =>
        item.id === task.id ? { ...item, durationDays: nextDuration } : item
      );
      const updatedCpm = computeCpmSchedule(next);
      onTasksChange(
        next,
        'gantt.duration_adjusted',
        task.key,
        `Updated ${task.key} duration ${task.durationDays}d -> ${nextDuration}d; CPM duration now ${updatedCpm.projectDurationDays}d.`,
        `Resize ${task.key} to ${nextDuration}d`
      );
    },
    [onTasksChange, tasks]
  );

  const handleUpdateTaskDetails = useCallback(
    (
      taskId: string,
      patch: {
        title: string;
        assignee: string;
        priority: TaskPriority;
        storyPoints: number;
        durationDays: number;
        description: string;
      }
    ) => {
      const result = updateSprintTask(tasks, taskId, patch);
      if (result.error || !result.updated) {
        setWipNotice(result.error ?? 'Unable to update issue.');
        return;
      }
      onTasksChange(
        result.tasks,
        'issue.updated',
        result.updated.key,
        `Updated ${result.updated.key} (${result.updated.priority}, ${result.updated.storyPoints} pts, ${result.updated.durationDays}d).`,
        `Edit ${result.updated.key} details`
      );
    },
    [onTasksChange, tasks]
  );

  const handleAddTaskComment = useCallback(
    (taskId: string, body: string) => {
      const result = addTaskComment(tasks, taskId, {
        author: org.primaryActor.split('@')[0].replace(/\./g, ' '),
        role,
        body,
      });
      if (result.error || !result.comment) {
        setWipNotice(result.error ?? 'Unable to post comment.');
        return;
      }
      const targetTask = tasks.find((item) => item.id === taskId);
      const key = targetTask?.key ?? taskId;
      onTasksChange(
        result.tasks,
        'issue.comment_added',
        key,
        `Posted team comment on ${key} (${body.slice(0, 64)}).`,
        `Comment on ${key}`
      );
    },
    [onTasksChange, org.primaryActor, role, tasks]
  );

  // Pointer Drag-and-Drop Lifecycle for Kanban Cards
  const dragRef = useRef<PointerDragState | null>(null);
  dragRef.current = pointerDrag;

  useEffect(() => {
    if (!pointerDrag) return;

    const onPointerMove = (e: PointerEvent) => {
      const curr = dragRef.current;
      if (!curr) return;
      const dist = Math.hypot(e.clientX - curr.startX, e.clientY - curr.startY);
      const becameActive = curr.active || dist >= 6;
      const updated: PointerDragState = {
        ...curr,
        currentX: e.clientX,
        currentY: e.clientY,
        active: becameActive,
      };
      setPointerDrag(updated);
      if (becameActive) {
        setDragOverStatus(findDropZoneAtPoint(e.clientX, e.clientY));
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const curr = dragRef.current;
      setPointerDrag(null);
      setDragOverStatus(null);
      if (!curr) return;

      const task = tasks.find((item) => item.id === curr.taskId);
      if (!task) return;

      if (!curr.active) {
        // Pure click -> open Issue Detail Slide-Over Drawer
        setSelectedTaskId(task.id);
        return;
      }

      const targetStatus = findDropZoneAtPoint(e.clientX, e.clientY);
      if (!targetStatus || targetStatus === task.status) return;

      if (!canWrite) {
        triggerWriteDenied(task.key);
        return;
      }
      handleMoveStage(task, targetStatus);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [Boolean(pointerDrag), canWrite, handleMoveStage, tasks, triggerWriteDenied]);

  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>, task: SprintTask) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, textarea, a')) return;

    const rect = e.currentTarget.getBoundingClientRect();
    setPointerDrag({
      taskId: task.id,
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      cardWidth: rect.width,
      active: false,
    });
  };

  // Pointer Bar Resize Lifecycle for Gantt Chart
  const totalGanttDays = Math.max(10, cpm.projectDurationDays);
  const ganttResizeRef = useRef<GanttResizeState | null>(null);
  ganttResizeRef.current = ganttResize;

  useEffect(() => {
    if (!ganttResize) return;
    const pxPerDay = Math.max(12, timelineWidth / Math.max(10, cpm.projectDurationDays));

    const onMove = (e: PointerEvent) => {
      const curr = ganttResizeRef.current;
      if (!curr) return;
      const deltaDays = Math.round((e.clientX - curr.startX) / pxPerDay);
      const nextDur = Math.max(1, Math.min(20, curr.initialDuration + deltaDays));
      if (nextDur !== curr.previewDuration) {
        setGanttResize({ ...curr, previewDuration: nextDur });
      }
    };

    const onUp = () => {
      const curr = ganttResizeRef.current;
      setGanttResize(null);
      if (!curr || curr.previewDuration === curr.initialDuration) return;
      const task = tasks.find((item) => item.id === curr.taskId);
      if (!task) return;
      handleAdjustDuration(task, curr.previewDuration - curr.initialDuration);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [Boolean(ganttResize), cpm.projectDurationDays, handleAdjustDuration, tasks, timelineWidth]);

  const handleStartBarResize = (e: React.PointerEvent, task: SprintTask) => {
    e.preventDefault();
    e.stopPropagation();
    if (!canWrite) {
      triggerWriteDenied(`${task.key}:resize`);
      return;
    }
    setGanttResize({
      taskId: task.id,
      startX: e.clientX,
      initialDuration: task.durationDays,
      previewDuration: task.durationDays,
    });
  };

  const handleCreateIssue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const { tasks: next, created, error } = createSprintTask(tasks, {
      orgId: org.id,
      orgPrefix: org.prefix,
      title: newTitle,
      assignee: newAssignee,
      priority: newPriority,
      storyPoints: newPoints,
      durationDays: newDuration,
      dependencies: newDeps,
    });
    if (error) {
      setWipNotice(error);
      return;
    }
    onTasksChange(
      next,
      'issue.created',
      created.key,
      `Created ${created.key} (${created.storyPoints} pts, ${created.durationDays}d) with ${created.dependencies.length} dep(s).`,
      `Create ${created.key}`
    );
    setNewTitle('');
    setNewDeps([]);
    setShowCreateModal(false);
  };

  const toggleDepSelection = (depId: string) => {
    setNewDeps((prev) =>
      prev.includes(depId) ? prev.filter((id) => id !== depId) : [...prev, depId]
    );
  };

  const criticalKeys = cpm.criticalPathIds
    .map((id) => cpm.nodeMap[id]?.key)
    .filter(Boolean);

  const draggedTask = pointerDrag?.active
    ? tasks.find((item) => item.id === pointerDrag.taskId) ?? null
    : null;

  // SVG Burnup chart geometry
  const chartW = 680;
  const chartH = 250;
  const padL = 44;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const maxPts = Math.max(10, burnup.totalPoints);

  const xForDay = (d: number) => padL + (d / burnup.sprintDays) * plotW;
  const yForPts = (p: number) => padT + plotH - (p / maxPts) * plotH;

  const actualPoints = burnup.series
    .filter((pt) => pt.day <= 8)
    .map((pt) => `${xForDay(pt.day).toFixed(1)},${yForPts(pt.actualCompletedPoints).toFixed(1)}`)
    .join(' ');

  const actualArea = `${xForDay(0).toFixed(1)},${yForPts(0).toFixed(1)} ${actualPoints} ${xForDay(8).toFixed(1)},${yForPts(0).toFixed(1)}`;

  return (
    <div className="space-y-5">
      {/* Header Row with Undo/Redo & New Issue */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-semibold tracking-tight">{t.sprint.title}</h1>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
            {t.sprint.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Undo / Redo Command History Controls */}
          <div
            className="inline-flex items-center rounded-lg p-0.5 gap-0.5"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <GuardedButton
              role={role}
              capability="issue:write"
              orgId={org.id}
              targetName="history:undo"
              testId="btn-undo"
              disabled={!canUndoHistory}
              title={
                undoLabel
                  ? `${t.sprint.undo}: ${undoLabel} (Ctrl+Z)`
                  : `${t.sprint.undo} (Ctrl+Z)`
              }
              onAllowed={onUndo}
              onDenied={onRbacDenied}
              className="px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-surface)] disabled:opacity-40"
            >
              <UndoIcon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.sprint.undo}</span>
              <kbd className="hidden md:inline font-mono text-[10px] opacity-65">Ctrl+Z</kbd>
            </GuardedButton>

            <GuardedButton
              role={role}
              capability="issue:write"
              orgId={org.id}
              targetName="history:redo"
              testId="btn-redo"
              disabled={!canRedoHistory}
              title={
                redoLabel
                  ? `${t.sprint.redo}: ${redoLabel} (Ctrl+Shift+Z)`
                  : `${t.sprint.redo} (Ctrl+Shift+Z)`
              }
              onAllowed={onRedo}
              onDenied={onRbacDenied}
              className="px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-surface)] disabled:opacity-40"
            >
              <RedoIcon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.sprint.redo}</span>
            </GuardedButton>
          </div>

          <GuardedButton
            role={role}
            capability="issue:write"
            orgId={org.id}
            targetName={`${org.prefix}-new-issue`}
            testId="btn-new-issue"
            onAllowed={() => setShowCreateModal(true)}
            onDenied={onRbacDenied}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#4F46E5] hover:bg-[#4338CA] text-white shrink-0"
          >
            <PlusIcon className="w-3.5 h-3.5" />
            {t.sprint.newIssue}
          </GuardedButton>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="surface-card rounded-xl p-3.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--ink-muted)' }}>
            {t.sprint.projectDuration}
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              data-testid="cpm-project-duration"
              className="text-xl font-semibold font-mono tabular-nums"
            >
              {cpm.projectDurationDays}
            </span>
            <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              {t.sprint.days}
            </span>
          </div>
        </div>

        <div className="surface-card rounded-xl p-3.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--ink-muted)' }}>
            {t.sprint.criticalTasks}
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              className="text-xl font-semibold font-mono tabular-nums"
              style={{ color: 'var(--danger-fg)' }}
            >
              {cpm.criticalTaskCount}
            </span>
            <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              / {tasks.length}
            </span>
          </div>
        </div>

        <div className="surface-card rounded-xl p-3.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--ink-muted)' }}>
            {t.sprint.avgSlack}
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-xl font-semibold font-mono tabular-nums">
              {cpm.averageSlackDays}
            </span>
            <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              {t.sprint.days}
            </span>
          </div>
        </div>

        <div className="surface-card rounded-xl p-3.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--ink-muted)' }}>
            {t.sprint.velocity}
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-1">
              <span className="text-xl font-semibold font-mono tabular-nums">
                {burnup.velocityPointsPerDay}
              </span>
              <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                {t.sprint.ptsPerDay}
              </span>
            </div>
            <span
              className="text-[10px] font-mono font-semibold uppercase px-1.5 py-0.5 rounded"
              style={{
                backgroundColor:
                  burnup.slaStatus === 'on_track'
                    ? 'var(--emerald-bg)'
                    : burnup.slaStatus === 'at_risk'
                      ? 'var(--amber-bg)'
                      : 'var(--danger-bg)',
                color:
                  burnup.slaStatus === 'on_track'
                    ? 'var(--emerald-fg)'
                    : burnup.slaStatus === 'at_risk'
                      ? 'var(--amber-fg)'
                      : 'var(--danger-fg)',
              }}
            >
              {burnup.slaStatus.replace('_', ' ')}
            </span>
          </div>
        </div>
      </div>

      {/* Critical Path Sequence Banner */}
      <div
        className="rounded-xl px-3.5 py-2.5 flex flex-wrap items-center gap-2 text-xs"
        style={{
          backgroundColor: 'var(--danger-bg)',
          border: '1px solid var(--danger-border)',
        }}
      >
        <span className="font-semibold" style={{ color: 'var(--danger-fg)' }}>
          {t.sprint.criticalPathBanner}:
        </span>
        <div className="flex flex-wrap items-center gap-1.5 font-mono">
          {criticalKeys.map((key, idx) => (
            <React.Fragment key={key}>
              <span
                className="px-2 py-0.5 rounded text-[11px] font-semibold"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--danger-fg)',
                  border: '1px solid var(--danger-border)',
                }}
              >
                {key}
              </span>
              {idx < criticalKeys.length - 1 && (
                <span style={{ color: 'var(--danger-fg)' }}>&rarr;</span>
              )}
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* WIP Limit Warning */}
      {wipNotice && (
        <div
          data-testid="wip-warning-banner"
          className="rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: 'var(--amber-bg)',
            color: 'var(--amber-fg)',
            border: '1px solid var(--amber-border)',
          }}
        >
          <div className="flex items-center gap-2">
            <AlertTriangleIcon className="w-4 h-4 shrink-0" />
            <span>{wipNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setWipNotice(null)}
            className="p-0.5 cursor-pointer"
            aria-label="Dismiss warning"
          >
            <CloseIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Sub-Tabs & Hint */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex p-1 rounded-lg gap-1"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          {(
            [
              ['kanban', t.sprint.kanbanTab],
              ['gantt', t.sprint.ganttTab],
              ['burnup', t.sprint.burnupTab],
            ] as [SprintSubTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`sprint-tab-${id}`}
              onClick={() => startTransition(() => setSubTab(id))}
              className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer"
              style={{
                backgroundColor: subTab === id ? 'var(--bg-surface)' : 'transparent',
                color: subTab === id ? 'var(--ink-primary)' : 'var(--ink-muted)',
                boxShadow: subTab === id ? '0 1px 2px rgba(15,23,42,0.06)' : 'none',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
          {subTab === 'kanban'
            ? t.sprint.dragHint
            : subTab === 'gantt'
              ? t.sprint.ganttDepsLegend
              : ''}
        </span>
      </div>

      {/* SUBTAB 1: POINTER DRAG-AND-DROP KANBAN BOARD */}
      {subTab === 'kanban' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {STATUS_ORDER.map((status) => {
            const colTasks = tasks.filter((item) => item.status === status);
            const limit = org.wipLimits[status];
            const hasFiniteLimit = limit < 50;
            const atLimit = hasFiniteLimit && colTasks.length >= limit;
            const statusIdx = STATUS_ORDER.indexOf(status);
            const isHoveredDrop = dragOverStatus === status;

            return (
              <div
                key={status}
                data-testid={`kanban-col-${status}`}
                data-kanban-dropzone={status}
                className="rounded-xl p-3 flex flex-col gap-2.5 min-h-[260px] transition-colors"
                style={{
                  backgroundColor: isHoveredDrop ? 'var(--brand-tint)' : 'var(--bg-subtle)',
                  border: isHoveredDrop
                    ? '1.5px dashed var(--brand-primary)'
                    : '1px solid var(--border-hairline)',
                }}
              >
                {/* Column Header */}
                <div className="flex items-center justify-between gap-2 pb-1">
                  <span className="text-xs font-semibold tracking-tight">
                    {t.sprint.columns[status]}
                  </span>
                  <span
                    className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-full font-medium"
                    style={{
                      backgroundColor: atLimit ? 'var(--amber-bg)' : 'var(--bg-surface)',
                      color: atLimit ? 'var(--amber-fg)' : 'var(--ink-muted)',
                      border: `1px solid ${atLimit ? 'var(--amber-border)' : 'var(--border-hairline)'}`,
                    }}
                  >
                    {hasFiniteLimit
                      ? `${t.sprint.wipLimit} ${colTasks.length}/${limit}`
                      : colTasks.length}
                  </span>
                </div>

                {/* Cards */}
                <div className="space-y-2.5 flex-1">
                  {colTasks.map((task) => {
                    const node = cpm.nodeMap[task.id];
                    const isCritical = node?.isCritical ?? false;
                    const pStyle = PRIORITY_STYLES[task.priority];
                    const isBeingDragged = pointerDrag?.active && pointerDrag.taskId === task.id;
                    const commentCount = task.comments?.length ?? 0;

                    return (
                      <div
                        key={task.id}
                        data-testid={`task-card-${task.key}`}
                        aria-roledescription="draggable issue card"
                        onPointerDown={(e) => handleCardPointerDown(e, task)}
                        className={`surface-card rounded-lg p-3 space-y-2 shadow-2xs transition-all select-none ${
                          isBeingDragged
                            ? 'opacity-35 scale-[0.98]'
                            : 'hover:shadow-sm cursor-grab active:cursor-grabbing'
                        }`}
                        style={{
                          touchAction: 'none',
                          borderLeft: isCritical
                            ? '3px solid var(--danger-fg)'
                            : '3px solid var(--brand-primary)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1 min-w-0">
                            <GripVerticalIcon className="w-3.5 h-3.5 shrink-0 opacity-45" />
                            <button
                              type="button"
                              data-testid={`open-drawer-${task.key}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedTaskId(task.id);
                              }}
                              title={t.sprint.openDetails}
                              className="font-mono text-[11px] font-semibold hover:underline cursor-pointer"
                              style={{ color: 'var(--brand-primary)' }}
                            >
                              {task.key}
                            </button>
                          </div>
                          <div className="flex items-center gap-1">
                            {isCritical ? (
                              <span
                                className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded"
                                style={{
                                  backgroundColor: 'var(--danger-bg)',
                                  color: 'var(--danger-fg)',
                                }}
                              >
                                {t.sprint.criticalBadge}
                              </span>
                            ) : (
                              <span
                                className="text-[10px] font-mono px-1.5 py-0.5 rounded"
                                style={{
                                  backgroundColor: 'var(--bg-subtle)',
                                  color: 'var(--ink-muted)',
                                }}
                              >
                                +{node?.totalFloat ?? 0}d {t.sprint.floatDays}
                              </span>
                            )}
                            <span
                              className="text-[10px] font-medium uppercase px-1.5 py-0.5 rounded"
                              style={{ backgroundColor: pStyle.bg, color: pStyle.fg }}
                            >
                              {task.priority}
                            </span>
                          </div>
                        </div>

                        <p className="text-xs font-medium leading-snug">{task.title}</p>

                        <div
                          className="flex items-center justify-between text-[11px] font-mono tabular-nums"
                          style={{ color: 'var(--ink-muted)' }}
                        >
                          <span className="truncate font-sans">{task.assignee}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            {commentCount > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-[10.5px]">
                                <MessageSquareIcon className="w-3 h-3" />
                                {commentCount}
                              </span>
                            )}
                            <span>
                              {task.storyPoints} {t.sprint.pts} · {task.durationDays}d
                            </span>
                          </div>
                        </div>

                        {/* Stage Transition Controls */}
                        <div
                          className="pt-2 flex items-center justify-between gap-1.5"
                          style={{ borderTop: '1px solid var(--border-hairline)' }}
                        >
                          {statusIdx > 0 ? (
                            <GuardedButton
                              role={role}
                              capability="issue:write"
                              orgId={org.id}
                              targetName={task.key}
                              testId={`move-prev-${task.key}`}
                              onAllowed={() =>
                                handleMoveStage(task, STATUS_ORDER[statusIdx - 1])
                              }
                              onDenied={onRbacDenied}
                              className="px-2 py-1 rounded text-[11px] font-medium border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                            >
                              &larr; {t.sprint.moveBack}
                            </GuardedButton>
                          ) : (
                            <span />
                          )}

                          {statusIdx < STATUS_ORDER.length - 1 ? (
                            <GuardedButton
                              role={role}
                              capability="issue:write"
                              orgId={org.id}
                              targetName={task.key}
                              testId={`move-next-${task.key}`}
                              onAllowed={() =>
                                handleMoveStage(task, STATUS_ORDER[statusIdx + 1])
                              }
                              onDenied={onRbacDenied}
                              className="px-2 py-1 rounded text-[11px] font-medium border border-[var(--brand-border)] bg-[var(--brand-tint)] text-[var(--brand-primary)]"
                            >
                              {t.sprint.moveNext} &rarr;
                            </GuardedButton>
                          ) : (
                            <span
                              className="text-[10.5px] font-mono font-semibold"
                              style={{ color: 'var(--emerald-fg)' }}
                            >
                              Day {task.completedDay ?? 8}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Floating Ghost Card during Pointer Drag */}
      {draggedTask && pointerDrag && (
        <div
          data-testid="kanban-drag-ghost"
          className="fixed z-50 pointer-events-none surface-card rounded-lg p-3 shadow-2xl ring-2 ring-[#4F46E5]"
          style={{
            left: `${pointerDrag.currentX - pointerDrag.offsetX}px`,
            top: `${pointerDrag.currentY - pointerDrag.offsetY}px`,
            width: `${Math.max(220, Math.min(320, pointerDrag.cardWidth))}px`,
            opacity: 0.94,
          }}
        >
          <div className="flex items-center justify-between text-[11px] font-mono font-semibold">
            <span style={{ color: 'var(--brand-primary)' }}>{draggedTask.key}</span>
            <span style={{ color: 'var(--ink-muted)' }}>{draggedTask.storyPoints} pts</span>
          </div>
          <p className="text-xs font-medium mt-1 line-clamp-2">{draggedTask.title}</p>
        </div>
      )}

      {/* SUBTAB 2: CPM GANTT CHART WITH SVG DEPENDENCY ARROWS & BAR RESIZE */}
      {subTab === 'gantt' && (
        <div className="surface-card rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <div className="min-w-[820px]">
              {/* Header Bar */}
              <div
                className="flex items-center text-[11px] uppercase tracking-wider font-semibold"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderBottom: '1px solid var(--border-hairline)',
                  color: 'var(--ink-muted)',
                }}
              >
                <div className="py-2.5 px-3 w-[236px] shrink-0">Task & Dependencies</div>
                <div className="py-2.5 px-2 w-[96px] shrink-0 text-center">Duration</div>
                <div className="py-2.5 px-2 w-[66px] shrink-0 text-center">{t.sprint.esEf}</div>
                <div className="py-2.5 px-2 w-[66px] shrink-0 text-center">{t.sprint.lsLf}</div>
                <div className="py-2.5 px-2 w-[56px] shrink-0 text-center">{t.sprint.floatDays}</div>
                <div className="py-2.5 px-3 flex-1 min-w-[300px]">
                  <div className="flex justify-between font-mono text-[10px]">
                    <span>Day 0</span>
                    <span>Day {Math.ceil(totalGanttDays / 2)}</span>
                    <span>Day {totalGanttDays}</span>
                  </div>
                </div>
              </div>

              {/* Synchronized Split Body: Left Metadata Rows + Right SVG Dependency Timeline */}
              <div className="flex">
                {/* Left Fixed-Height Rows */}
                <div
                  className="w-[520px] shrink-0 divide-y divide-[var(--border-hairline)]"
                  style={{ borderRight: '1px solid var(--border-hairline)' }}
                >
                  {cpm.nodes.map((node) => {
                    const task = tasks.find((item) => item.id === node.taskId)!;
                    const depKeys = node.dependencies
                      .map((d) => cpm.nodeMap[d]?.key)
                      .filter(Boolean);

                    return (
                      <div
                        key={node.taskId}
                        className="flex items-center text-xs hover:bg-[var(--bg-subtle)]/40"
                        style={{ height: `${GANTT_ROW_H}px` }}
                      >
                        {/* Task Info */}
                        <div className="px-3 w-[236px] shrink-0 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedTaskId(task.id)}
                              className="font-mono font-semibold text-[11px] hover:underline cursor-pointer"
                              style={{ color: 'var(--brand-primary)' }}
                            >
                              {node.key}
                            </button>
                            {node.isCritical && (
                              <span
                                className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded"
                                style={{
                                  backgroundColor: 'var(--danger-bg)',
                                  color: 'var(--danger-fg)',
                                }}
                              >
                                {t.sprint.criticalBadge}
                              </span>
                            )}
                          </div>
                          <div
                            className="text-[11px] truncate"
                            style={{ color: 'var(--ink-secondary)' }}
                            title={node.title}
                          >
                            {node.title}
                          </div>
                          {depKeys.length > 0 && (
                            <div
                              className="text-[9.5px] font-mono truncate"
                              style={{ color: 'var(--ink-muted)' }}
                            >
                              deps: {depKeys.join(', ')}
                            </div>
                          )}
                        </div>

                        {/* Duration +/- */}
                        <div className="px-2 w-[96px] shrink-0 text-center">
                          <div className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <GuardedButton
                              role={role}
                              capability="issue:write"
                              orgId={org.id}
                              targetName={`${node.key}:duration-`}
                              testId={`gantt-dec-${node.key}`}
                              onAllowed={() => handleAdjustDuration(task, -1)}
                              onDenied={onRbacDenied}
                              className="w-5 h-5 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[11px]"
                            >
                              -
                            </GuardedButton>
                            <span
                              data-testid={`gantt-dur-${node.key}`}
                              className="w-7 text-center font-semibold text-[11px]"
                            >
                              {node.durationDays}d
                            </span>
                            <GuardedButton
                              role={role}
                              capability="issue:write"
                              orgId={org.id}
                              targetName={`${node.key}:duration+`}
                              testId={`gantt-inc-${node.key}`}
                              onAllowed={() => handleAdjustDuration(task, 1)}
                              onDenied={onRbacDenied}
                              className="w-5 h-5 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[11px]"
                            >
                              +
                            </GuardedButton>
                          </div>
                        </div>

                        <div className="px-2 w-[66px] shrink-0 text-center font-mono tabular-nums text-[11px]">
                          {node.earlyStart} / {node.earlyFinish}
                        </div>

                        <div className="px-2 w-[66px] shrink-0 text-center font-mono tabular-nums text-[11px]">
                          {node.lateStart} / {node.lateFinish}
                        </div>

                        <div className="px-2 w-[56px] shrink-0 text-center font-mono tabular-nums text-[11px] font-semibold">
                          <span
                            style={{
                              color: node.isCritical
                                ? 'var(--danger-fg)'
                                : 'var(--emerald-fg)',
                            }}
                          >
                            {node.totalFloat}d
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Right Timeline Grid + SVG Dependency Arrows Overlay */}
                <div
                  ref={ganttTimelineRef}
                  className="relative flex-1 min-w-[300px]"
                  style={{ height: `${cpm.nodes.length * GANTT_ROW_H}px` }}
                >
                  {/* Vertical Day Grid Lines */}
                  <div className="absolute inset-0 pointer-events-none flex">
                    {Array.from({ length: totalGanttDays }).map((_, dayIdx) => (
                      <div
                        key={dayIdx}
                        className="flex-1 h-full"
                        style={{
                          borderRight: '1px dashed var(--border-hairline)',
                          opacity: 0.65,
                        }}
                      />
                    ))}
                  </div>

                  {/* Row Bars */}
                  {cpm.nodes.map((node, rowIdx) => {
                    const task = tasks.find((item) => item.id === node.taskId)!;
                    const barLeftPct = (node.earlyStart / totalGanttDays) * 100;
                    const barWidthPct = (node.durationDays / totalGanttDays) * 100;
                    const floatWidthPct = (node.totalFloat / totalGanttDays) * 100;

                    return (
                      <div
                        key={node.taskId}
                        className="relative w-full flex items-center"
                        style={{
                          height: `${GANTT_ROW_H}px`,
                          borderBottom:
                            rowIdx < cpm.nodes.length - 1
                              ? '1px solid var(--border-hairline)'
                              : 'none',
                        }}
                      >
                        {/* Active Task Bar with Pointer Resize Handle */}
                        <div
                          data-testid={`gantt-bar-${node.key}`}
                          className="absolute h-7 rounded-md flex items-center justify-center text-[10px] font-mono font-semibold text-white shadow-2xs transition-[left,width] duration-100 select-none z-10"
                          style={{
                            left: `${barLeftPct}%`,
                            width: `${Math.max(5, barWidthPct)}%`,
                            backgroundColor: node.isCritical ? '#DC2626' : '#4F46E5',
                          }}
                        >
                          <span className="truncate px-2">{node.durationDays}d</span>
                          <div
                            data-testid={`gantt-resize-${node.key}`}
                            onPointerDown={(e) => handleStartBarResize(e, task)}
                            title="Drag right edge to resize duration"
                            className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize rounded-r-md hover:bg-white/30"
                            style={{ touchAction: 'none' }}
                          />
                        </div>

                        {/* Slack / Float Extension Bar */}
                        {node.totalFloat > 0 && (
                          <div
                            className="absolute h-4 rounded-r border border-dashed z-0"
                            style={{
                              left: `${barLeftPct + barWidthPct}%`,
                              width: `${floatWidthPct}%`,
                              backgroundColor: 'var(--brand-tint)',
                              borderColor: 'var(--brand-primary)',
                            }}
                            title={`Total Float: ${node.totalFloat}d (Free Float: ${node.freeFloat}d)`}
                          />
                        )}
                      </div>
                    );
                  })}

                  {/* SVG Dependency Arrows Overlay */}
                  <svg
                    data-testid="gantt-dependency-arrows"
                    width={timelineWidth}
                    height={cpm.nodes.length * GANTT_ROW_H}
                    viewBox={`0 0 ${timelineWidth} ${cpm.nodes.length * GANTT_ROW_H}`}
                    className="absolute inset-0 w-full h-full pointer-events-none z-20"
                    aria-label="CPM Task Dependency Arrows"
                  >
                    <defs>
                      <marker
                        id="gantt-arrow-critical"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#DC2626" />
                      </marker>
                      <marker
                        id="gantt-arrow-normal"
                        viewBox="0 0 10 10"
                        refX="8"
                        refY="5"
                        markerWidth="5.5"
                        markerHeight="5.5"
                        orient="auto-start-reverse"
                      >
                        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#6366F1" />
                      </marker>
                    </defs>

                    {dependencyEdges.map((edge) => {
                      const x1 = (edge.fromXDay / totalGanttDays) * timelineWidth;
                      const y1 = edge.fromRowIndex * GANTT_ROW_H + GANTT_ROW_H / 2;
                      const x2 = (edge.toXDay / totalGanttDays) * timelineWidth;
                      const y2 = edge.toRowIndex * GANTT_ROW_H + GANTT_ROW_H / 2;

                      const elbowOut = Math.min(timelineWidth - 6, x1 + 10);
                      const targetX = Math.max(4, x2 - 2);
                      const midY = y1 + (y2 > y1 ? GANTT_ROW_H * 0.44 : -GANTT_ROW_H * 0.44);

                      // Crisp orthogonal routed path from predecessor finish to dependent start
                      const d =
                        targetX >= elbowOut
                          ? `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${elbowOut.toFixed(1)} ${y1.toFixed(1)} L ${elbowOut.toFixed(1)} ${y2.toFixed(1)} L ${targetX.toFixed(1)} ${y2.toFixed(1)}`
                          : `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${elbowOut.toFixed(1)} ${y1.toFixed(1)} L ${elbowOut.toFixed(1)} ${midY.toFixed(1)} L ${Math.max(4, targetX - 10).toFixed(1)} ${midY.toFixed(1)} L ${Math.max(4, targetX - 10).toFixed(1)} ${y2.toFixed(1)} L ${targetX.toFixed(1)} ${y2.toFixed(1)}`;

                      return (
                        <path
                          key={edge.id}
                          data-testid={`gantt-edge-${edge.fromKey}-${edge.toKey}`}
                          data-critical={edge.isCriticalEdge ? 'true' : 'false'}
                          d={d}
                          fill="none"
                          stroke={edge.isCriticalEdge ? '#DC2626' : '#6366F1'}
                          strokeWidth={edge.isCriticalEdge ? 1.9 : 1.35}
                          strokeOpacity={edge.isCriticalEdge ? 0.92 : 0.7}
                          strokeLinejoin="round"
                          markerEnd={
                            edge.isCriticalEdge
                              ? 'url(#gantt-arrow-critical)'
                              : 'url(#gantt-arrow-normal)'
                          }
                        />
                      );
                    })}
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: SPRINT BURNUP & VELOCITY SVG CHART */}
      {subTab === 'burnup' && (
        <div className="surface-card rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">{t.sprint.burnupTitle}</h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                {burnup.completedPoints} / {burnup.totalPoints} {t.sprint.pts} (
                {burnup.completionPct}%) · {t.sprint.projectedFinish}: Day{' '}
                {burnup.projectedFinishDay}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-slate-400 inline-block" />
                {t.sprint.totalScope}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-indigo-500 inline-block" />
                {t.sprint.idealLine}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-emerald-600 inline-block" />
                {t.sprint.actualLine}
              </span>
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full h-auto min-w-[480px] max-h-[280px]"
              role="img"
              aria-label="Sprint Burnup Chart"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                const ptsVal = Math.round(maxPts * ratio);
                const y = yForPts(ptsVal);
                return (
                  <g key={ratio}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      stroke="currentColor"
                      strokeOpacity="0.1"
                    />
                    <text
                      x={padL - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fontSize="10"
                      fill="currentColor"
                      opacity="0.55"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {ptsVal}
                    </text>
                  </g>
                );
              })}

              {[0, 2, 4, 6, 8, 10, 12, 14].map((day) => (
                <text
                  key={day}
                  x={xForDay(day)}
                  y={chartH - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fill="currentColor"
                  opacity="0.55"
                  fontFamily="JetBrains Mono, monospace"
                >
                  D{day}
                </text>
              ))}

              <line
                x1={xForDay(0)}
                y1={yForPts(burnup.totalPoints)}
                x2={xForDay(14)}
                y2={yForPts(burnup.totalPoints)}
                stroke="#64748B"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />

              <line
                x1={xForDay(0)}
                y1={yForPts(0)}
                x2={xForDay(14)}
                y2={yForPts(burnup.totalPoints)}
                stroke="#4F46E5"
                strokeWidth="1.8"
                strokeDasharray="5 4"
              />

              <polygon points={actualArea} fill="#059669" fillOpacity="0.12" />
              <polyline
                fill="none"
                stroke="#059669"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={actualPoints}
              />

              {burnup.series
                .filter((pt) => pt.day <= 8)
                .map((pt) => (
                  <circle
                    key={pt.day}
                    cx={xForDay(pt.day)}
                    cy={yForPts(pt.actualCompletedPoints)}
                    r="3.5"
                    fill="#059669"
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                ))}
            </svg>
          </div>
        </div>
      )}

      {/* Lazy-Loaded Linear-Grade Issue Detail Slide-Over Drawer */}
      {selectedTask && (
        <Suspense fallback={null}>
          <IssueDetailDrawer
            task={selectedTask}
            cpmNode={cpm.nodeMap[selectedTask.id]}
            org={org}
            role={role}
            t={t}
            onClose={() => setSelectedTaskId(null)}
            onUpdateTask={handleUpdateTaskDetails}
            onChangeStatus={handleMoveStage}
            onAddComment={handleAddTaskComment}
            onRbacDenied={onRbacDenied}
          />
        </Suspense>
      )}

      {/* Create Issue Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
          onClick={() => setShowCreateModal(false)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateIssue}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-xl p-5 space-y-4 shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-strong)',
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">{t.sprint.createIssueTitle}</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 cursor-pointer"
                style={{ color: 'var(--ink-muted)' }}
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">{t.sprint.issueTitleLabel}</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Zero-downtime partition index rebuild"
                  className="w-full rounded-lg px-3 py-2 outline-none"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--ink-primary)',
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">{t.sprint.assigneeLabel}</label>
                  <input
                    type="text"
                    value={newAssignee}
                    onChange={(e) => setNewAssignee(e.target.value)}
                    className="w-full rounded-lg px-3 py-2 outline-none"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t.sprint.priorityLabel}</label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                    className="w-full rounded-lg px-3 py-2 outline-none"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">{t.sprint.pointsLabel}</label>
                  <input
                    type="number"
                    min={1}
                    max={21}
                    value={newPoints}
                    onChange={(e) => setNewPoints(Number(e.target.value))}
                    className="w-full rounded-lg px-3 py-2 font-mono outline-none"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t.sprint.durationLabel}</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={newDuration}
                    onChange={(e) => setNewDuration(Number(e.target.value))}
                    className="w-full rounded-lg px-3 py-2 font-mono outline-none"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1.5">{t.sprint.dependenciesLabel}</label>
                <div className="flex flex-wrap gap-1.5">
                  {tasks
                    .filter((candidate) => !wouldCreateCycle(tasks, 'pending-new', candidate.id))
                    .map((item) => {
                      const active = newDeps.includes(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => toggleDepSelection(item.id)}
                          className="px-2 py-1 rounded-md font-mono text-[11px] cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--brand-tint)' : 'var(--bg-subtle)',
                            color: active ? 'var(--brand-primary)' : 'var(--ink-secondary)',
                            border: `1px solid ${active ? 'var(--brand-border)' : 'var(--border-hairline)'}`,
                          }}
                        >
                          {item.key}
                        </button>
                      );
                    })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                {t.sprint.cancel}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                {t.sprint.create}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
