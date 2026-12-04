import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OrganizationProfile } from '../data/seedData';
import type { PolicyEvaluation, RbacRole } from '../engines/rbacEngine';
import { canPerform, getRoleDisplayLabel } from '../engines/rbacEngine';
import type { SprintTask } from '../engines/sprintGanttEngine';
import {
  type CanaryPipeState,
  type MultiplayerCursor,
  type RemotePeerCursorInput,
  buildCanaryErrorSparkline,
  computeInteractiveCpmSchedule,
  computeMultiplayerCursors,
  computeWarRoomDeliveryImpact,
  createInitialCanaryPipeState,
  dragTaskShift,
  evaluateCanaryCircuitBreaker,
  resetCanaryCircuitHealthy,
  resizeTaskDuration,
  routeCanaryPacket,
  setCanaryRolloutPct,
  startCanary500SpikeBurst,
  toggleDependency,
} from '../engines/warRoomLiveEngine';
import {
  computeDampFactor,
  createFpsTelemetryTracker,
  formatFpsTelemetry,
  shouldRunRafLoop,
} from '../engines/studioMotion';
import type { ModuleId, Translations } from '../i18n/translations';
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  CloseIcon,
  LinkChainIcon,
  LockIcon,
  RadarPulseIcon,
  RedoIcon,
  RefreshIcon,
  UndoIcon,
  UsersPresenceIcon,
  ZapAlertIcon,
} from './Icons';

interface WarRoomLiveStageProps {
  t: Translations;
  org: OrganizationProfile;
  role: RbacRole;
  tasks: SprintTask[];
  baselineTasks: SprintTask[];
  persistedCanaryState: CanaryPipeState | null;
  onCanaryStateChange: (
    nextState: CanaryPipeState,
    auditAction: string,
    target: string,
    detail: string,
    toastMessage?: string
  ) => void;
  onTasksChange: (
    nextTasks: SprintTask[],
    auditAction: string,
    target: string,
    detail: string,
    historyLabel?: string
  ) => void;
  onRbacDenied: (evaluation: PolicyEvaluation, target: string) => void;
  canUndoHistory: boolean;
  canRedoHistory: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  onUndo: () => void;
  onRedo: () => void;
  onNavigateModule: (mod: ModuleId) => void;
  syncPeerCount: number;
  remotePeers: readonly RemotePeerCursorInput[];
  onLocalCursorBroadcast?: (xNorm: number, yNorm: number, actionBadge: string) => void;
  isPaused?: boolean;
  onTogglePause?: () => void;
  resetSignal?: number;
}

interface TrafficParticle {
  id: number;
  phase: 'trunk' | 'branch';
  t: number; // 0..1 along active segment
  speed: number;
  laneOffset: number; // -1..1 perpendicular spread inside glass conduit
  cluster: 'stable' | 'canary';
  outcome: 'ok' | 'error_500';
  radius: number;
  prevX: number;
  prevY: number;
  hasPrev: boolean;
}

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

interface GanttDragPreview {
  mode: 'shift' | 'resize';
  taskId: string;
  startX: number;
  initialStart: number;
  initialDuration: number;
  deltaDays: number;
}

const GANTT_ROW_H = 54;
const ROLLOUT_PRESETS = [0, 25, 35, 50, 100] as const;

function evalCubicBezier(
  p0x: number,
  p0y: number,
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  p3x: number,
  p3y: number,
  t: number
): { x: number; y: number } {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0x + 3 * uu * t * p1x + 3 * u * tt * p2x + ttt * p3x,
    y: uuu * p0y + 3 * uu * t * p1y + 3 * u * tt * p2y + ttt * p3y,
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export const WarRoomLiveStage: React.FC<WarRoomLiveStageProps> = ({
  t,
  org,
  role,
  tasks,
  baselineTasks,
  persistedCanaryState,
  onCanaryStateChange,
  onTasksChange,
  onRbacDenied,
  canUndoHistory,
  canRedoHistory,
  undoLabel,
  redoLabel,
  onUndo,
  onRedo,
  onNavigateModule,
  syncPeerCount,
  remotePeers,
  onLocalCursorBroadcast,
  isPaused: externalPaused,
  onTogglePause,
  resetSignal = 0,
}) => {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ganttTimelineRef = useRef<HTMLDivElement | null>(null);
  const fpsPillRef = useRef<HTMLSpanElement | null>(null);
  const [internalPaused, setInternalPaused] = useState(false);
  const isPaused = externalPaused ?? internalPaused;
  const handleTogglePause = useCallback(() => {
    if (onTogglePause) onTogglePause();
    else setInternalPaused((p) => !p);
  }, [onTogglePause]);
  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;
  const pipeSyncRef = useRef<(() => void) | null>(null);
  const cursorSyncRef = useRef<(() => void) | null>(null);

  const [canvasDims, setCanvasDims] = useState<{ w: number; h: number }>({ w: 980, h: 280 });
  const [timelineWidth, setTimelineWidth] = useState(560);
  const [ghostsEnabled, setGhostsEnabled] = useState(true);
  const [inlineRbacNotice, setInlineRbacNotice] = useState<string | null>(null);
  const [inlinePipeNotice, setInlinePipeNotice] = useState<string | null>(null);

  // Interactive Gantt state
  const [dragPreview, setDragPreview] = useState<GanttDragPreview | null>(null);
  const [linkMode, setLinkMode] = useState(false);
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);
  const [cycleNotice, setCycleNotice] = useState<string | null>(null);
  const [recentlyCascadedIds, setRecentlyCascadedIds] = useState<string[]>([]);
  const [lastGanttBanner, setLastGanttBanner] = useState<string | null>(null);

  // Multiplayer cursor overlay refs (GPU-transformed at 60fps with zero React re-renders)
  const [cursorMeta, setCursorMeta] = useState<MultiplayerCursor[]>([]);
  const cursorElsRef = useRef<Record<string, HTMLDivElement | null>>({});
  const lastCursorBroadcastRef = useRef<number>(0);

  const canaryState = useMemo(
    () => persistedCanaryState ?? createInitialCanaryPipeState(org.id),
    [org.id, persistedCanaryState]
  );

  // Timer ref for 2-phase 500 error spike -> auto-rollback slam shut
  const rollbackTimerRef = useRef<number | null>(null);
  const canaryStateRef = useRef<CanaryPipeState>(canaryState);
  canaryStateRef.current = canaryState;

  const canMutate = canPerform(role, 'issue:write');

  // Clear inline notices when role or org changes
  useEffect(() => {
    setInlineRbacNotice(null);
    setInlinePipeNotice(null);
    setCycleNotice(null);
    setLinkSourceId(null);
  }, [role, org.id]);

  useEffect(() => {
    return () => {
      if (rollbackTimerRef.current !== null) {
        window.clearTimeout(rollbackTimerRef.current);
      }
    };
  }, []);

  // Preview tasks during live horizontal drag or duration resize
  const displayTasks = useMemo(() => {
    if (!dragPreview || dragPreview.deltaDays === 0) return tasks;
    if (dragPreview.mode === 'shift') {
      return dragTaskShift(tasks, dragPreview.taskId, dragPreview.deltaDays).tasks;
    }
    return resizeTaskDuration(tasks, dragPreview.taskId, dragPreview.deltaDays).tasks;
  }, [tasks, dragPreview]);

  const cpm = useMemo(() => computeInteractiveCpmSchedule(displayTasks), [displayTasks]);
  const deliveryImpact = useMemo(
    () => computeWarRoomDeliveryImpact(org.id, displayTasks, baselineTasks),
    [org.id, displayTasks, baselineTasks]
  );

  const criticalKeys = useMemo(
    () => cpm.criticalPathIds.map((id) => cpm.nodeMap[id]?.key).filter(Boolean),
    [cpm.criticalPathIds, cpm.nodeMap]
  );

  const criticalLeadKey = criticalKeys[Math.min(2, Math.max(0, criticalKeys.length - 1))] ?? `${org.prefix}-104`;
  const totalGanttDays = Math.max(16, cpm.projectDurationDays + 2, deliveryImpact.slaTargetDay + 2);

  // Measure Canvas container & Gantt timeline cleanly with ResizeObserver
  useEffect(() => {
    const cNode = canvasWrapRef.current;
    const gNode = ganttTimelineRef.current;
    const updateSizes = () => {
      if (cNode) {
        const rect = cNode.getBoundingClientRect();
        if (rect.width > 120) {
          const isNarrow = rect.width < 560;
          setCanvasDims({ w: Math.round(rect.width), h: isNarrow ? 252 : 284 });
        }
      }
      if (gNode) {
        const rect = gNode.getBoundingClientRect();
        if (rect.width > 180) {
          setTimelineWidth(Math.round(rect.width));
        }
      }
    };
    updateSizes();
    if (typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver(updateSizes);
      if (cNode) obs.observe(cNode);
      if (gNode) obs.observe(gNode);
      return () => obs.disconnect();
    }
    window.addEventListener('resize', updateSizes);
    return () => window.removeEventListener('resize', updateSizes);
  }, []);

  // Auth helper payload
  const authContext = useMemo(
    () => ({
      role,
      actorTenantId: org.id,
      resourceTenantId: org.id,
    }),
    [role, org.id]
  );

  // ============================================================================
  // CANARY ROLLOUT PIPE ACTIONS (RBAC-ENFORCED)
  // ============================================================================

  const handleSetRollout = useCallback(
    (nextPct: number) => {
      setInlinePipeNotice(null);
      const result = setCanaryRolloutPct(canaryState, nextPct, authContext);
      if (!result.ok) {
        if (result.httpStatus === 403 && result.policy) {
          setInlineRbacNotice(result.auditDetail);
          onRbacDenied(result.policy, `canary:${canaryState.serviceName}:rollout`);
          return;
        }
        if (result.reason === 'CIRCUIT_BREAKER_OPEN') {
          setInlinePipeNotice(result.auditDetail);
        }
        return;
      }
      setInlineRbacNotice(null);
      onCanaryStateChange(
        result.state,
        result.auditAction,
        `${canaryState.serviceName}:${result.state.rolloutPct}%`,
        result.auditDetail
      );
    },
    [authContext, canaryState, onCanaryStateChange, onRbacDenied]
  );

  const handleInject500Spike = useCallback(() => {
    setInlinePipeNotice(null);
    const burst = startCanary500SpikeBurst(canaryState, authContext, 6.8);
    if (!burst.ok) {
      if (burst.httpStatus === 403 && burst.policy) {
        setInlineRbacNotice(burst.auditDetail);
        onRbacDenied(burst.policy, `canary:${canaryState.serviceName}:inject_500_spike`);
      }
      return;
    }

    setInlineRbacNotice(null);
    // Phase 1: Immediate blazing crimson 500 error surge down Canary conduit
    onCanaryStateChange(
      burst.state,
      burst.auditAction,
      `${canaryState.serviceName}:${canaryState.canaryVersion}`,
      burst.auditDetail,
      `HTTP 500 SPIKE INJECTED (${burst.state.canaryErrorPct.toFixed(2)}% 5xx) — Tripping Auto-Rollback Circuit Breaker...`
    );

    // Phase 2: Deterministically slam the Auto-Rollback Circuit Breaker valve shut to 0%
    if (rollbackTimerRef.current !== null) {
      window.clearTimeout(rollbackTimerRef.current);
    }
    rollbackTimerRef.current = window.setTimeout(() => {
      rollbackTimerRef.current = null;
      const latest = canaryStateRef.current;
      if (latest.orgId !== org.id || !latest.spikeInjected) return;
      const tripped = evaluateCanaryCircuitBreaker(latest);
      onCanaryStateChange(
        tripped,
        'warroom.canary.auto_rollback_triggered',
        `${tripped.serviceName}:0%`,
        `AUTO-ROLLBACK TRIGGERED: Canary 5xx (${tripped.canaryErrorPct.toFixed(2)}%) exceeded ${tripped.autoRollbackThresholdPct.toFixed(1)}% SLA cap -> valve slammed ${tripped.preRollbackPct}% -> 0%, 100% traffic safe on ${tripped.stableVersion} Stable.`,
        `AUTO-ROLLBACK CIRCUIT BREAKER TRIPPED · Valve locked at 0% — 100% traffic safe on ${tripped.stableVersion} Stable.`
      );
    }, 380);
  }, [authContext, canaryState, onCanaryStateChange, onRbacDenied, org.id]);

  const handleResetHealthy = useCallback(() => {
    if (rollbackTimerRef.current !== null) {
      window.clearTimeout(rollbackTimerRef.current);
      rollbackTimerRef.current = null;
    }
    setInlinePipeNotice(null);
    const result = resetCanaryCircuitHealthy(canaryState, authContext);
    if (!result.ok) {
      if (result.httpStatus === 403 && result.policy) {
        setInlineRbacNotice(result.auditDetail);
        onRbacDenied(result.policy, `canary:${canaryState.serviceName}:reset_healthy`);
      }
      return;
    }
    setInlineRbacNotice(null);
    onCanaryStateChange(
      result.state,
      result.auditAction,
      `${canaryState.serviceName}:healthy`,
      result.auditDetail,
      `Circuit Breaker re-armed CLOSED_HEALTHY · ${result.state.rolloutPct}% Canary traffic restored.`
    );
  }, [authContext, canaryState, onCanaryStateChange, onRbacDenied]);

  // ============================================================================
  // 60FPS HIDPI CANVAS ENGINE — ANIMATED CANARY ROLLOUT TRAFFIC PIPE
  // ============================================================================

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = canvasDims.w;
    const H = canvasDims.h;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isCompact = W < 620;
    const particleTarget = isCompact ? 115 : 210;
    let nextId = 1;
    let visualRollout = canaryStateRef.current.rolloutPct;
    let valveGateClosed = canaryStateRef.current.circuitState === 'OPEN_AUTO_ROLLED_BACK' ? 1 : 0;
    let shockwavePhase = 0;

    // Seed live particles across trunk & branches so frame 1 is immediately rich and alive!
    const particles: TrafficParticle[] = [];
    const sparks: SparkParticle[] = [];

    const spawnParticle = (initialProgress?: number): TrafficParticle => {
      const st = canaryStateRef.current;
      const routed = routeCanaryPacket(st, Math.random(), Math.random());
      const startInBranch = initialProgress !== undefined && initialProgress >= 0.42;
      const tVal =
        initialProgress !== undefined
          ? startInBranch
            ? (initialProgress - 0.42) / 0.58
            : initialProgress / 0.42
          : 0;
      const isError =
        routed.outcome === 'error_500' ||
        (st.circuitState === 'DEGRADED_WARN' && routed.cluster === 'canary' && Math.random() < 0.58);

      return {
        id: nextId++,
        phase: startInBranch ? 'branch' : 'trunk',
        t: Math.max(0, Math.min(0.99, tVal)),
        speed: 0.48 + Math.random() * 0.34,
        laneOffset: (Math.random() - 0.5) * 1.7,
        cluster: routed.cluster,
        outcome: isError ? 'error_500' : 'ok',
        radius: isError ? 3.8 : 2.5 + Math.random() * 1.1,
        prevX: 0,
        prevY: 0,
        hasPrev: false,
      };
    };

    for (let i = 0; i < particleTarget; i++) {
      particles.push(spawnParticle(Math.random()));
    }

    let rafId = 0;
    let lastTs = 0;
    let isDocHidden = typeof document !== 'undefined' ? document.hidden : false;
    let isCanvasVisible = true;
    const reducedMotionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let reducedMotion = reducedMotionQuery?.matches ?? false;
    const onReducedMotionChange = (ev: MediaQueryListEvent) => {
      reducedMotion = ev.matches;
    };
    reducedMotionQuery?.addEventListener?.('change', onReducedMotionChange);
    const fpsTracker = createFpsTelemetryTracker(500);
    const setFpsPill = (text: string) => {
      if (fpsPillRef.current && fpsPillRef.current.textContent !== text) {
        fpsPillRef.current.textContent = text;
      }
    };

    const paintFrame = (now: number, advanceClock: boolean) => {
      const rawDt = !advanceClock || lastTs === 0 ? 0 : Math.min((now - lastTs) / 1000, 0.05);
      const dt = reducedMotion ? rawDt * 0.25 : rawDt;
      lastTs = now;

      const st = canaryStateRef.current;
      const isTripped = st.circuitState === 'OPEN_AUTO_ROLLED_BACK';
      const isDegraded = st.circuitState === 'DEGRADED_WARN';

      // Frame-rate-independent smooth spring interpolation for valve angle & circuit gate
      const targetRollout = isTripped ? 0 : st.rolloutPct;
      visualRollout += (targetRollout - visualRollout) * computeDampFactor(11, Math.max(dt, 1 / 120));
      const targetGate = isTripped ? 1 : 0;
      valveGateClosed += (targetGate - valveGateClosed) * computeDampFactor(14, Math.max(dt, 1 / 120));
      shockwavePhase = (shockwavePhase + dt * 1.55) % 1;

      // 1. Background Obsidian Instrument Grid
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, '#070C18');
      bgGrad.addColorStop(1, '#0D1528');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Subtle engineered blueprint dot grid
      ctx.fillStyle = 'rgba(148, 163, 184, 0.11)';
      const step = isCompact ? 22 : 26;
      for (let gx = step; gx < W; gx += step) {
        for (let gy = step; gy < H; gy += step) {
          ctx.fillRect(gx, gy, 1.1, 1.1);
        }
      }

      // Subtle ambient radial bloom behind valve
      const valveX = W * (isCompact ? 0.45 : 0.455);
      const valveY = H * 0.50;
      const ambient = ctx.createRadialGradient(valveX, valveY, 10, valveX, valveY, isCompact ? 110 : 175);
      ambient.addColorStop(
        0,
        isTripped
          ? 'rgba(239, 68, 68, 0.18)'
          : isDegraded
            ? 'rgba(245, 158, 11, 0.18)'
            : 'rgba(99, 102, 241, 0.16)'
      );
      ambient.addColorStop(1, 'rgba(7, 12, 24, 0)');
      ctx.fillStyle = ambient;
      ctx.fillRect(0, 0, W, H);

      // Key pipe anchor points
      const ingressCardW = isCompact ? 92 : 146;
      const ingressCardH = isCompact ? 62 : 70;
      const ingressX = isCompact ? 8 : 22;
      const ingressY = valveY - ingressCardH / 2;
      const trunkStartX = ingressX + ingressCardW;
      const trunkEndX = valveX - (isCompact ? 26 : 38);

      const clusterCardW = isCompact ? 124 : 188;
      const clusterCardH = isCompact ? 68 : 78;
      const clusterX = W - clusterCardW - (isCompact ? 8 : 22);
      const canaryCenterY = H * 0.27;
      const stableCenterY = H * 0.74;

      const branchStartX = valveX + (isCompact ? 24 : 36);
      const branchEndX = clusterX;

      const canaryP0 = { x: branchStartX, y: valveY - 10 };
      const canaryP1 = { x: branchStartX + (branchEndX - branchStartX) * 0.42, y: valveY - 14 };
      const canaryP2 = { x: branchStartX + (branchEndX - branchStartX) * 0.52, y: canaryCenterY };
      const canaryP3 = { x: branchEndX, y: canaryCenterY };

      const stableP0 = { x: branchStartX, y: valveY + 10 };
      const stableP1 = { x: branchStartX + (branchEndX - branchStartX) * 0.42, y: valveY + 14 };
      const stableP2 = { x: branchStartX + (branchEndX - branchStartX) * 0.52, y: stableCenterY };
      const stableP3 = { x: branchEndX, y: stableCenterY };

      // 2. Glass Conduit Pipes (outer aura + inner core track)
      const pipeWidthTrunk = isCompact ? 18 : 24;
      const canaryFrac = Math.max(0.14, visualRollout / 100);
      const stableFrac = Math.max(0.18, (100 - visualRollout) / 100);

      // Trunk conduit
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(trunkStartX, valveY);
      ctx.lineTo(trunkEndX, valveY);
      ctx.strokeStyle = 'rgba(99, 102, 241, 0.16)';
      ctx.lineWidth = pipeWidthTrunk + 8;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
      ctx.lineWidth = pipeWidthTrunk;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.82)';
      ctx.lineWidth = pipeWidthTrunk - 4;
      ctx.stroke();

      // Upper Canary Bezier Pipe
      const canaryPipeW = isCompact ? 12 + canaryFrac * 10 : 14 + canaryFrac * 14;
      ctx.beginPath();
      ctx.moveTo(canaryP0.x, canaryP0.y);
      ctx.bezierCurveTo(canaryP1.x, canaryP1.y, canaryP2.x, canaryP2.y, canaryP3.x, canaryP3.y);
      ctx.strokeStyle = isTripped
        ? 'rgba(239, 68, 68, 0.26)'
        : isDegraded
          ? 'rgba(239, 68, 68, 0.36)'
          : `rgba(139, 92, 246, ${(0.12 + canaryFrac * 0.24).toFixed(2)})`;
      ctx.lineWidth = canaryPipeW + 10;
      ctx.stroke();

      ctx.strokeStyle = isTripped
        ? 'rgba(239, 68, 68, 0.55)'
        : isDegraded
          ? 'rgba(248, 113, 113, 0.72)'
          : 'rgba(167, 139, 250, 0.36)';
      ctx.lineWidth = canaryPipeW;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(11, 16, 30, 0.85)';
      ctx.lineWidth = Math.max(4, canaryPipeW - 4);
      ctx.stroke();

      // Dashed lock line inside sealed Canary conduit when auto-rolled back
      if (isTripped) {
        ctx.save();
        ctx.setLineDash([6, 6]);
        ctx.lineDashOffset = -(now * 0.025);
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }

      // Lower Stable Bezier Pipe
      const stablePipeW = isCompact ? 14 + stableFrac * 10 : 16 + stableFrac * 14;
      ctx.beginPath();
      ctx.moveTo(stableP0.x, stableP0.y);
      ctx.bezierCurveTo(stableP1.x, stableP1.y, stableP2.x, stableP2.y, stableP3.x, stableP3.y);
      ctx.strokeStyle = `rgba(16, 185, 129, ${(0.14 + stableFrac * 0.26).toFixed(2)})`;
      ctx.lineWidth = stablePipeW + 10;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(52, 211, 153, 0.42)';
      ctx.lineWidth = stablePipeW;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(11, 16, 30, 0.85)';
      ctx.lineWidth = Math.max(4, stablePipeW - 4);
      ctx.stroke();
      ctx.restore();

      // 3. Step & Render 200+ Luminous Request Droplets
      while (particles.length < particleTarget) {
        particles.push(spawnParticle());
      }

      // Spawn crimson deflection sparks against the slammed Circuit Breaker gate!
      if (isTripped || isDegraded) {
        const sparkRate = isTripped ? 3 : 2;
        const gatePt = evalCubicBezier(
          canaryP0.x,
          canaryP0.y,
          canaryP1.x,
          canaryP1.y,
          canaryP2.x,
          canaryP2.y,
          canaryP3.x,
          canaryP3.y,
          isTripped ? 0.14 : 0.72
        );
        for (let s = 0; s < sparkRate; s++) {
          if (sparks.length < 70) {
            const angle = isTripped
              ? Math.PI * (0.65 + Math.random() * 0.7)
              : Math.random() * Math.PI * 2;
            const spd = 45 + Math.random() * 95;
            sparks.push({
              x: gatePt.x + (Math.random() - 0.5) * 8,
              y: gatePt.y + (Math.random() - 0.5) * 8,
              vx: Math.cos(angle) * spd,
              vy: Math.sin(angle) * spd,
              life: 0,
              maxLife: 0.35 + Math.random() * 0.35,
              color: Math.random() < 0.72 ? '#FB7185' : '#FBBF24',
            });
          }
        }
      }

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.t += dt * p.speed * (p.phase === 'trunk' ? 1.32 : 0.92);

        if (p.phase === 'trunk' && p.t >= 1) {
          // Route right at the Traffic Valve using live state!
          const routed = routeCanaryPacket(st, Math.random(), Math.random());
          p.phase = 'branch';
          p.t = 0;
          p.cluster = routed.cluster;
          p.outcome =
            routed.outcome === 'error_500' ||
            (isDegraded && routed.cluster === 'canary' && Math.random() < 0.68)
              ? 'error_500'
              : 'ok';
          p.radius = p.outcome === 'error_500' ? 4.0 : 2.5 + Math.random() * 1.1;
          p.hasPrev = false;
        } else if (p.phase === 'branch' && p.t >= 1) {
          particles[i] = spawnParticle(0);
          continue;
        }

        // If circuit slammed OPEN while a canary particle was mid-pipe, turn it crimson error burst!
        if (p.phase === 'branch' && p.cluster === 'canary' && isTripped) {
          p.outcome = 'error_500';
          p.speed = 1.25;
        }

        let px = 0;
        let py = 0;
        if (p.phase === 'trunk') {
          px = trunkStartX + (trunkEndX - trunkStartX) * p.t;
          py = valveY + p.laneOffset * ((pipeWidthTrunk - 8) * 0.35);
        } else if (p.cluster === 'canary') {
          const pt = evalCubicBezier(
            canaryP0.x,
            canaryP0.y,
            canaryP1.x,
            canaryP1.y,
            canaryP2.x,
            canaryP2.y,
            canaryP3.x,
            canaryP3.y,
            p.t
          );
          px = pt.x;
          py = pt.y + p.laneOffset * Math.max(2, (canaryPipeW - 8) * 0.32);
        } else {
          const pt = evalCubicBezier(
            stableP0.x,
            stableP0.y,
            stableP1.x,
            stableP1.y,
            stableP2.x,
            stableP2.y,
            stableP3.x,
            stableP3.y,
            p.t
          );
          px = pt.x;
          py = pt.y + p.laneOffset * Math.max(2, (stablePipeW - 8) * 0.32);
        }

        const coreColor =
          p.phase === 'trunk'
            ? '#A5B4FC'
            : p.outcome === 'error_500'
              ? '#FB7185'
              : p.cluster === 'canary'
                ? '#C084FC'
                : '#34D399';
        const glowColor =
          p.phase === 'trunk'
            ? 'rgba(129, 140, 248, 0.35)'
            : p.outcome === 'error_500'
              ? 'rgba(239, 68, 68, 0.65)'
              : p.cluster === 'canary'
                ? 'rgba(139, 92, 246, 0.48)'
                : 'rgba(16, 185, 129, 0.45)';

        // Motion comet streak
        if (p.hasPrev) {
          const dx = px - p.prevX;
          const dy = py - p.prevY;
          if (Math.hypot(dx, dy) < 42) {
            ctx.beginPath();
            ctx.moveTo(p.prevX - dx * 2.1, p.prevY - dy * 2.1);
            ctx.lineTo(px, py);
            ctx.strokeStyle = glowColor;
            ctx.lineWidth = p.radius * 1.4;
            ctx.lineCap = 'round';
            ctx.stroke();
          }
        }
        p.prevX = px;
        p.prevY = py;
        p.hasPrev = true;

        // Luminous halo + crisp core
        ctx.beginPath();
        ctx.arc(px, py, p.radius * 2.15, 0, Math.PI * 2);
        ctx.fillStyle = glowColor;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(px, py, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = coreColor;
        ctx.fill();

        if (p.outcome === 'error_500') {
          ctx.beginPath();
          ctx.arc(px, py, p.radius * 0.42, 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
        }
      }

      // Render deflection sparks
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i];
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 120 * dt;
        const alpha = 1 - sp.life / sp.maxLife;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // 4. Physical Auto-Rollback Circuit Breaker Barrier Gate on Canary Pipe Neck
      if (valveGateClosed > 0.04) {
        const gatePt = evalCubicBezier(
          canaryP0.x,
          canaryP0.y,
          canaryP1.x,
          canaryP1.y,
          canaryP2.x,
          canaryP2.y,
          canaryP3.x,
          canaryP3.y,
          0.16
        );
        ctx.save();
        ctx.translate(gatePt.x, gatePt.y);
        ctx.rotate(-0.34);

        const barH = 34 * valveGateClosed;
        // Crimson energy barrier glow
        ctx.shadowColor = '#EF4444';
        ctx.shadowBlur = 14;
        ctx.fillStyle = '#EF4444';
        drawRoundedRectPath(ctx, -4.5, -barH / 2, 9, barH, 3);
        ctx.fill();

        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#FECACA';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Compact "SEALED 0%" tag above gate
        if (!isCompact && valveGateClosed > 0.65) {
          ctx.rotate(0.34);
          ctx.fillStyle = 'rgba(127, 29, 29, 0.94)';
          drawRoundedRectPath(ctx, -34, -36, 68, 17, 5);
          ctx.fill();
          ctx.strokeStyle = '#F87171';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = '#FEE2E2';
          ctx.font = '700 9px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('BREAKER 0%', 0, -27.5);
        }
        ctx.restore();
      }

      // 5. Center Node — Animated Edge Traffic Splitter Valve
      const valveR = isCompact ? 26 : 39;
      ctx.save();
      // Outer metallic ring
      ctx.beginPath();
      ctx.arc(valveX, valveY, valveR + 4, 0, Math.PI * 2);
      ctx.fillStyle = '#0B1222';
      ctx.fill();
      ctx.strokeStyle = isTripped ? '#EF4444' : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Proportional Canary (Violet) vs Stable (Emerald) ring arcs
      const canarySweep = (visualRollout / 100) * Math.PI * 2;
      const startAngle = -Math.PI / 2;
      // Emerald Stable full ring base
      ctx.beginPath();
      ctx.arc(valveX, valveY, valveR - 2, 0, Math.PI * 2);
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = isCompact ? 5 : 6;
      ctx.stroke();

      // Violet/Crimson Canary arc overlay
      if (canarySweep > 0.02) {
        ctx.beginPath();
        ctx.arc(valveX, valveY, valveR - 2, startAngle, startAngle + canarySweep);
        ctx.strokeStyle = isDegraded ? '#EF4444' : '#8B5CF6';
        ctx.lineWidth = isCompact ? 5 : 6;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      // Rotating deflector vane needle inside valve
      const vaneAngle = ((50 - visualRollout) / 50) * 0.58; // +rad points down to stable, -rad points up to canary
      ctx.beginPath();
      ctx.moveTo(valveX - 11, valveY);
      ctx.lineTo(valveX + Math.cos(vaneAngle) * (valveR - 11), valveY + Math.sin(vaneAngle) * (valveR - 11));
      ctx.strokeStyle = isTripped ? '#F87171' : '#E2E8F0';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Inner dark hub
      ctx.beginPath();
      ctx.arc(valveX, valveY, valveR - 11, 0, Math.PI * 2);
      ctx.fillStyle = isTripped ? '#2B0C14' : '#0F172A';
      ctx.fill();

      // Valve percentage readout
      ctx.fillStyle = isTripped ? '#FCA5A5' : '#F8FAFC';
      ctx.font = `700 ${isCompact ? 12 : 14}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(visualRollout)}%`, valveX, valveY - 3);

      ctx.fillStyle = isTripped ? '#F87171' : '#94A3B8';
      ctx.font = `600 ${isCompact ? 7.5 : 8.5}px "JetBrains Mono", monospace`;
      ctx.fillText(isTripped ? 'LOCKED' : 'CANARY', valveX, valveY + 10);

      // Valve caption below ring
      ctx.fillStyle = '#94A3B8';
      ctx.font = `600 ${isCompact ? 8.5 : 9.5}px "JetBrains Mono", monospace`;
      ctx.fillText('TRAFFIC SPLITTER', valveX, valveY + valveR + 16);
      ctx.restore();

      // 6. Left Node — GLOBAL EDGE INGRESS Card
      ctx.save();
      drawRoundedRectPath(ctx, ingressX, ingressY, ingressCardW, ingressCardH, 10);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // Pulsing ingress dot
      const pulseR = 3.5 + Math.sin(now * 0.006) * 1.1;
      ctx.beginPath();
      ctx.arc(ingressX + 12, ingressY + 15, pulseR, 0, Math.PI * 2);
      ctx.fillStyle = '#38BDF8';
      ctx.fill();

      ctx.fillStyle = '#7DD3FC';
      ctx.font = `700 ${isCompact ? 8 : 9.5}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(isCompact ? 'EDGE INGRESS' : 'GLOBAL EDGE INGRESS', ingressX + 21, ingressY + 15);

      ctx.fillStyle = '#F8FAFC';
      ctx.font = `700 ${isCompact ? 13 : 16}px "JetBrains Mono", monospace`;
      ctx.fillText(`${st.rps.toLocaleString()} RPS`, ingressX + 11, ingressY + (isCompact ? 36 : 39));

      ctx.fillStyle = '#94A3B8';
      ctx.font = `500 ${isCompact ? 7.5 : 9.5}px "JetBrains Mono", monospace`;
      ctx.fillText(
        isCompact ? 'edge-router' : st.serviceName,
        ingressX + 11,
        ingressY + (isCompact ? 51 : 57)
      );
      ctx.restore();

      // 7. Upper-Right Node — CANARY CLUSTER v2.5 Card (+ Crimson Shockwave on 500 Spike!)
      const canaryCardY = canaryCenterY - clusterCardH / 2;
      if (isTripped || isDegraded) {
        ctx.save();
        const waveR = 32 + shockwavePhase * 48;
        ctx.beginPath();
        ctx.arc(clusterX + clusterCardW / 2, canaryCenterY, waveR, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(239, 68, 68, ${(1 - shockwavePhase) * 0.6})`;
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      drawRoundedRectPath(ctx, clusterX, canaryCardY, clusterCardW, clusterCardH, 10);
      ctx.fillStyle = isTripped
        ? 'rgba(42, 12, 20, 0.94)'
        : isDegraded
          ? 'rgba(55, 16, 20, 0.94)'
          : 'rgba(20, 18, 42, 0.92)';
      ctx.fill();
      ctx.strokeStyle =
        isTripped || isDegraded ? 'rgba(248, 113, 113, 0.85)' : 'rgba(139, 92, 246, 0.65)';
      ctx.lineWidth = isTripped || isDegraded ? 1.8 : 1.25;
      ctx.stroke();

      ctx.fillStyle = isTripped || isDegraded ? '#FCA5A5' : '#C4B5FD';
      ctx.font = `700 ${isCompact ? 8 : 9.5}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        isCompact ? `CANARY ${st.canaryVersion.slice(0, 4)}` : `CANARY CLUSTER ${st.canaryVersion}`,
        clusterX + 10,
        canaryCardY + 15
      );

      ctx.fillStyle = '#F8FAFC';
      ctx.font = `700 ${isCompact ? 10.5 : 14.5}px "JetBrains Mono", monospace`;
      ctx.fillText(
        isTripped
          ? '0 RPS · SEALED'
          : isCompact
            ? `${st.canaryRps.toLocaleString()} RPS · ${st.rolloutPct}%`
            : `${st.canaryRps.toLocaleString()} RPS (${st.rolloutPct}%)`,
        clusterX + 9,
        canaryCardY + (isCompact ? 34 : 38)
      );

      ctx.fillStyle = st.canaryErrorPct >= st.autoRollbackThresholdPct ? '#F87171' : '#A78BFA';
      ctx.font = `600 ${isCompact ? 7.8 : 10}px "JetBrains Mono", monospace`;
      ctx.fillText(
        `5xx ${st.canaryErrorPct.toFixed(2)}% · p99 ${st.canaryP99Ms}ms`,
        clusterX + 9,
        canaryCardY + (isCompact ? 53 : 60)
      );
      ctx.restore();

      // 8. Lower-Right Node — STABLE CLUSTER v2.4 Card
      const stableCardY = stableCenterY - clusterCardH / 2;
      ctx.save();
      drawRoundedRectPath(ctx, clusterX, stableCardY, clusterCardW, clusterCardH, 10);
      ctx.fillStyle = 'rgba(10, 28, 28, 0.92)';
      ctx.fill();
      ctx.strokeStyle = isTripped ? 'rgba(52, 211, 153, 0.92)' : 'rgba(16, 185, 129, 0.60)';
      ctx.lineWidth = isTripped ? 1.8 : 1.25;
      ctx.stroke();

      ctx.fillStyle = '#6EE7B7';
      ctx.font = `700 ${isCompact ? 8 : 9.5}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        isCompact ? `STABLE ${st.stableVersion.slice(0, 4)}` : `STABLE CLUSTER ${st.stableVersion}`,
        clusterX + 10,
        stableCardY + 15
      );

      ctx.fillStyle = '#F8FAFC';
      ctx.font = `700 ${isCompact ? 10.5 : 14.5}px "JetBrains Mono", monospace`;
      const stablePct = isTripped ? 100 : 100 - st.rolloutPct;
      ctx.fillText(
        isCompact
          ? `${st.stableRps.toLocaleString()} RPS · ${stablePct}%`
          : `${st.stableRps.toLocaleString()} RPS (${stablePct}%)`,
        clusterX + 9,
        stableCardY + (isCompact ? 34 : 38)
      );

      ctx.fillStyle = '#34D399';
      ctx.font = `600 ${isCompact ? 7.8 : 10}px "JetBrains Mono", monospace`;
      ctx.fillText(
        `5xx ${st.stableErrorPct.toFixed(2)}% · p99 ${st.stableP99Ms}ms`,
        clusterX + 9,
        stableCardY + (isCompact ? 53 : 60)
      );
      ctx.restore();

      // 9. Embedded Live Canary 5xx Error Telemetry Sparkline HUD (Bottom-Left on Desktop)
      if (!isCompact) {
        const hudX = 22;
        const hudY = H - 68;
        const hudW = 196;
        const hudH = 54;
        const sparkData = buildCanaryErrorSparkline(st, 32);

        ctx.save();
        drawRoundedRectPath(ctx, hudX, hudY, hudW, hudH, 8);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.fill();
        ctx.strokeStyle = isTripped ? 'rgba(248, 113, 113, 0.45)' : 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = isTripped ? '#FCA5A5' : '#94A3B8';
        ctx.font = '600 8.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('CANARY 5xx vs 2.5% SLA', hudX + 8, hudY + 6);

        ctx.fillStyle = isTripped ? '#F87171' : '#34D399';
        ctx.textAlign = 'right';
        ctx.fillText(`${st.canaryErrorPct.toFixed(2)}%`, hudX + hudW - 8, hudY + 6);

        // Plot box
        const pL = hudX + 8;
        const pT = hudY + 19;
        const pW = hudW - 16;
        const pH = hudH - 26;
        const maxVal = Math.max(4.0, ...sparkData, st.autoRollbackThresholdPct + 1);

        // Dashed red 2.5% auto-rollback threshold line
        const threshY = pT + pH - (st.autoRollbackThresholdPct / maxVal) * pH;
        ctx.beginPath();
        ctx.setLineDash([3, 3]);
        ctx.moveTo(pL, threshY);
        ctx.lineTo(pL + pW, threshY);
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.72)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);

        // Sparkline path
        ctx.beginPath();
        sparkData.forEach((v, idx) => {
          const sx = pL + (idx / (sparkData.length - 1)) * pW;
          const sy = pT + pH - (v / maxVal) * pH;
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.strokeStyle = isTripped || isDegraded ? '#F87171' : '#8B5CF6';
        ctx.lineWidth = 1.75;
        ctx.stroke();
        ctx.restore();
      }

      if (advanceClock) {
        const sample = fpsTracker.sample(now);
        if (sample) {
          setFpsPill(sample.label);
        }
      }
    };

    const drawFrame = (now: number) => {
      if (!shouldRunRafLoop(isDocHidden, isCanvasVisible, pausedRef.current)) {
        rafId = 0;
        return;
      }
      paintFrame(now, true);
      rafId = window.requestAnimationFrame(drawFrame);
    };

    const syncPipeLoop = () => {
      if (shouldRunRafLoop(isDocHidden, isCanvasVisible, pausedRef.current)) {
        if (!rafId) {
          lastTs = 0;
          fpsTracker.reset();
          rafId = window.requestAnimationFrame(drawFrame);
        }
      } else {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        lastTs = 0;
        fpsTracker.reset();
        paintFrame(performance.now(), false);
        setFpsPill(formatFpsTelemetry(0, 0, true));
      }
    };

    pipeSyncRef.current = syncPipeLoop;

    const onVisibilityChange = () => {
      isDocHidden = document.hidden;
      syncPipeLoop();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              isCanvasVisible = entries[0]?.isIntersecting ?? true;
              syncPipeLoop();
            },
            { threshold: 0.05 }
          )
        : null;
    io?.observe(canvas);

    paintFrame(performance.now(), false);
    syncPipeLoop();
    return () => {
      pipeSyncRef.current = null;
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      io?.disconnect();
      reducedMotionQuery?.removeEventListener?.('change', onReducedMotionChange);
    };
  }, [canvasDims.w, canvasDims.h]);

  // ============================================================================
  // INTERACTIVE DRAG-AND-WIRE GANTT CPM POINTER LIFECYCLE
  // ============================================================================

  const dragPreviewRef = useRef<GanttDragPreview | null>(null);
  dragPreviewRef.current = dragPreview;

  const commitTaskShift = useCallback(
    (taskId: string, deltaDays: number) => {
      setCycleNotice(null);
      const res = dragTaskShift(tasks, taskId, deltaDays, authContext);
      if (!res.ok) {
        if (res.httpStatus === 403 && res.policy) {
          setInlineRbacNotice(res.message);
          onRbacDenied(res.policy, `gantt:${res.shiftedTaskKey}:shift`);
        }
        return;
      }
      if (!res.changed) return;

      setInlineRbacNotice(null);
      setRecentlyCascadedIds(res.cascadedTaskIds);
      setLastGanttBanner(res.message);
      onTasksChange(
        res.tasks,
        'warroom.gantt.task_shifted',
        res.shiftedTaskKey,
        res.message,
        `Shift ${res.shiftedTaskKey} -> D${res.newStart}`
      );
    },
    [authContext, onRbacDenied, onTasksChange, tasks]
  );

  const commitTaskResize = useCallback(
    (taskId: string, deltaDays: number) => {
      setCycleNotice(null);
      const res = resizeTaskDuration(tasks, taskId, deltaDays, authContext);
      if (!res.ok) {
        if (res.httpStatus === 403 && res.policy) {
          setInlineRbacNotice(res.message);
          onRbacDenied(res.policy, `gantt:${res.shiftedTaskKey}:resize`);
        }
        return;
      }
      if (!res.changed) return;

      setInlineRbacNotice(null);
      setRecentlyCascadedIds(res.cascadedTaskIds);
      setLastGanttBanner(res.message);
      onTasksChange(
        res.tasks,
        'warroom.gantt.task_resized',
        res.shiftedTaskKey,
        res.message,
        `Resize ${res.shiftedTaskKey}`
      );
    },
    [authContext, onRbacDenied, onTasksChange, tasks]
  );

  useEffect(() => {
    if (!dragPreview) return;
    const pxPerDay = Math.max(16, timelineWidth / totalGanttDays);

    const onMove = (e: PointerEvent) => {
      const curr = dragPreviewRef.current;
      if (!curr) return;
      const nextDelta = Math.round((e.clientX - curr.startX) / pxPerDay);
      if (nextDelta !== curr.deltaDays) {
        setDragPreview({ ...curr, deltaDays: nextDelta });
      }
    };

    const onUp = () => {
      const curr = dragPreviewRef.current;
      setDragPreview(null);
      if (!curr || curr.deltaDays === 0) return;
      if (curr.mode === 'shift') {
        commitTaskShift(curr.taskId, curr.deltaDays);
      } else {
        commitTaskResize(curr.taskId, curr.deltaDays);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [Boolean(dragPreview), commitTaskResize, commitTaskShift, timelineWidth, totalGanttDays]);

  const handleLinkTaskClick = useCallback(
    (taskId: string) => {
      setCycleNotice(null);
      if (!linkSourceId) {
        setLinkSourceId(taskId);
        return;
      }
      if (linkSourceId === taskId) {
        setLinkSourceId(null);
        return;
      }
      const res = toggleDependency(tasks, linkSourceId, taskId, authContext);
      setLinkSourceId(null);

      if (!res.ok) {
        if (res.httpStatus === 403 && res.policy) {
          setInlineRbacNotice(res.message);
          onRbacDenied(res.policy, `gantt:dep:${linkSourceId}->${taskId}`);
          return;
        }
        if (res.action === 'cycle_blocked') {
          setCycleNotice(res.message);
        }
        return;
      }

      setInlineRbacNotice(null);
      setLastGanttBanner(res.message);
      onTasksChange(
        res.tasks,
        res.action === 'added' ? 'warroom.gantt.dep_wired' : 'warroom.gantt.dep_removed',
        `${linkSourceId}->${taskId}`,
        res.message,
        res.action === 'added' ? 'Wire Gantt dependency' : 'Unwire Gantt dependency'
      );
    },
    [authContext, linkSourceId, onRbacDenied, onTasksChange, tasks]
  );

  const handleBarPointerDown = (
    e: React.PointerEvent,
    taskId: string,
    mode: 'shift' | 'resize'
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    if (linkMode) {
      e.preventDefault();
      handleLinkTaskClick(taskId);
      return;
    }

    e.preventDefault();
    if (!canMutate) {
      const deniedRes = dragTaskShift(tasks, taskId, 1, authContext);
      if (deniedRes.policy) {
        setInlineRbacNotice(deniedRes.message);
        onRbacDenied(deniedRes.policy, `gantt:${deniedRes.shiftedTaskKey}:${mode}`);
      }
      return;
    }

    const node = cpm.nodeMap[taskId];
    if (!node) return;

    setDragPreview({
      mode,
      taskId,
      startX: e.clientX,
      initialStart: node.earlyStart,
      initialDuration: node.durationDays,
      deltaDays: 0,
    });
  };

  const handleResetSchedule = useCallback(() => {
    setCycleNotice(null);
    if (!canMutate) {
      const deniedRes = dragTaskShift(tasks, tasks[0]?.id ?? 'schedule', 1, authContext);
      if (deniedRes.policy) {
        setInlineRbacNotice(deniedRes.message);
        onRbacDenied(deniedRes.policy, 'gantt:reset_schedule');
      }
      return;
    }
    const resetTasks = baselineTasks.map((item) => ({
      ...item,
      startOffsetDays: 0,
      dependencies: [...item.dependencies],
    }));
    setRecentlyCascadedIds([]);
    setLastGanttBanner(`Restored ${org.name} baseline CPM schedule (D${deliveryImpact.baselineFinishDay}).`);
    onTasksChange(
      resetTasks,
      'warroom.gantt.schedule_reset',
      org.prefix,
      `Reset ${org.name} War-Room Gantt schedule back to baseline DAG.`,
      'Reset War-Room CPM Schedule'
    );
  }, [authContext, baselineTasks, canMutate, deliveryImpact.baselineFinishDay, onRbacDenied, onTasksChange, org.name, org.prefix, tasks]);

  // ============================================================================
  // MULTIPLAYER TEAMMATE PRESENCE CHOREOGRAPHY (60FPS TRANSFORM LOOP)
  // ============================================================================

  const choreographyCtxRef = useRef({
    circuitState: canaryState.circuitState,
    rolloutPct: canaryState.rolloutPct,
    cpmSlipDays: deliveryImpact.cpmSlipDays,
    criticalLeadKey,
  });
  choreographyCtxRef.current = {
    circuitState: canaryState.circuitState,
    rolloutPct: canaryState.rolloutPct,
    cpmSlipDays: deliveryImpact.cpmSlipDays,
    criticalLeadKey,
  };

  const remotePeersRef = useRef<readonly RemotePeerCursorInput[]>(remotePeers);
  remotePeersRef.current = remotePeers;

  useEffect(() => {
    // Initialize cursor metadata immediately so badges render on frame 1
    const initial = computeMultiplayerCursors(
      1.6,
      ghostsEnabled,
      choreographyCtxRef.current,
      remotePeersRef.current
    );
    setCursorMeta(initial);

    let rafId = 0;
    let lastTs = 0;
    let elapsedSec = 1.6;
    let lastBadgeSync = 0;
    let isDocHidden = typeof document !== 'undefined' ? document.hidden : false;
    let isHostVisible = true;
    const reducedMotionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let reducedMotion = reducedMotionQuery?.matches ?? false;
    const onReducedMotionChange = (ev: MediaQueryListEvent) => {
      reducedMotion = ev.matches;
      syncCursorLoop();
    };
    reducedMotionQuery?.addEventListener?.('change', onReducedMotionChange);

    const tick = (now: number) => {
      if (!shouldRunRafLoop(isDocHidden, isHostVisible, pausedRef.current || reducedMotion)) {
        rafId = 0;
        return;
      }
      const dt = lastTs === 0 ? 0 : Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      elapsedSec += dt;

      const computed = computeMultiplayerCursors(
        elapsedSec,
        ghostsEnabled,
        choreographyCtxRef.current,
        remotePeersRef.current
      );

      const host = stageContainerRef.current;
      if (host) {
        const w = host.clientWidth;
        const h = host.clientHeight;
        for (const cur of computed) {
          const el = cursorElsRef.current[cur.id];
          if (el) {
            const xPx = Math.round(cur.xNorm * w);
            const yPx = Math.round(cur.yNorm * h);
            el.style.transform = `translate3d(${xPx}px, ${yPx}px, 0)`;
          }
        }
      }

      if (now - lastBadgeSync > 700) {
        lastBadgeSync = now;
        setCursorMeta(computed);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const syncCursorLoop = () => {
      if (shouldRunRafLoop(isDocHidden, isHostVisible, pausedRef.current || reducedMotion)) {
        if (!rafId) {
          lastTs = 0;
          rafId = window.requestAnimationFrame(tick);
        }
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
        lastTs = 0;
      }
    };

    cursorSyncRef.current = syncCursorLoop;

    const onVisibilityChange = () => {
      isDocHidden = document.hidden;
      syncCursorLoop();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const hostEl = stageContainerRef.current;
    const io =
      typeof IntersectionObserver !== 'undefined' && hostEl
        ? new IntersectionObserver(
            (entries) => {
              isHostVisible = entries[0]?.isIntersecting ?? true;
              syncCursorLoop();
            },
            { threshold: 0.05 }
          )
        : null;
    if (hostEl) io?.observe(hostEl);

    syncCursorLoop();
    return () => {
      cursorSyncRef.current = null;
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      io?.disconnect();
      reducedMotionQuery?.removeEventListener?.('change', onReducedMotionChange);
    };
  }, [ghostsEnabled, remotePeers.length, canaryState.circuitState, deliveryImpact.cpmSlipDays]);

  useEffect(() => {
    pipeSyncRef.current?.();
    cursorSyncRef.current?.();
  }, [isPaused]);

  useEffect(() => {
    if (resetSignal > 0 && canMutate) {
      handleResetSchedule();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  const handleStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!onLocalCursorBroadcast || !stageContainerRef.current) return;
      const now = performance.now();
      if (now - lastCursorBroadcastRef.current < 120) return;
      lastCursorBroadcastRef.current = now;
      const rect = stageContainerRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const xNorm = Math.max(0.05, Math.min(0.92, (e.clientX - rect.left) / rect.width));
      const yNorm = Math.max(0.06, Math.min(0.92, (e.clientY - rect.top) / rect.height));
      onLocalCursorBroadcast(
        xNorm,
        yNorm,
        `${getRoleDisplayLabel(role)} · Live`
      );
    },
    [onLocalCursorBroadcast, role]
  );

  // ============================================================================
  // RENDER
  // ============================================================================

  const isTripped = canaryState.circuitState === 'OPEN_AUTO_ROLLED_BACK';
  const isDegraded = canaryState.circuitState === 'DEGRADED_WARN';
  const slaLineLeftPct = Math.min(98, (deliveryImpact.slaTargetDay / totalGanttDays) * 100);
  const ganttTotalH = Math.max(1, cpm.nodes.length) * GANTT_ROW_H;

  return (
    <div
      ref={stageContainerRef}
      onPointerMove={handleStagePointerMove}
      data-testid="warroom-live-stage"
      className="relative space-y-4 overflow-x-clip"
    >
      {/* ==================================================================== */}
      {/* FLOATING MULTIPLAYER TEAMMATE PRESENCE OVERLAY (GPU TRANSLATE3D)     */}
      {/* ==================================================================== */}
      <div
        aria-hidden="true"
        data-testid="multiplayer-cursors-layer"
        className="pointer-events-none absolute inset-0 z-20 overflow-hidden hidden sm:block"
      >
        {cursorMeta.map((cur) => (
          <div
            key={cur.id}
            data-testid={`mp-cursor-${cur.id}`}
            ref={(el) => {
              cursorElsRef.current[cur.id] = el;
            }}
            className="absolute top-0 left-0 will-change-transform transition-opacity duration-200"
            style={{
              transform: `translate3d(${Math.round(cur.xNorm * 960)}px, ${Math.round(cur.yNorm * 680)}px, 0)`,
            }}
          >
            {/* Figma-style crisp pointer arrow */}
            <svg
              width="18"
              height="18"
              viewBox="0 0 20 20"
              fill="none"
              className="drop-shadow-[0_2px_4px_rgba(2,6,23,0.45)]"
            >
              <path
                d="M3.2 2.4L16.6 8.3L10.8 10.4L8.5 16.4L3.2 2.4Z"
                fill={cur.color}
                stroke="#FFFFFF"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
            <div className="ml-3 -mt-1 flex flex-col items-start gap-0.5">
              <div
                className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold text-white whitespace-nowrap shadow-md flex items-center gap-1"
                style={{ backgroundColor: cur.color }}
              >
                <span>{cur.name}</span>
                <span className="opacity-80 font-normal">&middot; {cur.roleBadge}</span>
              </div>
              <div
                className="px-1.5 py-0.5 rounded text-[9.5px] font-mono font-medium whitespace-nowrap shadow-sm"
                style={{
                  backgroundColor: 'rgba(15, 23, 42, 0.88)',
                  color: '#E2E8F0',
                  border: `1px solid ${cur.color}66`,
                }}
              >
                {cur.actionBadge}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* ==================================================================== */}
      {/* TOP WAR-ROOM COMMAND HEADER                                          */}
      {/* ==================================================================== */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-mono font-semibold uppercase tracking-wide"
              style={{
                backgroundColor: isTripped ? 'var(--danger-bg)' : 'var(--emerald-bg)',
                color: isTripped ? 'var(--danger-fg)' : 'var(--emerald-fg)',
                border: `1px solid ${isTripped ? 'var(--danger-border)' : 'var(--emerald-border)'}`,
              }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full animate-pulse"
                style={{ backgroundColor: isTripped ? 'var(--danger-fg)' : 'var(--emerald-fg)' }}
              />
              {isTripped ? 'CIRCUIT TRIPPED' : 'WAR-ROOM LIVE'}
            </span>
            <h1 className="text-lg sm:text-xl font-semibold tracking-tight truncate">
              {t.warroom.title}
            </h1>
            <span
              className="text-[10.5px] font-mono font-semibold px-1.5 py-0.5 rounded"
              style={{
                backgroundColor: 'var(--brand-tint)',
                color: 'var(--brand-primary)',
                border: '1px solid var(--brand-border)',
              }}
            >
              v5.0
            </span>
            <span
              data-testid="warroom-fps-pill"
              aria-live="off"
              className="inline-flex items-center gap-1.5 text-[10.5px] font-mono font-semibold tabular-nums px-2 py-0.5 rounded-full"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--ink-secondary)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor: isPaused ? 'var(--amber-fg)' : 'var(--emerald-fg)',
                }}
              />
              <span ref={fpsPillRef}>60 FPS · 16.7ms</span>
            </span>
            <button
              type="button"
              data-testid="warroom-play-pause-btn"
              onClick={handleTogglePause}
              title={isPaused ? 'Resume Pipe (Space)' : 'Pause Pipe (Space)'}
              className="inline-flex items-center gap-1 text-[10.5px] font-mono font-semibold px-2 py-0.5 rounded-md cursor-pointer transition-colors"
              style={{
                backgroundColor: isPaused ? 'var(--amber-bg)' : 'var(--bg-subtle)',
                color: isPaused ? 'var(--amber-fg)' : 'var(--ink-secondary)',
                border: `1px solid ${isPaused ? 'var(--amber-border)' : 'var(--border-hairline)'}`,
              }}
            >
              {isPaused ? 'RESUME' : 'PAUSE'}
            </button>
          </div>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
            {t.warroom.subtitle}
          </p>
        </div>

        {/* Right Command Actions: Multiplayer Ghosts Toggle + Undo/Redo + Quick Module Pivots */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="toggle-multiplayer-ghosts"
            onClick={() => setGhostsEnabled((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer"
            style={{
              backgroundColor: ghostsEnabled ? 'var(--brand-tint)' : 'var(--bg-subtle)',
              color: ghostsEnabled ? 'var(--brand-primary)' : 'var(--ink-muted)',
              border: `1px solid ${ghostsEnabled ? 'var(--brand-border)' : 'var(--border-hairline)'}`,
            }}
          >
            <div className="flex -space-x-1.5 mr-0.5">
              <span className="w-4 h-4 rounded-full bg-violet-600 text-white text-[9px] font-bold flex items-center justify-center ring-1 ring-white">
                S
              </span>
              <span className="w-4 h-4 rounded-full bg-cyan-600 text-white text-[9px] font-bold flex items-center justify-center ring-1 ring-white">
                M
              </span>
            </div>
            <UsersPresenceIcon className="w-3.5 h-3.5" />
            <span>{ghostsEnabled ? 'Ghosts ON' : 'Ghosts OFF'}</span>
            {syncPeerCount > 0 && (
              <span className="font-mono text-[10px] px-1 rounded bg-emerald-600 text-white">
                +{syncPeerCount}
              </span>
            )}
          </button>

          {/* Undo / Redo Synced with Sprint History */}
          <div
            className="inline-flex items-center rounded-lg p-0.5 gap-0.5"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <button
              type="button"
              data-testid="warroom-btn-undo"
              onClick={onUndo}
              disabled={canMutate && !canUndoHistory}
              title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Undo (Ctrl+Z)'}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium cursor-pointer disabled:opacity-40"
              style={{ color: 'var(--ink-primary)' }}
            >
              <UndoIcon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Undo</span>
            </button>
            <button
              type="button"
              data-testid="warroom-btn-redo"
              onClick={onRedo}
              disabled={canMutate && !canRedoHistory}
              title={redoLabel ? `Redo: ${redoLabel} (Ctrl+Shift+Z)` : 'Redo (Ctrl+Shift+Z)'}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium cursor-pointer disabled:opacity-40"
              style={{ color: 'var(--ink-primary)' }}
            >
              <RedoIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Fast Pivot Chips to Preserved Enterprise Modules */}
          <div className="hidden xl:inline-flex items-center gap-1">
            {(
              [
                ['sprint', 'Kanban'],
                ['flags', 'Flags & A/B'],
                ['billing', 'Billing'],
              ] as [ModuleId, string][]
            ).map(([modId, label]) => (
              <button
                key={modId}
                type="button"
                onClick={() => onNavigateModule(modId)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--ink-secondary)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* LIVE 4-KPI TELEMETRY RIBBON                                          */}
      {/* ==================================================================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="surface-card rounded-xl p-3">
          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            <span>Edge Ingress &amp; Split</span>
            <span className="font-mono uppercase">{org.prefix}</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-lg font-semibold font-mono tabular-nums">
              {canaryState.rps.toLocaleString()}
            </span>
            <span className="text-[11px] font-mono" style={{ color: 'var(--ink-muted)' }}>
              RPS
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-mono tabular-nums">
            <span style={{ color: 'var(--emerald-fg)' }}>{100 - canaryState.rolloutPct}% Stable</span>
            <span style={{ color: 'var(--ink-muted)' }}>/</span>
            <span
              data-testid="kpi-canary-pct"
              style={{ color: isTripped ? 'var(--danger-fg)' : 'var(--brand-primary)' }}
            >
              {canaryState.rolloutPct}% Canary
            </span>
          </div>
        </div>

        <div className="surface-card rounded-xl p-3">
          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            <span>Circuit Breaker &amp; 5xx</span>
            <span className="font-mono">SLA {canaryState.autoRollbackThresholdPct}%</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span
              data-testid="kpi-canary-error-pct"
              className="text-lg font-semibold font-mono tabular-nums"
              style={{
                color:
                  isTripped || isDegraded ? 'var(--danger-fg)' : 'var(--emerald-fg)',
              }}
            >
              {canaryState.canaryErrorPct.toFixed(2)}%
            </span>
            <span
              data-testid="kpi-circuit-state"
              className="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold uppercase"
              style={{
                backgroundColor: isTripped
                  ? 'var(--danger-bg)'
                  : isDegraded
                    ? 'var(--amber-bg)'
                    : 'var(--emerald-bg)',
                color: isTripped
                  ? 'var(--danger-fg)'
                  : isDegraded
                    ? 'var(--amber-fg)'
                    : 'var(--emerald-fg)',
              }}
            >
              {isTripped ? 'OPEN · 0%' : isDegraded ? 'TRIPPING' : 'CLOSED'}
            </span>
          </div>
          <div className="mt-1.5 text-[11px] font-mono tabular-nums" style={{ color: 'var(--ink-muted)' }}>
            Canary p99: {canaryState.canaryP99Ms}ms &middot; Rollbacks: {canaryState.rollbackCount}
          </div>
        </div>

        <div className="surface-card rounded-xl p-3">
          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            <span>CPM Sprint Finish</span>
            <span className="font-mono">SLA D{deliveryImpact.slaTargetDay}</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              data-testid="warroom-cpm-finish"
              className="text-lg font-semibold font-mono tabular-nums"
              style={{
                color: deliveryImpact.cpmSlipDays > 0 ? 'var(--danger-fg)' : 'var(--ink-primary)',
              }}
            >
              Day {cpm.projectDurationDays}
            </span>
            {deliveryImpact.cpmSlipDays !== 0 && (
              <span
                data-testid="warroom-cpm-slip-badge"
                className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor:
                    deliveryImpact.cpmSlipDays > 0 ? 'var(--danger-bg)' : 'var(--emerald-bg)',
                  color:
                    deliveryImpact.cpmSlipDays > 0 ? 'var(--danger-fg)' : 'var(--emerald-fg)',
                }}
              >
                {deliveryImpact.cpmSlipDays > 0 ? `+${deliveryImpact.cpmSlipDays}d` : `${deliveryImpact.cpmSlipDays}d`}
              </span>
            )}
          </div>
          <div className="mt-1.5 text-[11px] font-mono tabular-nums" style={{ color: 'var(--ink-muted)' }}>
            {cpm.criticalTaskCount}/{cpm.nodes.length} critical &middot; avg float {cpm.averageSlackDays}d
          </div>
        </div>

        <div className="surface-card rounded-xl p-3">
          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            <span>Monte Carlo P85 (500x)</span>
            <span
              data-testid="warroom-ontime-pct"
              className="font-mono font-semibold"
              style={{
                color:
                  deliveryImpact.riskLevel === 'critical'
                    ? 'var(--danger-fg)'
                    : deliveryImpact.riskLevel === 'elevated'
                      ? 'var(--amber-fg)'
                      : 'var(--emerald-fg)',
              }}
            >
              {deliveryImpact.onTimeProbabilityPct.toFixed(1)}% SLA
            </span>
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              data-testid="warroom-mc-p85-date"
              className="text-base sm:text-lg font-semibold font-mono tabular-nums truncate"
            >
              {deliveryImpact.forecast.p85.projectedDateLabel}
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <div
              className="flex-1 h-1.5 rounded-full overflow-hidden"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.max(4, Math.min(100, deliveryImpact.onTimeProbabilityPct))}%`,
                  backgroundColor:
                    deliveryImpact.riskLevel === 'critical'
                      ? 'var(--danger-fg)'
                      : deliveryImpact.riskLevel === 'elevated'
                        ? 'var(--amber-fg)'
                        : 'var(--emerald-fg)',
                }}
              />
            </div>
            <span
              data-testid="warroom-mc-p85-days"
              className="text-[10.5px] font-mono tabular-nums shrink-0"
              style={{
                color: deliveryImpact.p85DeltaDays > 0 ? 'var(--danger-fg)' : 'var(--ink-muted)',
              }}
            >
              {deliveryImpact.forecast.p85.days}d
              {deliveryImpact.p85DeltaDays !== 0
                ? ` (${deliveryImpact.p85DeltaDays > 0 ? '+' : ''}${deliveryImpact.p85DeltaDays}d)`
                : ''}
            </span>
          </div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* INLINE RBAC 403 POLICY GUARD BANNER (HIGH-SIGNAL FOR VIEWER TESTS)   */}
      {/* ==================================================================== */}
      {inlineRbacNotice && (
        <div
          data-testid="warroom-rbac-403-banner"
          role="alert"
          className="rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs font-medium shadow-sm"
          style={{
            backgroundColor: 'var(--danger-bg)',
            color: 'var(--danger-fg)',
            border: '1.5px solid var(--danger-border)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <LockIcon className="w-4 h-4 shrink-0" />
            <div className="min-w-0">
              <span className="font-mono font-bold mr-2">403 RBAC DENIED</span>
              <span className="break-words">{inlineRbacNotice}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setInlineRbacNotice(null)}
            aria-label="Dismiss RBAC denial notice"
            className="p-1 cursor-pointer shrink-0"
          >
            <CloseIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* PANEL A: 60FPS HIDPI CANVAS CANARY ROLLOUT TRAFFIC PIPE              */}
      {/* ==================================================================== */}
      <section
        aria-label="Live Canary Rollout Traffic Pipe"
        className="surface-card rounded-2xl overflow-hidden shadow-sm"
      >
        {/* Panel A Header */}
        <div
          className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
          style={{ borderBottom: '1px solid var(--border-hairline)' }}
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <RadarPulseIcon className="w-4 h-4 shrink-0 text-indigo-500" />
            <h2 className="text-sm font-semibold tracking-tight">
              Canary Rollout Traffic Pipe &amp; Auto-Rollback Circuit Breaker
            </h2>
            <span
              className="text-[10.5px] font-mono px-2 py-0.5 rounded-full font-medium"
              style={{ backgroundColor: 'var(--emerald-bg)', color: 'var(--emerald-fg)' }}
            >
              {canaryState.stableVersion} Stable
            </span>
            <span
              className="text-[10.5px] font-mono px-2 py-0.5 rounded-full font-medium"
              style={{ backgroundColor: 'var(--brand-tint)', color: 'var(--brand-primary)' }}
            >
              {canaryState.canaryVersion} Canary
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!canMutate && (
              <span
                data-testid="warroom-viewer-lock-pill"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-mono font-semibold"
                style={{
                  backgroundColor: 'var(--amber-bg)',
                  color: 'var(--amber-fg)',
                  border: '1px solid var(--amber-border)',
                }}
              >
                <LockIcon className="w-3 h-3" />
                Viewer Read-Only (403)
              </span>
            )}
            <span
              data-testid="canary-circuit-banner-pill"
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-mono font-bold uppercase"
              style={{
                backgroundColor: isTripped
                  ? 'var(--danger-bg)'
                  : isDegraded
                    ? 'var(--amber-bg)'
                    : 'var(--emerald-bg)',
                color: isTripped
                  ? 'var(--danger-fg)'
                  : isDegraded
                    ? 'var(--amber-fg)'
                    : 'var(--emerald-fg)',
                border: `1px solid ${
                  isTripped
                    ? 'var(--danger-border)'
                    : isDegraded
                      ? 'var(--amber-border)'
                      : 'var(--emerald-border)'
                }`,
              }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full animate-pulse"
                style={{
                  backgroundColor: isTripped
                    ? 'var(--danger-fg)'
                    : isDegraded
                      ? 'var(--amber-fg)'
                      : 'var(--emerald-fg)',
                }}
              />
              {isTripped
                ? 'AUTO-ROLLBACK TRIGGERED · VALVE LOCKED 0%'
                : isDegraded
                  ? 'CANARY 500 SPIKE · TRIPPING BREAKER'
                  : 'CIRCUIT CLOSED · HEALTHY'}
            </span>
          </div>
        </div>

        {/* 60fps HiDPI Obsidian Canvas Stage */}
        <div
          ref={canvasWrapRef}
          className="relative w-full overflow-hidden"
          style={{ backgroundColor: '#070C18' }}
        >
          <canvas
            ref={canvasRef}
            data-testid="canary-traffic-canvas"
            style={{ width: `${canvasDims.w}px`, height: `${canvasDims.h}px` }}
            className="block w-full"
          />

          {/* Top-Center Tripped Alert Overlay inside Canvas (never obscures Valve or Clusters) */}
          {isTripped && (
            <div
              data-testid="auto-rollback-canvas-banner"
              className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 max-w-[92%] px-3 py-1 rounded-full flex items-center gap-2 text-[10.5px] sm:text-xs font-mono font-bold tracking-tight shadow-lg"
              style={{
                backgroundColor: 'rgba(127, 29, 29, 0.92)',
                color: '#FEE2E2',
                border: '1px solid rgba(248, 113, 113, 0.85)',
              }}
            >
              <AlertTriangleIcon className="w-3.5 h-3.5 shrink-0 text-red-300" />
              <span className="truncate">
                AUTO-ROLLBACK CIRCUIT BREAKER · VALVE LOCKED 0% (5xx {canaryState.canaryErrorPct.toFixed(1)}% &gt; {canaryState.autoRollbackThresholdPct}% SLA)
              </span>
            </div>
          )}
        </div>

        {/* Panel A Direct Controls Bar */}
        <div
          className="px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderTop: '1px solid var(--border-hairline)',
          }}
        >
          {/* Left: Canary Rollout Scrubber + Preset Chips */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-1 max-w-[360px]">
              <label
                htmlFor="warroom-canary-slider"
                className="text-xs font-semibold whitespace-nowrap shrink-0"
                style={{ color: 'var(--ink-primary)' }}
              >
                Canary Rollout
              </label>
              <input
                id="warroom-canary-slider"
                data-testid="canary-rollout-slider"
                type="range"
                min={0}
                max={100}
                step={1}
                value={canaryState.rolloutPct}
                onChange={(e) => handleSetRollout(Number(e.target.value))}
                className="flex-1 min-w-[100px] accent-violet-600 cursor-pointer"
              />
              <span
                data-testid="canary-rollout-value"
                className="w-12 text-right font-mono text-xs font-bold tabular-nums shrink-0"
                style={{ color: isTripped ? 'var(--danger-fg)' : 'var(--brand-primary)' }}
              >
                {canaryState.rolloutPct}%
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {ROLLOUT_PRESETS.map((pct) => {
                const selected = canaryState.rolloutPct === pct && !isTripped;
                return (
                  <button
                    key={pct}
                    type="button"
                    data-testid={`canary-preset-${pct}`}
                    onClick={() => handleSetRollout(pct)}
                    className="px-2 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors cursor-pointer"
                    style={{
                      backgroundColor: selected ? 'var(--brand-primary)' : 'var(--bg-surface)',
                      color: selected ? '#FFFFFF' : 'var(--ink-secondary)',
                      border: `1px solid ${selected ? 'var(--brand-primary)' : 'var(--border-hairline)'}`,
                    }}
                  >
                    {pct}%
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: INJECT CANARY 500 SPIKE + RESET HEALTHY */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="btn-inject-500-spike"
              onClick={handleInject500Spike}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer shadow-xs"
              style={{
                backgroundColor: canMutate ? '#DC2626' : 'rgba(220, 38, 38, 0.55)',
                color: '#FFFFFF',
                border: '1px solid #B91C1C',
              }}
            >
              {!canMutate ? (
                <LockIcon className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ZapAlertIcon className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>INJECT CANARY 500 SPIKE</span>
            </button>

            <button
              type="button"
              data-testid="btn-reset-canary-healthy"
              onClick={handleResetHealthy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              style={{
                backgroundColor: isTripped ? 'var(--emerald-bg)' : 'var(--bg-surface)',
                color: isTripped ? 'var(--emerald-fg)' : 'var(--ink-primary)',
                border: `1px solid ${isTripped ? 'var(--emerald-border)' : 'var(--border-strong)'}`,
              }}
            >
              {!canMutate ? (
                <LockIcon className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <RefreshIcon className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>RESET HEALTHY</span>
            </button>
          </div>
        </div>

        {/* Inline Pipe Notice (e.g. Valve Locked 409 hint) */}
        {inlinePipeNotice && (
          <div
            data-testid="canary-valve-locked-notice"
            className="px-4 py-2 text-xs font-medium flex items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--amber-bg)',
              color: 'var(--amber-fg)',
              borderTop: '1px solid var(--amber-border)',
            }}
          >
            <span>{inlinePipeNotice}</span>
            <button
              type="button"
              onClick={() => setInlinePipeNotice(null)}
              className="p-0.5 cursor-pointer"
              aria-label="Dismiss circuit lock hint"
            >
              <CloseIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* ==================================================================== */}
      {/* PANEL B: DIRECT-MANIPULATION INTERACTIVE GANTT CPM TIMELINE          */}
      {/* ==================================================================== */}
      <section
        aria-label="Interactive Drag-and-Wire Gantt Critical Path Graph"
        className="surface-card rounded-2xl overflow-hidden shadow-sm"
      >
        {/* Panel B Header */}
        <div
          className="px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5"
          style={{ borderBottom: '1px solid var(--border-hairline)' }}
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight">
                Direct-Manipulation Interactive Gantt CPM Graph
              </h2>
              <span
                className="text-[10.5px] font-mono px-2 py-0.5 rounded font-semibold"
                style={{
                  backgroundColor: 'var(--danger-bg)',
                  color: 'var(--danger-fg)',
                  border: '1px solid var(--danger-border)',
                }}
              >
                CRITICAL PATH: {criticalKeys.join(' -> ')}
              </span>
            </div>
            <p className="text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
              Drag any bar horizontally to cascade dependencies live, drag right edge to resize duration, or toggle + LINK DEP to wire DAG arrows.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="btn-toggle-link-mode"
              onClick={() => {
                setLinkMode((v) => !v);
                setLinkSourceId(null);
                setCycleNotice(null);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              style={{
                backgroundColor: linkMode ? 'var(--brand-primary)' : 'var(--bg-subtle)',
                color: linkMode ? '#FFFFFF' : 'var(--ink-primary)',
                border: `1px solid ${linkMode ? 'var(--brand-primary)' : 'var(--border-hairline)'}`,
              }}
            >
              <LinkChainIcon className="w-3.5 h-3.5" />
              <span>{linkMode ? 'LINKING DEP (ESC)' : '+ LINK DEP'}</span>
            </button>

            <button
              type="button"
              data-testid="btn-reset-gantt"
              onClick={handleResetSchedule}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--ink-secondary)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <RefreshIcon className="w-3.5 h-3.5" />
              <span>Reset DAG</span>
            </button>
          </div>
        </div>

        {/* Link-Mode Guidance or Cycle Blocked Alert */}
        {linkMode && (
          <div
            data-testid="gantt-link-mode-bar"
            className="px-4 py-2 text-xs font-medium flex flex-wrap items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--brand-tint)',
              color: 'var(--brand-primary)',
              borderBottom: '1px solid var(--brand-border)',
            }}
          >
            <span>
              {linkSourceId
                ? `Source locked: ${cpm.nodeMap[linkSourceId]?.key ?? linkSourceId} -> Now click a Target task bar to wire or remove dependency (circular links auto-blocked).`
                : 'Dependency Wire Mode Active: Click a Source task bar first, then click a Target task bar.'}
            </span>
            <button
              type="button"
              onClick={() => {
                setLinkMode(false);
                setLinkSourceId(null);
              }}
              className="font-mono text-[11px] underline cursor-pointer"
            >
              Exit Link Mode
            </button>
          </div>
        )}

        {cycleNotice && (
          <div
            data-testid="gantt-cycle-blocked-badge"
            className="px-4 py-2 text-xs font-semibold flex items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--danger-bg)',
              color: 'var(--danger-fg)',
              borderBottom: '1px solid var(--danger-border)',
            }}
          >
            <div className="flex items-center gap-2">
              <AlertTriangleIcon className="w-4 h-4 shrink-0" />
              <span>{cycleNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setCycleNotice(null)}
              className="p-0.5 cursor-pointer"
              aria-label="Dismiss cycle blocked notice"
            >
              <CloseIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {lastGanttBanner && !cycleNotice && (
          <div
            data-testid="gantt-cascade-status-bar"
            className="px-4 py-1.5 text-[11.5px] font-mono flex items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--ink-secondary)',
              borderBottom: '1px solid var(--border-hairline)',
            }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <CheckCircleIcon className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
              <span className="truncate">{lastGanttBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setLastGanttBanner(null)}
              className="p-0.5 cursor-pointer shrink-0"
              aria-label="Dismiss status"
            >
              <CloseIcon className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Interactive Timeline Table (internal horizontal scroll on narrow mobile -> 0px page overflow!) */}
        <div className="overflow-x-auto">
          <div className="min-w-[720px]">
            {/* Day Scale Header */}
            <div
              className="flex items-center text-[10.5px] font-mono"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderBottom: '1px solid var(--border-hairline)',
                color: 'var(--ink-muted)',
              }}
            >
              <div
                className="w-[248px] shrink-0 px-3.5 py-2 font-semibold uppercase tracking-wider"
                style={{ borderRight: '1px solid var(--border-hairline)' }}
              >
                Task &middot; Float &middot; Shift
              </div>
              <div className="flex-1 relative h-8">
                {Array.from({ length: totalGanttDays + 1 }, (_, d) => {
                  if (totalGanttDays > 20 && d % 2 !== 0 && d !== deliveryImpact.slaTargetDay) return null;
                  const leftPct = (d / totalGanttDays) * 100;
                  const isSla = d === deliveryImpact.slaTargetDay;
                  const isFirst = d === 0;
                  const isLast = d === totalGanttDays;
                  return (
                    <span
                      key={d}
                      className={`absolute top-1/2 -translate-y-1/2 tabular-nums whitespace-nowrap ${
                        isFirst
                          ? 'translate-x-1'
                          : isLast
                            ? '-translate-x-full pr-1.5'
                            : '-translate-x-1/2'
                      }`}
                      style={{
                        left: `${leftPct}%`,
                        color: isSla
                          ? deliveryImpact.cpmSlipDays > 0
                            ? 'var(--danger-fg)'
                            : 'var(--brand-primary)'
                          : 'var(--ink-muted)',
                        fontWeight: isSla ? 700 : 500,
                      }}
                    >
                      {isSla ? `SLA D${d}` : `D${d}`}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Rows + Live SVG Bezier Dependency Graph */}
            <div className="flex">
              {/* Left Task Rail */}
              <div
                className="w-[248px] shrink-0"
                style={{ borderRight: '1px solid var(--border-hairline)' }}
              >
                {cpm.nodes.map((node) => {
                  const isLinkSrc = linkSourceId === node.taskId;
                  const isCascaded = recentlyCascadedIds.includes(node.taskId);
                  return (
                    <div
                      key={node.taskId}
                      onClick={() => linkMode && handleLinkTaskClick(node.taskId)}
                      className={`px-3 flex items-center justify-between gap-2 transition-colors ${
                        linkMode ? 'cursor-pointer hover:bg-[var(--brand-tint)]' : ''
                      }`}
                      style={{
                        height: `${GANTT_ROW_H}px`,
                        borderBottom: '1px solid var(--border-hairline)',
                        backgroundColor: isLinkSrc
                          ? 'var(--brand-tint)'
                          : isCascaded
                            ? 'var(--amber-bg)'
                            : 'transparent',
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="font-mono text-[10.5px] font-bold px-1.5 py-0.5 rounded shrink-0"
                            style={{
                              backgroundColor: node.isCritical
                                ? 'var(--danger-bg)'
                                : 'var(--bg-subtle)',
                              color: node.isCritical
                                ? 'var(--danger-fg)'
                                : 'var(--ink-secondary)',
                              border: `1px solid ${
                                node.isCritical ? 'var(--danger-border)' : 'var(--border-hairline)'
                              }`,
                            }}
                          >
                            {node.key}
                          </span>
                          <span
                            className="text-[10px] font-mono tabular-nums truncate"
                            style={{
                              color: node.isCritical ? 'var(--danger-fg)' : 'var(--ink-muted)',
                            }}
                          >
                            {node.isCritical ? 'CRIT · 0d' : `Float ${node.slackDays}d`}
                          </span>
                        </div>
                        <div
                          className="text-[11.5px] font-medium truncate mt-0.5"
                          title={node.title}
                        >
                          {node.title}
                        </div>
                      </div>

                      {/* Accessible -1d / +1d Micro-Nudge Controls */}
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          data-testid={`gantt-nudge-minus-${node.taskId}`}
                          aria-label={`Shift ${node.key} earlier by 1 day`}
                          onClick={(e) => {
                            e.stopPropagation();
                            commitTaskShift(node.taskId, -1);
                          }}
                          className="w-6 h-6 rounded text-[10.5px] font-mono font-bold flex items-center justify-center cursor-pointer transition-colors"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--ink-primary)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          -1
                        </button>
                        <button
                          type="button"
                          data-testid={`gantt-nudge-plus-${node.taskId}`}
                          aria-label={`Shift ${node.key} later by 1 day`}
                          onClick={(e) => {
                            e.stopPropagation();
                            commitTaskShift(node.taskId, 1);
                          }}
                          className="w-6 h-6 rounded text-[10.5px] font-mono font-bold flex items-center justify-center cursor-pointer transition-colors"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--ink-primary)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          +1
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Right Direct-Manipulation Timeline Stage */}
              <div
                ref={ganttTimelineRef}
                className="flex-1 relative select-none"
                style={{ height: `${ganttTotalH}px` }}
              >
                {/* Vertical Day Gridlines */}
                {Array.from({ length: totalGanttDays + 1 }, (_, d) => (
                  <div
                    key={d}
                    className="pointer-events-none absolute top-0 bottom-0"
                    style={{
                      left: `${(d / totalGanttDays) * 100}%`,
                      borderLeft: '1px solid var(--border-hairline)',
                      opacity: 0.65,
                    }}
                  />
                ))}

                {/* SLA Target Vertical Reference Line */}
                <div
                  className="pointer-events-none absolute top-0 bottom-0 z-10"
                  style={{
                    left: `${slaLineLeftPct}%`,
                    borderLeft: `2px dashed ${
                      deliveryImpact.cpmSlipDays > 0 ? '#EF4444' : '#6366F1'
                    }`,
                  }}
                />

                {/* Row Separators */}
                {cpm.nodes.map((node, idx) => (
                  <div
                    key={`sep-${node.taskId}`}
                    className="pointer-events-none absolute left-0 right-0"
                    style={{
                      top: `${idx * GANTT_ROW_H}px`,
                      height: `${GANTT_ROW_H}px`,
                      borderBottom: '1px solid var(--border-hairline)',
                    }}
                  />
                ))}

                {/* Live Cubic Bezier SVG Dependency Connectors */}
                <svg
                  width={timelineWidth}
                  height={ganttTotalH}
                  viewBox={`0 0 ${timelineWidth} ${ganttTotalH}`}
                  className="pointer-events-none absolute inset-0 z-10 overflow-visible"
                  aria-hidden="true"
                >
                  <defs>
                    <marker
                      id="warroom-arrow-crit"
                      viewBox="0 0 10 10"
                      refX="8"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto"
                    >
                      <path d="M 0 1 L 10 5 L 0 9 z" fill="#EF4444" />
                    </marker>
                    <marker
                      id="warroom-arrow-norm"
                      viewBox="0 0 10 10"
                      refX="8"
                      refY="5"
                      markerWidth="5.5"
                      markerHeight="5.5"
                      orient="auto"
                    >
                      <path d="M 0 1 L 10 5 L 0 9 z" fill="#6366F1" />
                    </marker>
                  </defs>
                  {cpm.edges.map((edge) => {
                    const x1 = (edge.fromXDay / totalGanttDays) * timelineWidth;
                    const y1 = edge.fromRowIndex * GANTT_ROW_H + GANTT_ROW_H / 2;
                    const x2 = (edge.toXDay / totalGanttDays) * timelineWidth;
                    const y2 = edge.toRowIndex * GANTT_ROW_H + GANTT_ROW_H / 2;
                    const dx = Math.max(22, Math.abs(x2 - x1) * 0.45);
                    const path = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${(x2 - 3).toFixed(1)} ${y2.toFixed(1)}`;
                    return (
                      <path
                        key={edge.id}
                        d={path}
                        fill="none"
                        stroke={edge.isCriticalEdge ? '#EF4444' : '#6366F1'}
                        strokeWidth={edge.isCriticalEdge ? 2.2 : 1.5}
                        strokeOpacity={edge.isCriticalEdge ? 0.92 : 0.6}
                        strokeDasharray={edge.isCriticalEdge ? undefined : '4 3'}
                        markerEnd={
                          edge.isCriticalEdge
                            ? 'url(#warroom-arrow-crit)'
                            : 'url(#warroom-arrow-norm)'
                        }
                      />
                    );
                  })}
                </svg>

                {/* Direct-Manipulation Draggable Task Bars + Float Ghost Bars */}
                {cpm.nodes.map((node, rowIdx) => {
                  const leftPct = (node.earlyStart / totalGanttDays) * 100;
                  const widthPct = Math.max(4, (node.durationDays / totalGanttDays) * 100);
                  const floatWidthPct = (node.slackDays / totalGanttDays) * 100;
                  const isDragging = dragPreview?.taskId === node.taskId;
                  const isLinkSrc = linkSourceId === node.taskId;
                  const isCascaded = recentlyCascadedIds.includes(node.taskId);

                  const barBg = node.isCritical
                    ? 'linear-gradient(90deg, #DC2626 0%, #EF4444 100%)'
                    : node.status === 'done'
                      ? 'linear-gradient(90deg, #059669 0%, #10B981 100%)'
                      : 'linear-gradient(90deg, #4338CA 0%, #6366F1 100%)';

                  return (
                    <React.Fragment key={`bar-row-${node.taskId}`}>
                      {/* Float Slack Ghost Track (EF -> LF) */}
                      {node.slackDays > 0 && (
                        <div
                          className="pointer-events-none absolute rounded-r-md"
                          style={{
                            top: `${rowIdx * GANTT_ROW_H + 17}px`,
                            left: `${leftPct + widthPct}%`,
                            width: `${floatWidthPct}%`,
                            height: '20px',
                            border: '1px dashed var(--border-strong)',
                            borderLeft: 'none',
                            backgroundColor: 'rgba(148, 163, 184, 0.12)',
                          }}
                          title={`${node.key} has ${node.slackDays}d float slack (LF D${node.lateFinish})`}
                        />
                      )}

                      {/* Draggable Task Bar */}
                      <div
                        data-testid={`gantt-bar-${node.taskId}`}
                        data-early-start={node.earlyStart}
                        data-early-finish={node.earlyFinish}
                        data-critical={node.isCritical ? 'true' : 'false'}
                        onPointerDown={(e) => handleBarPointerDown(e, node.taskId, 'shift')}
                        style={{
                          top: `${rowIdx * GANTT_ROW_H + 10}px`,
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                          height: '34px',
                          background: barBg,
                          boxShadow: node.isCritical
                            ? '0 2px 12px rgba(239, 68, 68, 0.35)'
                            : '0 2px 8px rgba(79, 70, 229, 0.22)',
                          outline: isLinkSrc
                            ? '2.5px solid #F59E0B'
                            : isCascaded
                              ? '2px solid #FBBF24'
                              : isDragging
                                ? '2px solid #FFFFFF'
                                : 'none',
                        }}
                        className={`absolute z-20 rounded-lg px-2.5 flex items-center justify-between gap-1 text-white transition-shadow ${
                          linkMode
                            ? 'cursor-crosshair'
                            : isDragging
                              ? 'cursor-grabbing scale-[1.01]'
                              : 'cursor-grab'
                        }`}
                        title={`${node.key}: D${node.earlyStart} -> D${node.earlyFinish} (${node.durationDays}d) · ${
                          node.isCritical ? 'CRITICAL PATH (0d float)' : `${node.slackDays}d float`
                        }`}
                      >
                        <span className="font-mono text-[11px] font-bold truncate pointer-events-none">
                          {node.durationDays <= 2
                            ? node.key
                            : `${node.key} · D${node.earlyStart}–D${node.earlyFinish}`}
                        </span>
                        <span className="font-mono text-[10px] opacity-90 shrink-0 pointer-events-none hidden sm:inline">
                          {node.durationDays}d
                        </span>

                        {/* Right-edge duration resize handle */}
                        {!linkMode && (
                          <div
                            data-testid={`gantt-resize-${node.taskId}`}
                            onPointerDown={(e) => handleBarPointerDown(e, node.taskId, 'resize')}
                            title="Drag right edge to resize duration"
                            className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize rounded-r-lg hover:bg-white/25"
                          />
                        )}
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Live 500-Run Monte Carlo Delivery Impact Footer */}
        <div
          className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderTop: '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono tabular-nums">
            <div>
              <span style={{ color: 'var(--ink-muted)' }}>MC P50: </span>
              <span className="font-semibold">
                {deliveryImpact.forecast.p50.projectedDateLabel} ({deliveryImpact.forecast.p50.days}d)
              </span>
            </div>
            <div>
              <span style={{ color: 'var(--ink-muted)' }}>MC P85: </span>
              <span
                className="font-bold"
                style={{
                  color: deliveryImpact.p85DeltaDays > 0 ? 'var(--danger-fg)' : 'var(--brand-primary)',
                }}
              >
                {deliveryImpact.forecast.p85.projectedDateLabel} ({deliveryImpact.forecast.p85.days}d)
              </span>
            </div>
            <div>
              <span style={{ color: 'var(--ink-muted)' }}>MC P95: </span>
              <span className="font-semibold">
                {deliveryImpact.forecast.p95.projectedDateLabel} ({deliveryImpact.forecast.p95.days}d)
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px]">
            <span
              className="px-2 py-0.5 rounded font-semibold"
              style={{
                backgroundColor:
                  deliveryImpact.riskLevel === 'critical'
                    ? 'var(--danger-bg)'
                    : deliveryImpact.riskLevel === 'elevated'
                      ? 'var(--amber-bg)'
                      : 'var(--emerald-bg)',
                color:
                  deliveryImpact.riskLevel === 'critical'
                    ? 'var(--danger-fg)'
                    : deliveryImpact.riskLevel === 'elevated'
                      ? 'var(--amber-fg)'
                      : 'var(--emerald-fg)',
              }}
            >
              500-Run Mulberry32 &middot; On-Time {deliveryImpact.onTimeProbabilityPct.toFixed(1)}%
            </span>
          </div>
        </div>
      </section>
    </div>
  );
};

export default WarRoomLiveStage;
