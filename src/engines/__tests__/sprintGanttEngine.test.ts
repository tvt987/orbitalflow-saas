import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WIP_LIMITS,
  type SprintTask,
  addTaskComment,
  computeCpmSchedule,
  computeGanttDependencyEdges,
  computeSprintBurnup,
  createSprintTask,
  transitionTaskStage,
  updateSprintTask,
  validateStageTransition,
  wouldCreateCycle,
} from '../sprintGanttEngine';

function makeTask(overrides: Partial<SprintTask> & { id: string; key: string }): SprintTask {
  return {
    orgId: 'org-acme',
    title: `Task ${overrides.key}`,
    assignee: 'Alex',
    status: 'backlog',
    priority: 'medium',
    storyPoints: 3,
    durationDays: 2,
    dependencies: [],
    tags: ['backend'],
    ...overrides,
  };
}

describe('sprintGanttEngine', () => {
  it('handles an empty task list without errors', () => {
    const result = computeCpmSchedule([]);
    expect(result.hasCycle).toBe(false);
    expect(result.projectDurationDays).toBe(0);
    expect(result.nodes).toEqual([]);
    expect(result.criticalPathIds).toEqual([]);
  });

  it('computes exact CPM ES/EF/LS/LF on a linear dependency chain', () => {
    const tasks = [
      makeTask({ id: 't1', key: 'ACM-1', durationDays: 3 }),
      makeTask({ id: 't2', key: 'ACM-2', durationDays: 4, dependencies: ['t1'] }),
      makeTask({ id: 't3', key: 'ACM-3', durationDays: 2, dependencies: ['t2'] }),
    ];
    const cpm = computeCpmSchedule(tasks);
    expect(cpm.hasCycle).toBe(false);
    expect(cpm.projectDurationDays).toBe(9);
    expect(cpm.criticalPathIds).toEqual(['t1', 't2', 't3']);
    expect(cpm.nodeMap.t1).toMatchObject({ earlyStart: 0, earlyFinish: 3, lateStart: 0, lateFinish: 3, totalFloat: 0, isCritical: true });
    expect(cpm.nodeMap.t2).toMatchObject({ earlyStart: 3, earlyFinish: 7, lateStart: 3, lateFinish: 7, totalFloat: 0, isCritical: true });
    expect(cpm.nodeMap.t3).toMatchObject({ earlyStart: 7, earlyFinish: 9, lateStart: 7, lateFinish: 9, totalFloat: 0, isCritical: true });
  });

  it('computes exact Total Float and Free Float on asymmetric diamond DAG', () => {
    // A(2) -> B(5) -> D(2)  [total = 9, critical]
    // A(2) -> C(2) -> D(2)  [total = 6, slack = 3]
    const tasks = [
      makeTask({ id: 'A', key: 'ACM-1', durationDays: 2 }),
      makeTask({ id: 'B', key: 'ACM-2', durationDays: 5, dependencies: ['A'] }),
      makeTask({ id: 'C', key: 'ACM-3', durationDays: 2, dependencies: ['A'] }),
      makeTask({ id: 'D', key: 'ACM-4', durationDays: 2, dependencies: ['B', 'C'] }),
    ];
    const cpm = computeCpmSchedule(tasks);
    expect(cpm.projectDurationDays).toBe(9);
    expect(cpm.criticalPathIds).toEqual(['A', 'B', 'D']);
    expect(cpm.criticalTaskCount).toBe(3);

    const nodeC = cpm.nodeMap.C;
    expect(nodeC.earlyStart).toBe(2);
    expect(nodeC.earlyFinish).toBe(4);
    expect(nodeC.lateStart).toBe(5);
    expect(nodeC.lateFinish).toBe(7);
    expect(nodeC.totalFloat).toBe(3);
    expect(nodeC.freeFloat).toBe(3);
    expect(nodeC.isCritical).toBe(false);
  });

  it('distinguishes Total Float from Free Float in multi-stage parallel branch', () => {
    // Critical: T1(3) -> T2(6) -> T5(2) = 11
    // Parallel: T1(3) -> T3(2) -> T4(2) -> T5(2)
    // T3: ES=3, EF=5; T4: ES=5, EF=7; T5: ES=9, EF=11
    // T3 Free Float = ES(T4) - EF(T3) = 0, Total Float = LS(T3) - ES(T3) = 5 - 3 = 2!
    const tasks = [
      makeTask({ id: 'T1', key: 'K-1', durationDays: 3 }),
      makeTask({ id: 'T2', key: 'K-2', durationDays: 6, dependencies: ['T1'] }),
      makeTask({ id: 'T3', key: 'K-3', durationDays: 2, dependencies: ['T1'] }),
      makeTask({ id: 'T4', key: 'K-4', durationDays: 2, dependencies: ['T3'] }),
      makeTask({ id: 'T5', key: 'K-5', durationDays: 2, dependencies: ['T2', 'T4'] }),
    ];
    const cpm = computeCpmSchedule(tasks);
    expect(cpm.projectDurationDays).toBe(11);
    expect(cpm.nodeMap.T3.totalFloat).toBe(2);
    expect(cpm.nodeMap.T3.freeFloat).toBe(0);
    expect(cpm.nodeMap.T4.totalFloat).toBe(2);
    expect(cpm.nodeMap.T4.freeFloat).toBe(2);
    expect(cpm.criticalPathIds).toEqual(['T1', 'T2', 'T5']);
  });

  it('ignores non-existent external dependency IDs safely', () => {
    const tasks = [
      makeTask({ id: 't1', key: 'K-1', durationDays: 4, dependencies: ['deleted-task'] }),
    ];
    const cpm = computeCpmSchedule(tasks);
    expect(cpm.hasCycle).toBe(false);
    expect(cpm.projectDurationDays).toBe(4);
    expect(cpm.nodeMap.t1.dependencies).toEqual([]);
  });

  it('detects direct 2-node dependency cycle without hanging', () => {
    const tasks = [
      makeTask({ id: 'a', key: 'K-1', dependencies: ['b'] }),
      makeTask({ id: 'b', key: 'K-2', dependencies: ['a'] }),
    ];
    const cpm = computeCpmSchedule(tasks);
    expect(cpm.hasCycle).toBe(true);
    expect(cpm.cycleTaskIds).toEqual(['a', 'b']);
  });

  it('detects 3-node indirect dependency cycle while identifying cyclic subset', () => {
    const tasks = [
      makeTask({ id: 'root', key: 'K-0', dependencies: [] }),
      makeTask({ id: 'x', key: 'K-1', dependencies: ['root', 'z'] }),
      makeTask({ id: 'y', key: 'K-2', dependencies: ['x'] }),
      makeTask({ id: 'z', key: 'K-3', dependencies: ['y'] }),
    ];
    const cpm = computeCpmSchedule(tasks);
    expect(cpm.hasCycle).toBe(true);
    expect(cpm.cycleTaskIds).toEqual(['x', 'y', 'z']);
  });

  it('wouldCreateCycle catches self-loop and transitive cycle candidates', () => {
    const tasks = [
      makeTask({ id: 'a', key: 'K-1' }),
      makeTask({ id: 'b', key: 'K-2', dependencies: ['a'] }),
      makeTask({ id: 'c', key: 'K-3', dependencies: ['b'] }),
    ];
    expect(wouldCreateCycle(tasks, 'a', 'a')).toBe(true);
    expect(wouldCreateCycle(tasks, 'a', 'c')).toBe(true);
    expect(wouldCreateCycle(tasks, 'c', 'a')).toBe(false);
  });

  it('enforces Kanban WIP limits when transitioning into full column', () => {
    const tasks = [
      makeTask({ id: 't1', key: 'K-1', status: 'in_review' }),
      makeTask({ id: 't2', key: 'K-2', status: 'in_review' }),
      makeTask({ id: 't3', key: 'K-3', status: 'in_progress' }),
    ];
    const check = validateStageTransition(tasks, 't3', 'in_review', DEFAULT_WIP_LIMITS);
    expect(check.allowed).toBe(false);
    expect(check.code).toBe('WIP_LIMIT_EXCEEDED');
    expect(check.currentWip).toBe(2);
    expect(check.wipLimit).toBe(2);
  });

  it('rejects transitioning a task to its own current status or missing task', () => {
    const tasks = [makeTask({ id: 't1', key: 'K-1', status: 'backlog' })];
    expect(validateStageTransition(tasks, 't1', 'backlog').code).toBe('SAME_STATUS');
    expect(validateStageTransition(tasks, 'missing', 'done').code).toBe('TASK_NOT_FOUND');
  });

  it('optionally blocks Done transition when upstream dependencies are still open', () => {
    const tasks = [
      makeTask({ id: 't1', key: 'K-1', status: 'in_progress' }),
      makeTask({ id: 't2', key: 'K-2', status: 'in_review', dependencies: ['t1'] }),
    ];
    const check = validateStageTransition(tasks, 't2', 'done', DEFAULT_WIP_LIMITS, true);
    expect(check.allowed).toBe(false);
    expect(check.code).toBe('INCOMPLETE_DEPENDENCIES');
    expect(check.blockingDependencies).toEqual(['K-1']);
  });

  it('immutably transitions stage and records/clears completedDay', () => {
    const tasks = [makeTask({ id: 't1', key: 'K-1', status: 'in_review' })];
    const movedDone = transitionTaskStage(tasks, 't1', 'done', DEFAULT_WIP_LIMITS, 9);
    expect(movedDone.validation.allowed).toBe(true);
    expect(movedDone.tasks[0].status).toBe('done');
    expect(movedDone.tasks[0].completedDay).toBe(9);
    expect(tasks[0].status).toBe('in_review'); // original untouched

    const reopened = transitionTaskStage(movedDone.tasks, 't1', 'in_progress', DEFAULT_WIP_LIMITS, 10);
    expect(reopened.tasks[0].status).toBe('in_progress');
    expect(reopened.tasks[0].completedDay).toBeUndefined();
  });

  it('creates a new sprint task with monotonically incremented key and bounded fields', () => {
    const existing = [
      makeTask({ id: 'org-acme-acm-105', key: 'ACM-105' }),
      makeTask({ id: 'org-acme-acm-102', key: 'ACM-102' }),
    ];
    const { tasks, created } = createSprintTask(existing, {
      orgId: 'org-acme',
      orgPrefix: 'ACM',
      title: 'Implement Redis Lua lock',
      assignee: 'Tinh',
      priority: 'high',
      storyPoints: 99,
      durationDays: 0,
      dependencies: ['org-acme-acm-105'],
    });
    expect(created.key).toBe('ACM-106');
    expect(created.storyPoints).toBe(21);
    expect(created.durationDays).toBe(1);
    expect(tasks.length).toBe(3);
  });

  it('throws when creating a task with an empty title', () => {
    expect(() =>
      createSprintTask([], {
        orgId: 'org-acme',
        orgPrefix: 'ACM',
        title: '   ',
        assignee: 'Tinh',
        priority: 'low',
        storyPoints: 2,
        durationDays: 1,
        dependencies: [],
      })
    ).toThrow('Task title is required.');
  });

  it('computes Sprint Burnup ideal/actual curves and detects SLA risk accurately', () => {
    const onTrackTasks = [
      makeTask({ id: '1', key: 'K-1', status: 'done', storyPoints: 8, completedDay: 3 }),
      makeTask({ id: '2', key: 'K-2', status: 'done', storyPoints: 8, completedDay: 6 }),
      makeTask({ id: '3', key: 'K-3', status: 'in_progress', storyPoints: 4 }),
    ];
    const burnup = computeSprintBurnup(onTrackTasks, 14, 8);
    expect(burnup.totalPoints).toBe(20);
    expect(burnup.completedPoints).toBe(16);
    expect(burnup.completionPct).toBe(80);
    expect(burnup.slaStatus).toBe('on_track');
    expect(burnup.series.length).toBe(15);
    expect(burnup.series[3].actualCompletedPoints).toBe(8);
    expect(burnup.series[6].actualCompletedPoints).toBe(16);

    const breachedTasks = [
      makeTask({ id: '1', key: 'K-1', status: 'done', storyPoints: 2, completedDay: 7 }),
      makeTask({ id: '2', key: 'K-2', status: 'backlog', storyPoints: 30 }),
    ];
    const breached = computeSprintBurnup(breachedTasks, 14, 8);
    expect(breached.slaStatus).toBe('breached');
  });

  it('updates task title, priority, story points, duration, and Markdown spec immutably', () => {
    const tasks = [makeTask({ id: 't1', key: 'K-1', title: 'Old title', storyPoints: 3, durationDays: 2 })];
    const res = updateSprintTask(tasks, 't1', {
      title: 'Refactored RLS Query Engine',
      priority: 'urgent',
      storyPoints: 13,
      durationDays: 5,
      description: '## Spec\n- Must enforce `FORCE ROW LEVEL SECURITY`',
    });

    expect(res.error).toBeUndefined();
    expect(res.updated?.title).toBe('Refactored RLS Query Engine');
    expect(res.updated?.priority).toBe('urgent');
    expect(res.updated?.storyPoints).toBe(13);
    expect(res.updated?.durationDays).toBe(5);
    expect(res.updated?.description).toContain('FORCE ROW LEVEL SECURITY');
    expect(tasks[0].title).toBe('Old title');
  });

  it('rejects empty titles and circular dependencies inside updateSprintTask', () => {
    const tasks = [
      makeTask({ id: 'a', key: 'K-1', dependencies: [] }),
      makeTask({ id: 'b', key: 'K-2', dependencies: ['a'] }),
    ];

    const blankRes = updateSprintTask(tasks, 'a', { title: '   ' });
    expect(blankRes.updated).toBeNull();
    expect(blankRes.error).toMatch(/empty/i);

    const cycleRes = updateSprintTask(tasks, 'a', { dependencies: ['b'] });
    expect(cycleRes.updated).toBeNull();
    expect(cycleRes.error).toMatch(/Circular dependency/i);
  });

  it('appends threaded team comments immutably and rejects blank comments', () => {
    const tasks = [makeTask({ id: 't1', key: 'ACM-104' })];
    const blank = addTaskComment(tasks, 't1', { author: 'Tinh', role: 'Owner', body: '   ' });
    expect(blank.comment).toBeNull();
    expect(blank.error).toMatch(/empty/i);

    const added = addTaskComment(tasks, 't1', {
      author: 'Claire Vance',
      role: 'Owner',
      body: 'Verified proration cent rounding on 14/30 remaining days.',
      createdAtIso: '2026-11-27T12:00:00.000Z',
    });
    expect(added.error).toBeUndefined();
    expect(added.tasks[0].comments).toHaveLength(1);
    expect(added.tasks[0].comments?.[0].author).toBe('Claire Vance');
    expect(tasks[0].comments).toBeUndefined();
  });

  it('computes SVG Gantt dependency edges distinguishing critical vs non-critical paths', () => {
    const tasks = [
      makeTask({ id: 'a', key: 'K-1', durationDays: 3, dependencies: [] }),
      makeTask({ id: 'b', key: 'K-2', durationDays: 5, dependencies: ['a'] }),
      makeTask({ id: 'c', key: 'K-3', durationDays: 2, dependencies: ['a'] }),
      makeTask({ id: 'd', key: 'K-4', durationDays: 2, dependencies: ['b', 'c'] }),
    ];
    const schedule = computeCpmSchedule(tasks);
    const edges = computeGanttDependencyEdges(schedule);

    expect(edges).toHaveLength(4);
    const ab = edges.find((e) => e.fromKey === 'K-1' && e.toKey === 'K-2');
    const ac = edges.find((e) => e.fromKey === 'K-1' && e.toKey === 'K-3');
    const bd = edges.find((e) => e.fromKey === 'K-2' && e.toKey === 'K-4');
    const cd = edges.find((e) => e.fromKey === 'K-3' && e.toKey === 'K-4');

    expect(ab?.isCriticalEdge).toBe(true);
    expect(bd?.isCriticalEdge).toBe(true);
    expect(ac?.isCriticalEdge).toBe(false);
    expect(cd?.isCriticalEdge).toBe(false);
    expect(ab?.fromXDay).toBe(3);
    expect(ab?.toXDay).toBe(3);
  });

  it('recalculates critical path edges dynamically when non-critical task duration grows', () => {
    const baseTasks = [
      makeTask({ id: 'a', key: 'K-1', durationDays: 2, dependencies: [] }),
      makeTask({ id: 'b', key: 'K-2', durationDays: 4, dependencies: ['a'] }),
      makeTask({ id: 'c', key: 'K-3', durationDays: 2, dependencies: ['a'] }),
      makeTask({ id: 'd', key: 'K-4', durationDays: 2, dependencies: ['b', 'c'] }),
    ];
    const expanded = updateSprintTask(baseTasks, 'c', { durationDays: 8 }).tasks;
    const sched = computeCpmSchedule(expanded);
    const edges = computeGanttDependencyEdges(sched);

    expect(sched.projectDurationDays).toBe(12);
    expect(edges.find((e) => e.fromKey === 'K-1' && e.toKey === 'K-3')?.isCriticalEdge).toBe(true);
    expect(edges.find((e) => e.fromKey === 'K-3' && e.toKey === 'K-4')?.isCriticalEdge).toBe(true);
    expect(edges.find((e) => e.fromKey === 'K-2' && e.toKey === 'K-4')?.isCriticalEdge).toBe(false);
  });
});
