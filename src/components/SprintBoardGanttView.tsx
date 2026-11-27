import React, { useMemo, useState } from 'react';
import type { OrganizationProfile } from '../data/seedData';
import type { PolicyEvaluation, RbacRole } from '../engines/rbacEngine';
import { canPerform } from '../engines/rbacEngine';
import {
  STATUS_ORDER,
  type SprintTask,
  type TaskPriority,
  type TaskStatus,
  computeCpmSchedule,
  computeSprintBurnup,
  createSprintTask,
  transitionTaskStage,
  wouldCreateCycle,
} from '../engines/sprintGanttEngine';
import type { Translations } from '../i18n/translations';
import { AlertTriangleIcon, CloseIcon, PlusIcon } from './Icons';
import { GuardedButton } from './PermissionGuard';

interface SprintBoardGanttViewProps {
  t: Translations;
  org: OrganizationProfile;
  role: RbacRole;
  tasks: SprintTask[];
  onTasksChange: (nextTasks: SprintTask[], auditAction: string, target: string, detail: string) => void;
  onRbacDenied: (evaluation: PolicyEvaluation, target: string) => void;
}

type SprintSubTab = 'kanban' | 'gantt' | 'burnup';

const PRIORITY_STYLES: Record<TaskPriority, { bg: string; fg: string }> = {
  urgent: { bg: 'var(--danger-bg)', fg: 'var(--danger-fg)' },
  high: { bg: 'var(--amber-bg)', fg: 'var(--amber-fg)' },
  medium: { bg: 'var(--brand-tint)', fg: 'var(--brand-primary)' },
  low: { bg: 'var(--bg-subtle)', fg: 'var(--ink-muted)' },
};

export const SprintBoardGanttView: React.FC<SprintBoardGanttViewProps> = ({
  t,
  org,
  role,
  tasks,
  onTasksChange,
  onRbacDenied,
}) => {
  const [subTab, setSubTab] = useState<SprintSubTab>('kanban');
  const [wipNotice, setWipNotice] = useState<string | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<TaskStatus | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Create issue form state
  const [newTitle, setNewTitle] = useState('');
  const [newAssignee, setNewAssignee] = useState('T. Van Tinh');
  const [newPriority, setNewPriority] = useState<TaskPriority>('high');
  const [newPoints, setNewPoints] = useState(5);
  const [newDuration, setNewDuration] = useState(3);
  const [newDeps, setNewDeps] = useState<string[]>([]);

  const cpm = useMemo(() => computeCpmSchedule(tasks), [tasks]);
  const burnup = useMemo(() => computeSprintBurnup(tasks, 14, 8), [tasks]);
  const canWrite = canPerform(role, 'issue:write');

  const handleMoveStage = (task: SprintTask, targetStatus: TaskStatus) => {
    setWipNotice(null);
    const { tasks: next, validation } = transitionTaskStage(
      tasks,
      task.id,
      targetStatus,
      org.wipLimits,
      8
    );
    if (!validation.allowed) {
      setWipNotice(validation.reason ?? 'Transition blocked.');
      return;
    }
    onTasksChange(
      next,
      'issue.transition',
      task.key,
      `Moved ${task.key} from ${task.status} to ${targetStatus} (WIP ${org.wipLimits[targetStatus]}).`
    );
  };

  const handleAdjustDuration = (task: SprintTask, delta: number) => {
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
      `Updated ${task.key} duration ${task.durationDays}d -> ${nextDuration}d; CPM duration now ${updatedCpm.projectDurationDays}d.`
    );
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
      `Created ${created.key} (${created.storyPoints} pts, ${created.durationDays}d) with ${created.dependencies.length} dep(s).`
    );
    setNewTitle('');
    setNewDeps([]);
    setShowCreateModal(false);
  };

  const handleDropOnColumn = (targetStatus: TaskStatus) => {
    setDragOverStatus(null);
    if (!draggedTaskId) return;
    const task = tasks.find((item) => item.id === draggedTaskId);
    setDraggedTaskId(null);
    if (!task) return;
    if (!canWrite) {
      onRbacDenied(
        {
          allowed: false,
          role,
          capability: 'issue:write',
          reasonCode: 'INSUFFICIENT_ROLE',
          message: `Role "${role}" lacks "issue:write". Requires Member or higher.`,
          requiredRoles: ['Member', 'Admin', 'Owner'],
        },
        task.key
      );
      return;
    }
    handleMoveStage(task, targetStatus);
  };

  const toggleDepSelection = (depId: string) => {
    setNewDeps((prev) =>
      prev.includes(depId) ? prev.filter((id) => id !== depId) : [...prev, depId]
    );
  };

  const criticalKeys = cpm.criticalPathIds
    .map((id) => cpm.nodeMap[id]?.key)
    .filter(Boolean);

  const totalGanttDays = Math.max(10, cpm.projectDurationDays);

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
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-semibold tracking-tight">{t.sprint.title}</h1>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
            {t.sprint.subtitle}
          </p>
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

      {/* Sub-Tabs */}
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
            onClick={() => setSubTab(id)}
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

      {/* SUBTAB 1: KANBAN BOARD */}
      {subTab === 'kanban' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {STATUS_ORDER.map((status) => {
            const colTasks = tasks.filter((item) => item.status === status);
            const limit = org.wipLimits[status];
            const hasFiniteLimit = limit < 50;
            const atLimit = hasFiniteLimit && colTasks.length >= limit;
            const statusIdx = STATUS_ORDER.indexOf(status);

            return (
              <div
                key={status}
                data-testid={`kanban-col-${status}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverStatus(status);
                }}
                onDragLeave={() => setDragOverStatus(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDropOnColumn(status);
                }}
                className="rounded-xl p-3 flex flex-col gap-2.5 min-h-[260px] transition-colors"
                style={{
                  backgroundColor:
                    dragOverStatus === status ? 'var(--brand-tint)' : 'var(--bg-subtle)',
                  border:
                    dragOverStatus === status
                      ? '1px dashed var(--brand-primary)'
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

                    return (
                      <div
                        key={task.id}
                        data-testid={`task-card-${task.key}`}
                        draggable
                        onDragStart={() => setDraggedTaskId(task.id)}
                        onDragEnd={() => {
                          setDraggedTaskId(null);
                          setDragOverStatus(null);
                        }}
                        className="surface-card rounded-lg p-3 space-y-2 shadow-2xs transition-shadow hover:shadow-sm"
                        style={{
                          borderLeft: isCritical
                            ? '3px solid var(--danger-fg)'
                            : '3px solid var(--brand-primary)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className="font-mono text-[11px] font-semibold"
                            style={{ color: 'var(--ink-muted)' }}
                          >
                            {task.key}
                          </span>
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
                          <span>
                            {task.storyPoints} {t.sprint.pts} · {task.durationDays}d
                          </span>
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

      {/* SUBTAB 2: CPM GANTT CHART */}
      {subTab === 'gantt' && (
        <div className="surface-card rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr
                  className="text-[11px] uppercase tracking-wider font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderBottom: '1px solid var(--border-hairline)',
                    color: 'var(--ink-muted)',
                  }}
                >
                  <th className="py-2.5 px-3 w-[240px]">Task & Dependencies</th>
                  <th className="py-2.5 px-2 w-[90px] text-center">Duration</th>
                  <th className="py-2.5 px-2 w-[72px] text-center">{t.sprint.esEf}</th>
                  <th className="py-2.5 px-2 w-[72px] text-center">{t.sprint.lsLf}</th>
                  <th className="py-2.5 px-2 w-[74px] text-center">{t.sprint.floatDays}</th>
                  <th className="py-2.5 px-3">
                    <div className="flex justify-between font-mono text-[10px]">
                      <span>Day 0</span>
                      <span>Day {Math.ceil(totalGanttDays / 2)}</span>
                      <span>Day {totalGanttDays}</span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-xs">
                {cpm.nodes.map((node) => {
                  const task = tasks.find((item) => item.id === node.taskId)!;
                  const barLeftPct = (node.earlyStart / totalGanttDays) * 100;
                  const barWidthPct = (node.durationDays / totalGanttDays) * 100;
                  const floatWidthPct = (node.totalFloat / totalGanttDays) * 100;
                  const depKeys = node.dependencies
                    .map((d) => cpm.nodeMap[d]?.key)
                    .filter(Boolean);

                  return (
                    <tr key={node.taskId} className="hover:bg-[var(--bg-subtle)]/40">
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold text-[11px]">
                            {node.key}
                          </span>
                          {node.isCritical && (
                            <span
                              className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded"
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
                          className="text-[11.5px] truncate max-w-[220px] mt-0.5"
                          style={{ color: 'var(--ink-secondary)' }}
                          title={node.title}
                        >
                          {node.title}
                        </div>
                        {depKeys.length > 0 && (
                          <div
                            className="text-[10px] font-mono mt-0.5"
                            style={{ color: 'var(--ink-muted)' }}
                          >
                            deps: {depKeys.join(', ')}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-2 text-center">
                        <div className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <GuardedButton
                            role={role}
                            capability="issue:write"
                            orgId={org.id}
                            targetName={`${node.key}:duration-`}
                            onAllowed={() => handleAdjustDuration(task, -1)}
                            onDenied={onRbacDenied}
                            className="w-5 h-5 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[11px]"
                          >
                            -
                          </GuardedButton>
                          <span className="w-7 text-center font-semibold">
                            {node.durationDays}d
                          </span>
                          <GuardedButton
                            role={role}
                            capability="issue:write"
                            orgId={org.id}
                            targetName={`${node.key}:duration+`}
                            onAllowed={() => handleAdjustDuration(task, 1)}
                            onDenied={onRbacDenied}
                            className="w-5 h-5 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[11px]"
                          >
                            +
                          </GuardedButton>
                        </div>
                      </td>

                      <td className="py-2.5 px-2 text-center font-mono tabular-nums text-[11px]">
                        {node.earlyStart} / {node.earlyFinish}
                      </td>

                      <td className="py-2.5 px-2 text-center font-mono tabular-nums text-[11px]">
                        {node.lateStart} / {node.lateFinish}
                      </td>

                      <td className="py-2.5 px-2 text-center font-mono tabular-nums text-[11px] font-semibold">
                        <span
                          style={{
                            color: node.isCritical
                              ? 'var(--danger-fg)'
                              : 'var(--emerald-fg)',
                          }}
                        >
                          {node.totalFloat}d
                        </span>
                      </td>

                      <td className="py-2.5 px-3">
                        <div
                          className="relative h-7 rounded-md overflow-hidden"
                          style={{ backgroundColor: 'var(--bg-subtle)' }}
                        >
                          {/* Active Task Bar */}
                          <div
                            className="absolute top-1 bottom-1 rounded flex items-center justify-center text-[10px] font-mono font-semibold text-white transition-all"
                            style={{
                              left: `${barLeftPct}%`,
                              width: `${Math.max(4, barWidthPct)}%`,
                              backgroundColor: node.isCritical ? '#DC2626' : '#4F46E5',
                            }}
                          >
                            {node.durationDays}d
                          </div>
                          {/* Slack / Float Extension Bar */}
                          {node.totalFloat > 0 && (
                            <div
                              className="absolute top-2 bottom-2 rounded-r border border-dashed"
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
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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
              {/* Horizontal Grid Lines */}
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

              {/* X Axis Day Labels */}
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

              {/* Total Scope Line */}
              <line
                x1={xForDay(0)}
                y1={yForPts(burnup.totalPoints)}
                x2={xForDay(14)}
                y2={yForPts(burnup.totalPoints)}
                stroke="#64748B"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />

              {/* Ideal Trajectory */}
              <line
                x1={xForDay(0)}
                y1={yForPts(0)}
                x2={xForDay(14)}
                y2={yForPts(burnup.totalPoints)}
                stroke="#4F46E5"
                strokeWidth="1.8"
                strokeDasharray="5 4"
              />

              {/* Actual Area & Line */}
              <polygon points={actualArea} fill="#059669" fillOpacity="0.12" />
              <polyline
                fill="none"
                stroke="#059669"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={actualPoints}
              />

              {/* Data Points */}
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

      {/* Create Issue Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[1px]"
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
