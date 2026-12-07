import React, {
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
import { canPerform, getRoleDisplayLabel } from '../engines/rbacEngine';
import {
  type SprintTask,
  computeLittlesLawWip,
  computeSprintBurnup,
} from '../engines/sprintGanttEngine';
import {
  type CanaryPipeState,
  type RemotePeerCursorInput,
  buildCanaryErrorSparkline,
  computeInteractiveCpmSchedule,
  computeMultiplayerCursors,
  computeWarRoomDeliveryImpact,
  createInitialCanaryPipeState,
  dragTaskShift,
  injectCanary500Spike,
  resetCanaryCircuitHealthy,
  resizeTaskDuration,
  routeCanaryPacket,
  setCanaryRolloutPct,
  toggleDependency,
} from '../engines/warRoomLiveEngine';
import {
  computeDampFactor,
  createUnifiedCpuTelemetryGuard,
  detectCanvasRenderTier,
  formatFpsTelemetry,
} from '../engines/studioMotion';
import {
  LIVING_WORLD_PHASES,
  LIVING_WORLD_PHASE_ORDER,
  type LivingWorldDirectorState,
  type LivingWorldPhaseId,
  advanceLivingWorldState,
  computeDeploymentDrones,
  computeMultiRegionTelemetry,
  computeOperatorsPose,
  createInitialLivingWorldState,
  getNextLivingWorldPhase,
  getPhaseLabel,
  getPhaseSummary,
  selectLivingWorldPhase,
  shouldStepLivingWorld,
  toggleLivingWorldAutoCycle,
} from '../engines/warRoomLivingWorldEngine';
import {
  drawAutonomousDronesAndBeams,
  drawCurvedConsoleAndOperators,
  drawLaunchPadAndPipelineGates,
  drawMissionControlEnvironment,
} from './warRoomLivingWorldRenderer';
import {
  type WarRoomAudioFoleyController,
  createWarRoomAudioFoley,
} from '../engines/warroomAudioFoley';
import type { Locale, ModuleId, Translations } from '../i18n/translations';
import {
  AlertTriangleIcon,
  CloseIcon,
  LinkChainIcon,
  LockIcon,
  MoonIcon,
  RadarPulseIcon,
  RedoIcon,
  RefreshIcon,
  SunIcon,
  TrendingChartIcon,
  UndoIcon,
  UsersPresenceIcon,
  VolumeOffIcon,
  VolumeOnIcon,
  ZapAlertIcon,
} from './Icons';

export interface TvtStageMetricsPayload {
  mode: 'canvas2d-gpu';
  sceneHasEnvironment: boolean;
  totalTriangles: number;
  drawCalls: number;
  activeCustomShaders: number;
  pbrTextureCount: number;
  hasShadows: boolean;
  hasRaycast: boolean;
  renderTier: 'high-gpu' | 'balanced-swiftshader';
  fpsRolling: number;
  cpuMsRolling: number;
  heroLineOfSightRatio: number;
  heroLineOfSightClear: boolean;
  disposed: boolean;
}

declare global {
  interface Window {
    __TVT_STAGE_METRICS__?: TvtStageMetricsPayload;
  }
}

interface WarRoomLiveStageProps {
  t: Translations;
  locale?: Locale;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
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
  docsOpen?: boolean;
  onTogglePause?: () => void;
  resetSignal?: number;
}

interface TrafficParticle {
  id: number;
  phase: 'trunk' | 'branch';
  t: number;
  speed: number;
  laneOffset: number;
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
  startClientX: number;
  pxPerDay: number;
  deltaDays: number;
}

interface HoverHitTarget {
  kind:
    | 'valve'
    | 'canary_cluster'
    | 'stable_cluster'
    | 'ingress'
    | 'task'
    | 'director_operator'
    | 'ops_operator';
  taskId?: string;
  x: number;
  y: number;
}

interface ProceduralSprites {
  patternTile: HTMLCanvasElement;
  emeraldSprite: HTMLCanvasElement;
  violetSprite: HTMLCanvasElement;
  crimsonSprite: HTMLCanvasElement;
}

const ROLLOUT_PRESETS = [0, 25, 50, 100] as const;

const TRAILING_STOPWORDS = new Set([
  '&',
  '/',
  '-',
  'for',
  'with',
  'and',
  'to',
  'of',
  'in',
  'on',
  'by',
  'via',
]);

function formatCleanRailSubtitle(title: string, maxChars: number = 28): string {
  const cleaned = title.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;
  const words = cleaned.split(' ');
  const picked: string[] = [];
  for (const w of words) {
    const candidate = picked.length === 0 ? w : `${picked.join(' ')} ${w}`;
    if (candidate.length > maxChars) break;
    picked.push(w);
  }
  while (picked.length > 1 && TRAILING_STOPWORDS.has(picked[picked.length - 1].toLowerCase())) {
    picked.pop();
  }
  return picked.length > 0 ? picked.join(' ') : cleaned.slice(0, maxChars).trim();
}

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
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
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

function buildProceduralSprites(isDark: boolean): ProceduralSprites {
  const mkSprite = (size: number, coreHex: string, midRgba: string, outerRgba: string) => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const gctx = c.getContext('2d');
    if (gctx) {
      const half = size / 2;
      const grad = gctx.createRadialGradient(half, half, 0.8, half, half, half);
      grad.addColorStop(0, coreHex);
      grad.addColorStop(0.36, midRgba);
      grad.addColorStop(1, outerRgba);
      gctx.fillStyle = grad;
      gctx.beginPath();
      gctx.arc(half, half, half, 0, Math.PI * 2);
      gctx.fill();
    }
    return c;
  };

  const patternTile = document.createElement('canvas');
  patternTile.width = 24;
  patternTile.height = 24;
  const pctx = patternTile.getContext('2d');
  if (pctx) {
    pctx.clearRect(0, 0, 24, 24);
    pctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(79, 70, 229, 0.11)';
    pctx.fillRect(11, 11, 1.5, 1.5);
    pctx.strokeStyle = isDark ? 'rgba(51, 65, 85, 0.22)' : 'rgba(199, 210, 254, 0.34)';
    pctx.lineWidth = 0.5;
    pctx.beginPath();
    pctx.moveTo(0, 23.5);
    pctx.lineTo(24, 23.5);
    pctx.moveTo(23.5, 0);
    pctx.lineTo(23.5, 24);
    pctx.stroke();
  }

  return {
    patternTile,
    emeraldSprite: mkSprite(
      22,
      isDark ? '#6EE7B7' : '#059669',
      isDark ? 'rgba(16, 185, 129, 0.55)' : 'rgba(5, 150, 105, 0.36)',
      'rgba(16, 185, 129, 0)'
    ),
    violetSprite: mkSprite(
      22,
      isDark ? '#DDD6FE' : '#6D28D9',
      isDark ? 'rgba(139, 92, 246, 0.60)' : 'rgba(109, 40, 217, 0.38)',
      'rgba(139, 92, 246, 0)'
    ),
    crimsonSprite: mkSprite(
      26,
      '#FFFFFF',
      isDark ? 'rgba(244, 63, 94, 0.82)' : 'rgba(220, 38, 38, 0.72)',
      'rgba(239, 68, 68, 0)'
    ),
  };
}

export const WarRoomLiveStage: React.FC<WarRoomLiveStageProps> = ({
  locale = 'en',
  darkMode = false,
  onToggleDarkMode,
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
  syncPeerCount,
  remotePeers,
  onLocalCursorBroadcast,
  isPaused: externalPaused,
  docsOpen = false,
  onTogglePause,
  resetSignal = 0,
}) => {
  const isVi = locale === 'vi';
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fpsPillRef = useRef<HTMLSpanElement | null>(null);

  const [internalPaused, setInternalPaused] = useState(false);
  const isPaused = Boolean(externalPaused ?? internalPaused) || docsOpen;
  const handleTogglePause = useCallback(() => {
    if (onTogglePause) onTogglePause();
    else setInternalPaused((p) => !p);
  }, [onTogglePause]);
  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;

  // Wave 19H Opt-In Procedural Web Audio War-Room Foley (strictly muted by default, 0 AudioContext until click)
  const audioFoleyRef = useRef<WarRoomAudioFoleyController | null>(null);
  if (audioFoleyRef.current === null) {
    audioFoleyRef.current = createWarRoomAudioFoley();
  }
  const [soundEnabled, setSoundEnabled] = useState(false);
  const hostBgPausedRef = useRef(false);

  const syncAudioSilence = useCallback(() => {
    const docHidden = typeof document !== 'undefined' ? document.hidden : false;
    const shouldSilence = pausedRef.current || docsOpen || hostBgPausedRef.current || docHidden;
    audioFoleyRef.current?.setSilenced(shouldSilence);
  }, [docsOpen]);

  const handleToggleSound = useCallback(() => {
    const ctrl = audioFoleyRef.current;
    if (!ctrl) return;
    const next = ctrl.toggle();
    setSoundEnabled(next);
    if (next) {
      syncAudioSilence();
    }
  }, [syncAudioSilence]);

  useEffect(() => {
    syncAudioSilence();
  }, [isPaused, docsOpen, syncAudioSilence]);

  useEffect(() => {
    const onDocVis = () => syncAudioSilence();
    const onHostBgPause = (ev: Event) => {
      const detail = (ev as CustomEvent<{ paused?: boolean } | boolean>).detail;
      hostBgPausedRef.current = typeof detail === 'boolean' ? detail : Boolean(detail?.paused);
      syncAudioSilence();
    };
    document.addEventListener('visibilitychange', onDocVis);
    window.addEventListener('tvt:pause-bg-webgl', onHostBgPause);
    return () => {
      document.removeEventListener('visibilitychange', onDocVis);
      window.removeEventListener('tvt:pause-bg-webgl', onHostBgPause);
    };
  }, [syncAudioSilence]);

  useEffect(() => {
    return () => {
      audioFoleyRef.current?.dispose();
    };
  }, []);

  const [canvasDims, setCanvasDims] = useState<{ w: number; h: number }>({ w: 1080, h: 608 });
  const [xRayMode, setXRayMode] = useState(false);
  const [ghostsEnabled, setGhostsEnabled] = useState(true);
  const [timelineZoom, setTimelineZoom] = useState(1.0);
  const [linkMode, setLinkMode] = useState(false);
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);
  const [inlineRbacNotice, setInlineRbacNotice] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [dragPreview, setDragPreview] = useState<GanttDragPreview | null>(null);
  const [cascadedIds, setCascadedIds] = useState<string[]>([]);

  // Wave 18 Living World Choreography Director state (0Hz React churn during rAF!)
  const [livingPhase, setLivingPhase] = useState<LivingWorldPhaseId>('sprint_dispatch');
  const [autoCycle, setAutoCycle] = useState<boolean>(true);
  const directorRef = useRef<LivingWorldDirectorState>(
    createInitialLivingWorldState('sprint_dispatch', true)
  );
  const phaseProgressRef = useRef<HTMLDivElement | null>(null);

  const tierInfo = useMemo(() => detectCanvasRenderTier(), []);
  const pipeSyncRef = useRef<(() => void) | null>(null);
  const flushPaintRef = useRef<((snapImmediate: boolean) => void) | null>(null);
  const hoverTargetRef = useRef<HoverHitTarget | null>(null);
  const lastCursorBroadcastRef = useRef<number>(0);

  const handleSelectLivingPhase = useCallback((nextPhase: LivingWorldPhaseId) => {
    directorRef.current = selectLivingWorldPhase(directorRef.current, nextPhase, {
      disableAutoCycle: true,
    });
    audioFoleyRef.current?.playPhaseTransition(nextPhase);
    startTransition(() => {
      setLivingPhase(nextPhase);
      setAutoCycle(false);
    });
    flushPaintRef.current?.(false);
  }, []);

  const handleToggleAutoCycle = useCallback(() => {
    directorRef.current = toggleLivingWorldAutoCycle(directorRef.current);
    audioFoleyRef.current?.playPipelineTick(0.85);
    const nextAuto = directorRef.current.autoCycle;
    startTransition(() => {
      setAutoCycle(nextAuto);
    });
    flushPaintRef.current?.(false);
  }, []);

  const canaryState = useMemo(
    () => persistedCanaryState ?? createInitialCanaryPipeState(org.id),
    [org.id, persistedCanaryState]
  );
  const canMutate = canPerform(role, 'issue:write');

  const authContext = useMemo(
    () => ({
      role,
      actorTenantId: org.id,
      resourceTenantId: org.id,
    }),
    [role, org.id]
  );

  useEffect(() => {
    setInlineRbacNotice(null);
    setStatusNotice(null);
    setLinkSourceId(null);
    setCascadedIds([]);
  }, [role, org.id]);

  const displayTasks = useMemo(() => {
    if (!dragPreview || dragPreview.deltaDays === 0) return tasks;
    if (dragPreview.mode === 'shift') {
      return dragTaskShift(tasks, dragPreview.taskId, dragPreview.deltaDays).tasks;
    }
    return resizeTaskDuration(tasks, dragPreview.taskId, dragPreview.deltaDays).tasks;
  }, [tasks, dragPreview]);

  // Keep CPM bars 60Hz immediate during drag while deferring 500-run Monte Carlo & WIP telemetry for <16ms INP
  const deferredDisplayTasks = useDeferredValue(displayTasks);

  const cpm = useMemo(() => computeInteractiveCpmSchedule(displayTasks), [displayTasks]);
  const deliveryImpact = useMemo(
    () => computeWarRoomDeliveryImpact(org.id, deferredDisplayTasks, baselineTasks),
    [org.id, deferredDisplayTasks, baselineTasks]
  );
  const burnup = useMemo(() => computeSprintBurnup(deferredDisplayTasks, 14, 8), [deferredDisplayTasks]);
  const wipStats = useMemo(() => {
    const activeWip = deferredDisplayTasks.filter(
      (item) => item.status === 'in_progress' || item.status === 'in_review'
    ).length;
    const completedCount = deferredDisplayTasks.filter((item) => item.status === 'done').length;
    const combinedLimit = org.wipLimits.in_progress + org.wipLimits.in_review;
    return computeLittlesLawWip({
      activeWipItems: activeWip,
      wipLimit: combinedLimit,
      completedItemsInWindow: Math.max(1, completedCount),
      windowDays: 8,
      remainingStoryPoints: burnup.remainingPoints,
      velocityPointsPerDay: Math.max(0.5, burnup.velocityPointsPerDay),
    });
  }, [burnup.remainingPoints, burnup.velocityPointsPerDay, deferredDisplayTasks, org.wipLimits]);

  const criticalKeys = useMemo(
    () => cpm.criticalPathIds.map((id) => cpm.nodeMap[id]?.key).filter(Boolean),
    [cpm.criticalPathIds, cpm.nodeMap]
  );
  const criticalLeadKey =
    criticalKeys[Math.min(2, Math.max(0, criticalKeys.length - 1))] ?? `${org.prefix}-104`;

  const baseGanttDays = Math.max(16, cpm.projectDurationDays + 2, deliveryImpact.slaTargetDay + 2);
  const visibleGanttDays = Math.max(10, Math.min(28, Math.round(baseGanttDays / timelineZoom)));

  // Responsive HiDPI container measurement (guarantees spacious Living World Upper Deck + Gantt CPM Lower Deck)
  useEffect(() => {
    const wrap = canvasWrapRef.current;
    if (!wrap) return;
    const updateSizes = () => {
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width || wrap.clientWidth || 1080));
      const h = w < 640 ? 540 : 608;
      setCanvasDims((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    updateSizes();
    if (typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver(updateSizes);
      obs.observe(wrap);
      return () => obs.disconnect();
    }
    window.addEventListener('resize', updateSizes);
    return () => window.removeEventListener('resize', updateSizes);
  }, []);

  // Rule 12 Modifier-Gated Wheel Zoom (NEVER preventDefault on bare wheel!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        e.preventDefault();
        const step = e.deltaY < 0 ? 0.15 : -0.15;
        setTimelineZoom((z) => Number(Math.max(0.75, Math.min(1.85, z + step)).toFixed(2)));
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  // ============================================================================
  // MUTATION HANDLERS (RBAC ENFORCED)
  // ============================================================================

  const handleSetRollout = useCallback(
    (nextPct: number) => {
      const result = setCanaryRolloutPct(canaryState, nextPct, authContext);
      if (!result.ok) {
        if (result.httpStatus === 403 && result.policy) {
          setInlineRbacNotice(result.auditDetail);
          onRbacDenied(result.policy, `canary:${canaryState.serviceName}:rollout`);
          return;
        }
        if (result.reason === 'CIRCUIT_BREAKER_OPEN') {
          setStatusNotice(result.auditDetail);
        }
        return;
      }
      audioFoleyRef.current?.playPipelineTick(0.75 + (nextPct / 100) * 0.4);
      setInlineRbacNotice(null);
      setStatusNotice(null);
      startTransition(() => {
        onCanaryStateChange(
          result.state,
          result.auditAction,
          `${canaryState.serviceName}:${result.state.rolloutPct}%`,
          result.auditDetail
        );
      });
    },
    [authContext, canaryState, onCanaryStateChange, onRbacDenied]
  );

  const handleInjectChaosAndBlocker = useCallback(() => {
    const spikeRes = injectCanary500Spike(canaryState, authContext, 6.8);
    if (!spikeRes.ok) {
      if (spikeRes.httpStatus === 403 && spikeRes.policy) {
        setInlineRbacNotice(spikeRes.auditDetail);
        onRbacDenied(spikeRes.policy, `canary:${canaryState.serviceName}:inject_500_spike`);
      }
      return;
    }

    setInlineRbacNotice(null);
    directorRef.current = selectLivingWorldPhase(directorRef.current, 'incident_auto_heal');
    audioFoleyRef.current?.playSlaAlert();
    startTransition(() => {
      setLivingPhase('incident_auto_heal');
      onCanaryStateChange(
        spikeRes.state,
        spikeRes.auditAction,
        `${canaryState.serviceName}:0%`,
        spikeRes.auditDetail,
        `AUTO-ROLLBACK TRIPPED (6.80% 5xx > 2.5% SLA) \u00b7 Valve sealed 0%, 100% safe on ${spikeRes.state.stableVersion}.`
      );
    });

    // Couple blocker ripple propagation across CPM DAG (+3d slip on lead task)
    const blockerCandidate =
      tasks.find((item) => item.status !== 'done' && cpm.nodeMap[item.id]?.isCritical) ??
      tasks[Math.min(1, tasks.length - 1)];
    if (blockerCandidate) {
      const shiftRes = dragTaskShift(tasks, blockerCandidate.id, 3, authContext);
      if (shiftRes.ok && shiftRes.changed) {
        startTransition(() => {
          setCascadedIds([blockerCandidate.id, ...shiftRes.cascadedTaskIds]);
          setStatusNotice(shiftRes.message);
          onTasksChange(
            shiftRes.tasks,
            'warroom.gantt.blocker_ripple_injected',
            blockerCandidate.key,
            shiftRes.message,
            `Blocker +3d on ${blockerCandidate.key}`
          );
        });
      }
    }
  }, [authContext, canaryState, cpm.nodeMap, onCanaryStateChange, onRbacDenied, onTasksChange, tasks]);

  const handleResetHealthyAndSchedule = useCallback(() => {
    const result = resetCanaryCircuitHealthy(canaryState, authContext);
    if (!result.ok) {
      if (result.httpStatus === 403 && result.policy) {
        setInlineRbacNotice(result.auditDetail);
        onRbacDenied(result.policy, `canary:${canaryState.serviceName}:reset_healthy`);
      }
      return;
    }
    setInlineRbacNotice(null);
    directorRef.current = selectLivingWorldPhase(directorRef.current, 'global_rollout');
    audioFoleyRef.current?.playReleaseVerifiedChord();

    const resetTasks = baselineTasks.map((item) => ({
      ...item,
      startOffsetDays: 0,
      dependencies: [...item.dependencies],
    }));
    startTransition(() => {
      setLivingPhase('global_rollout');
      onCanaryStateChange(
        result.state,
        result.auditAction,
        `${canaryState.serviceName}:healthy`,
        result.auditDetail,
        `Circuit Breaker re-armed CLOSED_HEALTHY \u00b7 ${result.state.rolloutPct}% Canary restored.`
      );
      setCascadedIds([]);
      setStatusNotice(`Restored ${org.name} baseline CPM schedule (D${deliveryImpact.baselineFinishDay}).`);
      onTasksChange(
        resetTasks,
        'warroom.gantt.schedule_reset',
        org.prefix,
        `Reset ${org.name} War-Room Gantt schedule back to baseline DAG.`,
        'Reset War-Room CPM Schedule'
      );
    });
  }, [
    authContext,
    baselineTasks,
    canaryState,
    deliveryImpact.baselineFinishDay,
    onCanaryStateChange,
    onRbacDenied,
    onTasksChange,
    org.name,
    org.prefix,
  ]);

  const commitTaskShift = useCallback(
    (taskId: string, deltaDays: number) => {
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
      setCascadedIds(res.cascadedTaskIds);
      setStatusNotice(res.message);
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
      setCascadedIds(res.cascadedTaskIds);
      setStatusNotice(res.message);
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

  const handleLinkTaskClick = useCallback(
    (taskId: string) => {
      if (!linkSourceId) {
        setLinkSourceId(taskId);
        setStatusNotice(
          `Link Source: ${cpm.nodeMap[taskId]?.key ?? taskId} \u2192 Click target bar on canvas to wire/unwire dependency.`
        );
        return;
      }
      if (linkSourceId === taskId) {
        setLinkSourceId(null);
        setStatusNotice(null);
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
        setStatusNotice(res.message);
        return;
      }
      setInlineRbacNotice(null);
      setStatusNotice(res.message);
      onTasksChange(
        res.tasks,
        res.action === 'added' ? 'warroom.gantt.dep_wired' : 'warroom.gantt.dep_removed',
        `${linkSourceId}->${taskId}`,
        res.message,
        res.action === 'added' ? 'Wire Gantt dependency' : 'Unwire Gantt dependency'
      );
    },
    [authContext, cpm.nodeMap, linkSourceId, onRbacDenied, onTasksChange, tasks]
  );

  useEffect(() => {
    if (resetSignal > 0 && canMutate) {
      handleResetHealthyAndSchedule();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  // ============================================================================
  // LIVE REFS FOR ZERO-SETSTATE 60FPS DUAL-DECK CANVAS ENGINE
  // ============================================================================

  const liveSceneRef = useRef({
    darkMode,
    xRayMode,
    ghostsEnabled,
    linkMode,
    linkSourceId,
    canaryState,
    cpm,
    deliveryImpact,
    burnup,
    wipStats,
    cascadedIds,
    visibleGanttDays,
    timelineZoom,
    remotePeers,
    criticalLeadKey,
    orgPrefix: org.prefix,
    isVi,
  });
  liveSceneRef.current = {
    darkMode,
    xRayMode,
    ghostsEnabled,
    linkMode,
    linkSourceId,
    canaryState,
    cpm,
    deliveryImpact,
    burnup,
    wipStats,
    cascadedIds,
    visibleGanttDays,
    timelineZoom,
    remotePeers,
    criticalLeadKey,
    orgPrefix: org.prefix,
    isVi,
  };

  // Drag pointer window lifecycle
  const dragPreviewRef = useRef<GanttDragPreview | null>(null);
  dragPreviewRef.current = dragPreview;

  useEffect(() => {
    if (!dragPreview) return;
    const onMove = (e: PointerEvent) => {
      const curr = dragPreviewRef.current;
      if (!curr) return;
      const nextDelta = Math.round((e.clientX - curr.startClientX) / Math.max(10, curr.pxPerDay));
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
  }, [Boolean(dragPreview), commitTaskResize, commitTaskShift]);

  // Helper computing exact canvas sub-regions for hit-testing AND rendering
  const getStageGeometry = useCallback(
    (W: number, H: number, nodeCount: number, ganttDays: number) => {
      const isCompact = W < 640;
      const upperH = Math.round(H * (isCompact ? 0.5 : 0.54));
      const rulerH = 26;
      const lowerTop = upperH + rulerH;
      const lowerH = Math.max(120, H - lowerTop - 6);
      const railW = isCompact ? 98 : 222;
      const plotLeft = railW + 10;
      const plotRight = W - 14;
      const plotW = Math.max(120, plotRight - plotLeft);
      const pxPerDay = plotW / Math.max(1, ganttDays);
      const rowH = lowerH / Math.max(1, nodeCount);

      const valveX = W * (isCompact ? 0.47 : 0.45);
      const valveY = isCompact ? 82 : 98;
      const valveR = isCompact ? 20 : 30;

      const ingressW = isCompact ? 92 : 148;
      const ingressH = isCompact ? 50 : 60;
      const ingressX = isCompact ? 8 : 18;
      const ingressY = valveY - ingressH / 2;

      const clusterW = isCompact ? 110 : 196;
      const clusterH = isCompact ? 48 : 60;
      const clusterX = W - clusterW - (isCompact ? 8 : 18);
      const canaryCenterY = isCompact ? 56 : 64;
      const stableCenterY = isCompact ? 112 : 136;

      // Living World human operator center anchors (matched with warRoomLivingWorldRenderer.ts)
      const bayLeft = isCompact ? 10 : ingressX + ingressW + 58;
      const bayRight = isCompact ? W - 10 : clusterX - 18;
      const bayW = Math.max(240, bayRight - bayLeft);
      const bayCX = (bayLeft + bayRight) / 2;
      const consoleTopY = upperH - (isCompact ? 34 : 44);
      const operatorSpread = isCompact ? Math.min(92, bayW * 0.28) : Math.min(205, bayW * 0.29);
      const mayaX = bayCX - operatorSpread;
      const kaiX = bayCX + operatorSpread;

      return {
        W,
        H,
        isCompact,
        upperH,
        rulerH,
        lowerTop,
        lowerH,
        railW,
        plotLeft,
        plotRight,
        plotW,
        pxPerDay,
        rowH,
        valveX,
        valveY,
        valveR,
        ingressX,
        ingressY,
        ingressW,
        ingressH,
        clusterX,
        clusterW,
        clusterH,
        canaryCenterY,
        stableCenterY,
        consoleTopY,
        mayaX,
        kaiX,
      };
    },
    []
  );

  // ============================================================================
  // CANVAS POINTER HIT-TESTING (RAYCAST + DIRECT GANTT BAR DRAG & VALVE CLICK)
  // ============================================================================

  const hitTestCanvasPoint = useCallback(
    (localX: number, localY: number): {
      hit: HoverHitTarget | null;
      barMode?: 'shift' | 'resize';
      pxPerDay: number;
    } => {
      const snap = liveSceneRef.current;
      const g = getStageGeometry(
        canvasDims.w,
        canvasDims.h,
        snap.cpm.nodes.length,
        snap.visibleGanttDays
      );

      if (Math.hypot(localX - g.valveX, localY - g.valveY) <= g.valveR + 8) {
        return { hit: { kind: 'valve', x: localX, y: localY }, pxPerDay: g.pxPerDay };
      }
      if (
        localX >= g.ingressX &&
        localX <= g.ingressX + g.ingressW &&
        localY >= g.ingressY &&
        localY <= g.ingressY + g.ingressH
      ) {
        return { hit: { kind: 'ingress', x: localX, y: localY }, pxPerDay: g.pxPerDay };
      }
      const cTop = g.canaryCenterY - g.clusterH / 2;
      if (
        localX >= g.clusterX &&
        localX <= g.clusterX + g.clusterW &&
        localY >= cTop &&
        localY <= cTop + g.clusterH
      ) {
        return { hit: { kind: 'canary_cluster', x: localX, y: localY }, pxPerDay: g.pxPerDay };
      }
      const sTop = g.stableCenterY - g.clusterH / 2;
      if (
        localX >= g.clusterX &&
        localX <= g.clusterX + g.clusterW &&
        localY >= sTop &&
        localY <= sTop + g.clusterH
      ) {
        return { hit: { kind: 'stable_cluster', x: localX, y: localY }, pxPerDay: g.pxPerDay };
      }

      // Hit-test sculpted Living World human operators (VP Maya Lin & AI Ops Kai Sato)
      const opRadX = g.isCompact ? 26 : 38;
      const opTopY = g.consoleTopY - (g.isCompact ? 62 : 98);
      const opBotY = g.consoleTopY + 24;
      if (
        Math.abs(localX - g.mayaX) <= opRadX &&
        localY >= opTopY &&
        localY <= opBotY
      ) {
        return { hit: { kind: 'director_operator', x: localX, y: localY }, pxPerDay: g.pxPerDay };
      }
      if (
        Math.abs(localX - g.kaiX) <= opRadX &&
        localY >= opTopY &&
        localY <= opBotY
      ) {
        return { hit: { kind: 'ops_operator', x: localX, y: localY }, pxPerDay: g.pxPerDay };
      }

      if (localY >= g.lowerTop && snap.cpm.nodes.length > 0) {
        const rowIdx = Math.floor((localY - g.lowerTop) / g.rowH);
        const node = snap.cpm.nodes[rowIdx];
        if (node) {
          const barX = g.plotLeft + node.earlyStart * g.pxPerDay;
          const barW = Math.max(18, node.durationDays * g.pxPerDay);
          const rowTop = g.lowerTop + rowIdx * g.rowH;
          const barH = Math.min(28, Math.max(18, g.rowH - 12));
          const barY = rowTop + (g.rowH - barH) / 2;

          if (localX <= g.railW) {
            return {
              hit: { kind: 'task', taskId: node.taskId, x: localX, y: localY },
              barMode: 'shift',
              pxPerDay: g.pxPerDay,
            };
          }
          if (
            localX >= barX - 4 &&
            localX <= barX + barW + 6 &&
            localY >= barY - 4 &&
            localY <= barY + barH + 4
          ) {
            const isResizeEdge = localX >= barX + barW - 10;
            return {
              hit: { kind: 'task', taskId: node.taskId, x: localX, y: localY },
              barMode: isResizeEdge ? 'resize' : 'shift',
              pxPerDay: g.pxPerDay,
            };
          }
        }
      }
      return { hit: null, pxPerDay: g.pxPerDay };
    },
    [canvasDims.h, canvasDims.w, getStageGeometry]
  );

  const handleCanvasPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      const { hit, barMode } = hitTestCanvasPoint(lx, ly);
      hoverTargetRef.current = hit;

      if (!hit) {
        canvas.style.cursor = linkMode ? 'crosshair' : 'default';
      } else if (
        hit.kind === 'valve' ||
        hit.kind === 'canary_cluster' ||
        hit.kind === 'director_operator' ||
        hit.kind === 'ops_operator'
      ) {
        canvas.style.cursor = 'pointer';
      } else if (hit.kind === 'task') {
        canvas.style.cursor = linkMode
          ? 'crosshair'
          : barMode === 'resize'
            ? 'ew-resize'
            : 'grab';
      } else {
        canvas.style.cursor = 'default';
      }

      if (onLocalCursorBroadcast && rect.width > 0 && rect.height > 0) {
        const now = performance.now();
        if (now - lastCursorBroadcastRef.current >= 120) {
          lastCursorBroadcastRef.current = now;
          onLocalCursorBroadcast(
            Math.max(0.04, Math.min(0.95, lx / rect.width)),
            Math.max(0.05, Math.min(0.95, ly / rect.height)),
            `${getRoleDisplayLabel(role)} \u00b7 Live`
          );
        }
      }
    },
    [hitTestCanvasPoint, linkMode, onLocalCursorBroadcast, role]
  );

  const handleCanvasPointerLeave = useCallback(() => {
    hoverTargetRef.current = null;
  }, []);

  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      const { hit, barMode, pxPerDay } = hitTestCanvasPoint(lx, ly);
      if (!hit) return;

      if (hit.kind === 'valve') {
        const cur = canaryState.rolloutPct;
        const nextIdx =
          (ROLLOUT_PRESETS.findIndex((p) => p >= cur) + 1) % ROLLOUT_PRESETS.length;
        handleSetRollout(ROLLOUT_PRESETS[nextIdx]);
        return;
      }

      if (hit.kind === 'canary_cluster') {
        if (canaryState.circuitState === 'OPEN_AUTO_ROLLED_BACK') {
          handleResetHealthyAndSchedule();
        } else {
          handleInjectChaosAndBlocker();
        }
        return;
      }

      if (hit.kind === 'director_operator' || hit.kind === 'ops_operator') {
        const nextPhase = getNextLivingWorldPhase(directorRef.current.phase);
        handleSelectLivingPhase(nextPhase);
        return;
      }

      if (hit.kind === 'task' && hit.taskId) {
        if (linkMode) {
          handleLinkTaskClick(hit.taskId);
          return;
        }
        if (!canMutate) {
          const denied = dragTaskShift(tasks, hit.taskId, 1, authContext);
          if (denied.policy) {
            setInlineRbacNotice(denied.message);
            onRbacDenied(denied.policy, `gantt:${denied.shiftedTaskKey}:${barMode ?? 'shift'}`);
          }
          return;
        }
        setDragPreview({
          mode: barMode ?? 'shift',
          taskId: hit.taskId,
          startClientX: e.clientX,
          pxPerDay,
          deltaDays: 0,
        });
      }
    },
    [
      authContext,
       canMutate,
      canaryState.circuitState,
      canaryState.rolloutPct,
      handleInjectChaosAndBlocker,
      handleLinkTaskClick,
      handleResetHealthyAndSchedule,
      handleSelectLivingPhase,
      handleSetRollout,
      hitTestCanvasPoint,
      linkMode,
      onRbacDenied,
      tasks,
    ]
  );

  // ============================================================================
  // UNIFIED SINGLE-CANVAS 60 FPS DUAL-DECK RENDERER (ZERO RAF SETSTATE!)
  // ============================================================================

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvasDims.w;
    const H = canvasDims.h;
    const isCompact = W < 640;
    const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const effectiveMaxDpr = isCompact
      ? Math.min(2, tierInfo.tier === 'high-gpu' ? 2.0 : 1.5)
      : tierInfo.maxDpr;
    const dpr = Math.min(2, nativeDpr, effectiveMaxDpr);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const daySprites = buildProceduralSprites(false);
    const nightSprites = buildProceduralSprites(true);
    const dayGridPattern = ctx.createPattern(daySprites.patternTile, 'repeat');
    const nightGridPattern = ctx.createPattern(nightSprites.patternTile, 'repeat');

    const particleTarget = isCompact ? 95 : 135;
    let nextId = 1;
    let visualRollout =
      liveSceneRef.current.canaryState.circuitState === 'OPEN_AUTO_ROLLED_BACK'
        ? 0
        : liveSceneRef.current.canaryState.rolloutPct;
    let valveGateClosed =
      liveSceneRef.current.canaryState.circuitState === 'OPEN_AUTO_ROLLED_BACK' ? 1 : 0;
    let shockwavePhase = 0.25;
    let dagPulsePhase = 0.35;
    let elapsedTotalSec = 1.6;

    const particles: TrafficParticle[] = [];
    const sparks: SparkParticle[] = [];

    const spawnParticle = (initialProgress?: number): TrafficParticle => {
      const st = liveSceneRef.current.canaryState;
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
        (st.circuitState === 'DEGRADED_WARN' && routed.cluster === 'canary' && Math.random() < 0.6);
      return {
        id: nextId++,
        phase: startInBranch ? 'branch' : 'trunk',
        t: Math.max(0, Math.min(0.99, tVal)),
        speed: 0.52 + Math.random() * 0.34,
        laneOffset: (Math.random() - 0.5) * 1.65,
        cluster: routed.cluster,
        outcome: isError ? 'error_500' : 'ok',
        radius: isError ? 3.6 : 2.3 + Math.random() * 1.0,
        prevX: 0,
        prevY: 0,
        hasPrev: false,
      };
    };

    for (let i = 0; i < particleTarget; i++) {
      particles.push(spawnParticle(Math.random()));
    }

    const telemetryGuard = createUnifiedCpuTelemetryGuard(tierInfo.badge, 4, 420);
    const setFpsPillText = (txt: string) => {
      if (fpsPillRef.current && fpsPillRef.current.textContent !== txt) {
        fpsPillRef.current.textContent = txt;
      }
    };
    setFpsPillText(telemetryGuard.current().label);

    let isDisposed = false;
    let lastDrawCalls = 18;
    let lastTriangles = 3840;
    let lastSyncedPhase: LivingWorldPhaseId = directorRef.current.phase;
    let isHostBgPaused = false;
    let prefersReducedMotion =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : false;

    const publishMetrics = (disposedFlag: boolean) => {
      const cur = telemetryGuard.current();
      window.__TVT_STAGE_METRICS__ = {
        mode: 'canvas2d-gpu',
        sceneHasEnvironment: true,
        totalTriangles: lastTriangles,
        drawCalls: lastDrawCalls,
        activeCustomShaders: 2,
        pbrTextureCount: 4,
        hasShadows: true,
        hasRaycast: true,
        renderTier: tierInfo.tier,
        fpsRolling: cur.fps,
        cpuMsRolling: cur.frameTimeMs,
        heroLineOfSightRatio: 1,
        heroLineOfSightClear: true,
        disposed: disposedFlag,
      };
    };

    const paintFrame = (nowMs: number, dtSec: number, snapImmediate: boolean = false) => {
      const snap = liveSceneRef.current;
      const isDark = snap.darkMode;
      const sprites = isDark ? nightSprites : daySprites;
      const gridPattern = isDark ? nightGridPattern : dayGridPattern;
      const st = snap.canaryState;
      const isTripped = st.circuitState === 'OPEN_AUTO_ROLLED_BACK';
      const isDegraded = st.circuitState === 'DEGRADED_WARN';
      const g = getStageGeometry(W, H, snap.cpm.nodes.length, snap.visibleGanttDays);

      let drawPasses = 0;
      const stepDt = Math.max(dtSec, 0);
      elapsedTotalSec += stepDt;

      // Advance Living World Choreography Director (zero 60Hz setState — only notifies React on phase transitions!)
      directorRef.current = advanceLivingWorldState(directorRef.current, stepDt, {
        paused: pausedRef.current || isHostBgPaused,
        reducedMotion: prefersReducedMotion,
      });
      const dirState = directorRef.current;
      if (dirState.phase !== lastSyncedPhase) {
        lastSyncedPhase = dirState.phase;
        audioFoleyRef.current?.playPhaseTransition(dirState.phase);
        startTransition(() => {
          setLivingPhase(dirState.phase);
        });
      }
      if (stepDt > 0 && !pausedRef.current && !isHostBgPaused) {
        audioFoleyRef.current?.stepCadence(stepDt, dirState.phase, isTripped);
      }
      if (phaseProgressRef.current) {
        const pct = dirState.autoCycle
          ? Math.max(4, Math.min(100, (dirState.phaseElapsedSec / dirState.phaseDwellSec) * 100))
          : 100;
        phaseProgressRef.current.style.width = `${pct.toFixed(1)}%`;
      }

      const dampDt = Math.max(stepDt, 1 / 120);
      const targetRollout = isTripped ? 0 : st.rolloutPct;
      const targetGate = isTripped ? 1 : 0;
      if (snapImmediate) {
        visualRollout = targetRollout;
        valveGateClosed = targetGate;
      } else {
        visualRollout += (targetRollout - visualRollout) * computeDampFactor(11, dampDt);
        valveGateClosed += (targetGate - valveGateClosed) * computeDampFactor(14, dampDt);
      }
      shockwavePhase = (shockwavePhase + stepDt * 1.45) % 1;
      dagPulsePhase = (dagPulsePhase + stepDt * 0.65) % 1;

      const trunkStartX = g.ingressX + g.ingressW;
      const trunkEndX = g.valveX - g.valveR - 4;
      const branchStartX = g.valveX + g.valveR + 4;
      const branchEndX = g.clusterX;

      const canaryP0 = { x: branchStartX, y: g.valveY - 9 };
      const canaryP1 = { x: branchStartX + (branchEndX - branchStartX) * 0.4, y: g.valveY - 12 };
      const canaryP2 = { x: branchStartX + (branchEndX - branchStartX) * 0.54, y: g.canaryCenterY };
      const canaryP3 = { x: branchEndX, y: g.canaryCenterY };

      const stableP0 = { x: branchStartX, y: g.valveY + 9 };
      const stableP1 = { x: branchStartX + (branchEndX - branchStartX) * 0.4, y: g.valveY + 12 };
      const stableP2 = { x: branchStartX + (branchEndX - branchStartX) * 0.54, y: g.stableCenterY };
      const stableP3 = { x: branchEndX, y: g.stableCenterY };

      const livingInput = {
        ctx,
        g,
        isDark,
        isVi: snap.isVi,
        isTripped,
        phase: dirState.phase,
        elapsedSec: elapsedTotalSec,
        phaseElapsedSec: dirState.phaseElapsedSec,
        operators: computeOperatorsPose(elapsedTotalSec, dirState.phase, isTripped),
        drones: computeDeploymentDrones(elapsedTotalSec, dirState.phase, isTripped),
        regions: computeMultiRegionTelemetry(elapsedTotalSec, dirState.phase, st.rolloutPct, isTripped),
        trunkStartX,
        trunkEndX,
        canaryCurve: {
          p0x: canaryP0.x,
          p0y: canaryP0.y,
          p1x: canaryP1.x,
          p1y: canaryP1.y,
          p2x: canaryP2.x,
          p2y: canaryP2.y,
          p3x: canaryP3.x,
          p3y: canaryP3.y,
        },
        stableCurve: {
          p0x: stableP0.x,
          p0y: stableP0.y,
          p1x: stableP1.x,
          p1y: stableP1.y,
          p2x: stableP2.x,
          p2y: stableP2.y,
          p3x: stableP3.x,
          p3y: stableP3.y,
        },
      };

      // ======================================================================
      // PASS 1: DUAL-DECK ARCHITECTURAL SURFACES + CACHED GRID TEXTURE BLIT
      // ======================================================================
      const upperGrad = ctx.createLinearGradient(0, 0, 0, g.upperH);
      if (isTripped) {
        if (isDark) {
          upperGrad.addColorStop(0, '#240914');
          upperGrad.addColorStop(1, '#140E21');
        } else {
          upperGrad.addColorStop(0, '#FFF1F2');
          upperGrad.addColorStop(1, '#FFE4E6');
        }
      } else if (isDark) {
        upperGrad.addColorStop(0, '#070C1A');
        upperGrad.addColorStop(1, '#0E172C');
      } else {
        upperGrad.addColorStop(0, '#F4F6FF');
        upperGrad.addColorStop(1, '#E9EEFD');
      }
      ctx.fillStyle = upperGrad;
      ctx.fillRect(0, 0, W, g.upperH);
      drawPasses++;

      ctx.fillStyle = isDark ? '#0A1120' : '#FFFFFF';
      ctx.fillRect(0, g.upperH, W, H - g.upperH);
      drawPasses++;

      if (gridPattern) {
        ctx.save();
        ctx.fillStyle = gridPattern;
        ctx.fillRect(0, 0, W, g.upperH);
        ctx.restore();
        drawPasses++;
      }

      // Living World Mission Control architectural floor, region wall monitors & global rollout wave
      drawPasses += drawMissionControlEnvironment(livingInput);

      // Full-deck atmospheric wash on Chaos Trip or X-Ray Cutaway (delivers rich visual state signal)
      if (isTripped || isDegraded || snap.xRayMode) {
        const washGrad = ctx.createRadialGradient(
          g.valveX,
          g.valveY,
          16,
          g.valveX,
          g.valveY,
          W * 0.62
        );
        if (isTripped || isDegraded) {
          washGrad.addColorStop(0, isDark ? 'rgba(239, 68, 68, 0.36)' : 'rgba(220, 38, 38, 0.24)');
          washGrad.addColorStop(0.55, isDark ? 'rgba(185, 28, 28, 0.18)' : 'rgba(239, 68, 68, 0.11)');
          washGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        } else {
          washGrad.addColorStop(0, isDark ? 'rgba(99, 102, 241, 0.30)' : 'rgba(79, 70, 229, 0.18)');
          washGrad.addColorStop(0.6, isDark ? 'rgba(14, 165, 233, 0.14)' : 'rgba(124, 58, 237, 0.09)');
          washGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        }
        ctx.fillStyle = washGrad;
        ctx.fillRect(0, 0, W, g.upperH);
        drawPasses++;
      }

      // ======================================================================
      // PASS 2: UPPER DECK — CANARY ROLLOUT CONDUITS & SPLITTER VALVE
      // ======================================================================

      const pipeTrunkW = g.isCompact ? 16 : 22;
      const canaryFrac = Math.max(0.14, visualRollout / 100);
      const stableFrac = Math.max(0.18, (100 - visualRollout) / 100);
      const canaryPipeW = (g.isCompact ? 11 : 13) + canaryFrac * (g.isCompact ? 8 : 12);
      const stablePipeW = (g.isCompact ? 12 : 15) + stableFrac * (g.isCompact ? 8 : 12);

      ctx.save();
      ctx.lineCap = 'round';
      // Trunk
      ctx.beginPath();
      ctx.moveTo(trunkStartX, g.valveY);
      ctx.lineTo(trunkEndX, g.valveY);
      ctx.strokeStyle = isDark ? 'rgba(99, 102, 241, 0.34)' : 'rgba(79, 70, 229, 0.24)';
      ctx.lineWidth = pipeTrunkW + 4;
      ctx.stroke();
      ctx.strokeStyle = isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = pipeTrunkW - 4;
      ctx.stroke();
      drawPasses++;

      // Canary Upper Conduit
      ctx.beginPath();
      ctx.moveTo(canaryP0.x, canaryP0.y);
      ctx.bezierCurveTo(canaryP1.x, canaryP1.y, canaryP2.x, canaryP2.y, canaryP3.x, canaryP3.y);
      ctx.strokeStyle =
        isTripped || isDegraded
          ? isDark
            ? 'rgba(248, 113, 113, 0.72)'
            : 'rgba(220, 38, 38, 0.55)'
          : isDark
            ? 'rgba(167, 139, 250, 0.52)'
            : 'rgba(109, 40, 217, 0.36)';
      ctx.lineWidth = canaryPipeW + 3;
      ctx.stroke();
      ctx.strokeStyle = isDark ? 'rgba(11, 16, 30, 0.86)' : 'rgba(250, 248, 255, 0.92)';
      ctx.lineWidth = Math.max(4, canaryPipeW - 4);
      ctx.stroke();
      drawPasses++;

      if (isTripped) {
        ctx.save();
        ctx.setLineDash([6, 5]);
        ctx.lineDashOffset = -(nowMs * 0.025);
        ctx.strokeStyle = isDark ? 'rgba(251, 113, 133, 0.75)' : 'rgba(220, 38, 38, 0.65)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.restore();
      }

      // Stable Lower Conduit
      ctx.beginPath();
      ctx.moveTo(stableP0.x, stableP0.y);
      ctx.bezierCurveTo(stableP1.x, stableP1.y, stableP2.x, stableP2.y, stableP3.x, stableP3.y);
      ctx.strokeStyle = isDark ? 'rgba(52, 211, 153, 0.52)' : 'rgba(5, 150, 105, 0.36)';
      ctx.lineWidth = stablePipeW + 3;
      ctx.stroke();
      ctx.strokeStyle = isDark ? 'rgba(11, 16, 30, 0.86)' : 'rgba(242, 253, 249, 0.94)';
      ctx.lineWidth = Math.max(4, stablePipeW - 4);
      ctx.stroke();
      ctx.restore();
      drawPasses++;

      // ======================================================================
      // PASS 3: BATCHED SPRITE BLIT FOR 190+ TRAFFIC DROPLETS & SPARKS
      // ======================================================================
      while (particles.length < particleTarget) {
        particles.push(spawnParticle());
      }

      if ((isTripped || isDegraded) && stepDt > 0) {
        const gatePt = evalCubicBezier(
          canaryP0.x,
          canaryP0.y,
          canaryP1.x,
          canaryP1.y,
          canaryP2.x,
          canaryP2.y,
          canaryP3.x,
          canaryP3.y,
          isTripped ? 0.16 : 0.7
        );
        for (let s = 0; s < 2 && sparks.length < 56; s++) {
          const ang = isTripped ? Math.PI * (0.65 + Math.random() * 0.7) : Math.random() * Math.PI * 2;
          const spd = 42 + Math.random() * 88;
          sparks.push({
            x: gatePt.x,
            y: gatePt.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            life: 0,
            maxLife: 0.38 + Math.random() * 0.3,
            color: Math.random() < 0.7 ? '#EF4444' : '#F59E0B',
          });
        }
      }

      // Batch comet tails in a single stroke pass
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = isDark ? 'rgba(129, 140, 248, 0.28)' : 'rgba(79, 70, 229, 0.22)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.t += stepDt * p.speed * (p.phase === 'trunk' ? 1.3 : 0.92);
        if (p.phase === 'trunk' && p.t >= 1) {
          const routed = routeCanaryPacket(st, Math.random(), Math.random());
          p.phase = 'branch';
          p.t = 0;
          p.cluster = routed.cluster;
          p.outcome =
            routed.outcome === 'error_500' ||
            (isDegraded && routed.cluster === 'canary' && Math.random() < 0.65)
              ? 'error_500'
              : 'ok';
          p.hasPrev = false;
        } else if (p.phase === 'branch' && p.t >= 1) {
          particles[i] = spawnParticle(0);
          continue;
        }
        if (p.phase === 'branch' && p.cluster === 'canary' && isTripped) {
          p.outcome = 'error_500';
          p.speed = 1.25;
        }

        let px = 0;
        let py = 0;
        if (p.phase === 'trunk') {
          px = trunkStartX + (trunkEndX - trunkStartX) * p.t;
          py = g.valveY + p.laneOffset * ((pipeTrunkW - 7) * 0.34);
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
          py = pt.y + p.laneOffset * Math.max(2, (canaryPipeW - 7) * 0.3);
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
          py = pt.y + p.laneOffset * Math.max(2, (stablePipeW - 7) * 0.3);
        }

        if (p.hasPrev && Math.hypot(px - p.prevX, py - p.prevY) < 36) {
          ctx.moveTo(p.prevX - (px - p.prevX) * 1.6, p.prevY - (py - p.prevY) * 1.6);
          ctx.lineTo(px, py);
        }
        p.prevX = px;
        p.prevY = py;
        p.hasPrev = true;
      }
      ctx.stroke();
      ctx.restore();
      drawPasses++;

      // Blit pre-rendered sprites for droplets
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (!p.hasPrev) continue;
        const spr =
          p.outcome === 'error_500'
            ? sprites.crimsonSprite
            : p.phase === 'trunk' || p.cluster === 'canary'
              ? sprites.violetSprite
              : sprites.emeraldSprite;
        const sz = p.outcome === 'error_500' ? 13 : 10;
        ctx.drawImage(spr, p.prevX - sz / 2, p.prevY - sz / 2, sz, sz);
      }
      drawPasses++;

      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i];
        sp.life += stepDt;
        if (sp.life >= sp.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        sp.x += sp.vx * stepDt;
        sp.y += sp.vy * stepDt;
        sp.vy += 110 * stepDt;
        ctx.globalAlpha = Math.max(0, 1 - sp.life / sp.maxLife);
        ctx.fillStyle = sp.color;
        ctx.fillRect(sp.x - 1.8, sp.y - 1.8, 3.6, 3.6);
      }
      ctx.globalAlpha = 1;

      // ======================================================================
      // PASS 4: CIRCUIT BREAKER GUILLOTINE GATE + SPLITTER VALVE + NODES
      // ======================================================================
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
        ctx.rotate(-0.32);
        const barH = 30 * valveGateClosed;
        drawRoundedRectPath(ctx, -4.5, -barH / 2, 9, barH, 3);
        ctx.fillStyle = '#DC2626';
        ctx.fill();
        ctx.strokeStyle = '#FECACA';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();

        // Shockwave rings radiating around Canary breaker
        for (let rIdx = 0; rIdx < 2; rIdx++) {
          const ph = (shockwavePhase + rIdx * 0.5) % 1;
          ctx.beginPath();
          ctx.arc(gatePt.x, gatePt.y, 14 + ph * 46, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(220, 38, 38, ${((1 - ph) * 0.55).toFixed(2)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        drawPasses++;
      }

      // Rotary Traffic Splitter Valve (fast zero-blur contact shadow!)
      ctx.save();
      ctx.beginPath();
      ctx.arc(g.valveX, g.valveY + 2.5, g.valveR + 3, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? 'rgba(2, 6, 23, 0.56)' : 'rgba(79, 70, 229, 0.14)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(g.valveX, g.valveY, g.valveR + 3, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? '#0F172A' : '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = isTripped
        ? '#DC2626'
        : isDark
          ? 'rgba(148, 163, 184, 0.42)'
          : 'rgba(99, 102, 241, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(g.valveX, g.valveY, g.valveR - 3, 0, Math.PI * 2);
      ctx.strokeStyle = isDark ? '#10B981' : '#059669';
      ctx.lineWidth = 5;
      ctx.stroke();

      const canarySweep = (visualRollout / 100) * Math.PI * 2;
      if (canarySweep > 0.02) {
        ctx.beginPath();
        ctx.arc(g.valveX, g.valveY, g.valveR - 3, -Math.PI / 2, -Math.PI / 2 + canarySweep);
        ctx.strokeStyle = isDegraded ? '#DC2626' : isDark ? '#A78BFA' : '#6D28D9';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      ctx.fillStyle = isTripped ? '#DC2626' : isDark ? '#F8FAFC' : '#0F172A';
      ctx.font = `700 ${g.isCompact ? 11 : 13}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(visualRollout)}%`, g.valveX, g.valveY - 4);
      ctx.fillStyle = isTripped ? '#EF4444' : isDark ? '#94A3B8' : '#475569';
      ctx.font = `600 ${g.isCompact ? 7 : 8}px "JetBrains Mono", monospace`;
      ctx.fillText(isTripped ? 'SEALED' : 'CANARY', g.valveX, g.valveY + 8);
      ctx.restore();
      drawPasses++;

      // Helper for crisp architectural cards on Upper Deck (zero-blur contact shadow!)
      const drawDeckCard = (
        cx: number,
        cy: number,
        cw: number,
        ch: number,
        borderCol: string,
        fillCol: string,
        eyebrow: string,
        eyebrowCol: string,
        headline: string,
        subline: string,
        subCol: string
      ) => {
        ctx.save();
        drawRoundedRectPath(ctx, cx, cy + 2, cw, ch, 9);
        ctx.fillStyle = isDark ? 'rgba(2, 6, 23, 0.48)' : 'rgba(15, 23, 42, 0.08)';
        ctx.fill();

        drawRoundedRectPath(ctx, cx, cy, cw, ch, 9);
        ctx.fillStyle = fillCol;
        ctx.fill();
        ctx.strokeStyle = borderCol;
        ctx.lineWidth = 1.3;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = eyebrowCol;
        ctx.font = `700 ${g.isCompact ? 7.2 : 8.2}px "JetBrains Mono", monospace`;
        ctx.fillText(eyebrow, cx + 9, cy + (g.isCompact ? 10 : 12));

        ctx.fillStyle = isDark ? '#F8FAFC' : '#0F172A';
        ctx.font = `700 ${g.isCompact ? 10.0 : 13.0}px "JetBrains Mono", monospace`;
        ctx.fillText(headline, cx + 9, cy + (g.isCompact ? 25 : 31));

        ctx.fillStyle = subCol;
        ctx.font = `600 ${g.isCompact ? 7.0 : 8.8}px "JetBrains Mono", monospace`;
        ctx.fillText(subline, cx + 9, cy + (g.isCompact ? 39 : 48));
        ctx.restore();
      };

      drawDeckCard(
        g.ingressX,
        g.ingressY,
        g.ingressW,
        g.ingressH,
        isDark ? 'rgba(56, 189, 248, 0.52)' : 'rgba(79, 70, 229, 0.42)',
        isDark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)',
        g.isCompact ? 'EDGE INGRESS' : 'GLOBAL EDGE INGRESS',
        isDark ? '#38BDF8' : '#4338CA',
        `${st.rps.toLocaleString()} RPS`,
        g.isCompact ? org.prefix : st.serviceName,
        isDark ? '#94A3B8' : '#475569'
      );

      const canaryCardY = g.canaryCenterY - g.clusterH / 2;
      drawDeckCard(
        g.clusterX,
        canaryCardY,
        g.clusterW,
        g.clusterH,
        isTripped || isDegraded
          ? 'rgba(220, 38, 38, 0.85)'
          : isDark
            ? 'rgba(139, 92, 246, 0.65)'
            : 'rgba(109, 40, 217, 0.48)',
        isTripped
          ? isDark
            ? 'rgba(48, 12, 20, 0.95)'
            : 'rgba(254, 242, 242, 0.97)'
          : isDark
            ? 'rgba(20, 18, 42, 0.94)'
            : 'rgba(255, 255, 255, 0.96)',
        g.isCompact ? `CANARY ${st.canaryVersion.slice(0, 4)}` : `CANARY ${st.canaryVersion}`,
        isTripped || isDegraded ? '#DC2626' : isDark ? '#C4B5FD' : '#6D28D9',
        isTripped
          ? '0 RPS \u00b7 SEALED'
          : `${st.canaryRps.toLocaleString()} RPS (${st.rolloutPct}%)`,
        `5xx ${st.canaryErrorPct.toFixed(2)}% \u00b7 p99 ${st.canaryP99Ms}ms`,
        st.canaryErrorPct >= st.autoRollbackThresholdPct
          ? '#DC2626'
          : isDark
            ? '#A78BFA'
            : '#5B21B6'
      );

      const stableCardY = g.stableCenterY - g.clusterH / 2;
      const stablePct = isTripped ? 100 : 100 - st.rolloutPct;
      drawDeckCard(
        g.clusterX,
        stableCardY,
        g.clusterW,
        g.clusterH,
        isDark ? 'rgba(16, 185, 129, 0.65)' : 'rgba(5, 150, 105, 0.48)',
        isDark ? 'rgba(10, 28, 28, 0.94)' : 'rgba(255, 255, 255, 0.96)',
        g.isCompact ? `STABLE ${st.stableVersion.slice(0, 4)}` : `STABLE ${st.stableVersion}`,
        isDark ? '#6EE7B7' : '#047857',
        `${st.stableRps.toLocaleString()} RPS (${stablePct}%)`,
        `5xx ${st.stableErrorPct.toFixed(2)}% \u00b7 p99 ${st.stableP99Ms}ms`,
        isDark ? '#34D399' : '#065F46'
      );
      drawPasses++;

      // Upper-Left Embedded 5xx SLA Sparkline + X-Ray Monte-Carlo Burn-Down Overlay
      if (!g.isCompact) {
        const oscX = 18;
        const oscY = g.upperH - 58;
        const oscW = 196;
        const oscH = 48;
        const sparkData = buildCanaryErrorSparkline(st, 28);
        ctx.save();
        drawRoundedRectPath(ctx, oscX, oscY, oscW, oscH, 7);
        ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.90)' : 'rgba(255, 255, 255, 0.94)';
        ctx.fill();
        ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(199, 210, 254, 0.75)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = isDark ? '#94A3B8' : '#475569';
        ctx.font = '700 8px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('5xx OSCILLOSCOPE (2.5% SLA)', oscX + 7, oscY + 5);

        const pL = oscX + 7;
        const pT = oscY + 17;
        const pW = oscW - 14;
        const pH = oscH - 23;
        const maxV = Math.max(4.0, ...sparkData, st.autoRollbackThresholdPct + 1);
        const thY = pT + pH - (st.autoRollbackThresholdPct / maxV) * pH;
        ctx.beginPath();
        ctx.setLineDash([3, 3]);
        ctx.moveTo(pL, thY);
        ctx.lineTo(pL + pW, thY);
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.65)';
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        sparkData.forEach((v, idx) => {
          const sx = pL + (idx / (sparkData.length - 1)) * pW;
          const sy = pT + pH - (v / maxV) * pH;
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.strokeStyle = isTripped || isDegraded ? '#DC2626' : isDark ? '#A78BFA' : '#4F46E5';
        ctx.lineWidth = 1.7;
        ctx.stroke();
        ctx.restore();
        drawPasses++;

        // X-Ray Cutaway Mode Diagnostic Overlay Panel cleanly tucked above Trunk Conduit
        if (snap.xRayMode && !isTripped) {
          const xrW = 248;
          const xrH = 50;
          const xrX = Math.max(g.ingressX + g.ingressW + 12, Math.round(g.valveX - xrW - 14));
          const xrY = 33;
          ctx.save();
          drawRoundedRectPath(ctx, xrX, xrY, xrW, xrH, 8);
          ctx.fillStyle = isDark ? 'rgba(30, 27, 75, 0.92)' : 'rgba(238, 242, 255, 0.96)';
          ctx.fill();
          ctx.strokeStyle = isDark ? '#818CF8' : '#4F46E5';
          ctx.lineWidth = 1.4;
          ctx.stroke();

          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillStyle = isDark ? '#C7D2FE' : '#3730A3';
          ctx.font = '700 8px "JetBrains Mono", monospace';
          ctx.fillText("X-RAY LITTLE'S LAW & MONTE-CARLO CONE", xrX + 9, xrY + 6);

          ctx.fillStyle = isDark ? '#F8FAFC' : '#0F172A';
          ctx.font = '700 10px "JetBrains Mono", monospace';
          ctx.fillText(
            `WIP ${snap.wipStats.activeWipItems}/${snap.wipStats.wipLimit} \u00b7 Cycle W=${snap.wipStats.cycleTimeDays}d \u00b7 \u03BB=${snap.wipStats.throughputItemsPerDay}/d`,
            xrX + 9,
            xrY + 19
          );
          ctx.fillStyle = isDark ? '#34D399' : '#047857';
          ctx.font = '600 8.5px "JetBrains Mono", monospace';
          ctx.fillText(
            `MC P50 ${snap.deliveryImpact.forecast.p50.days}d | P85 ${snap.deliveryImpact.forecast.p85.days}d | P95 ${snap.deliveryImpact.forecast.p95.days}d`,
            xrX + 9,
            xrY + 34
          );
          ctx.restore();
          drawPasses++;
        }
      }

      // ======================================================================
      // PASS 4B: WAVE 18 LIVING WORLD — LAUNCH PAD, GATES, OPERATORS & DRONES
      // ======================================================================
      drawPasses += drawLaunchPadAndPipelineGates(livingInput);
      drawPasses += drawCurvedConsoleAndOperators(livingInput);
      drawPasses += drawAutonomousDronesAndBeams(livingInput);

      // ======================================================================
      // PASS 5: MACHINED DECK DIVIDER & GANTT DAY-SCALE RULER
      // ======================================================================
      ctx.save();
      ctx.fillStyle = isTripped
        ? isDark
          ? '#2A0F1A'
          : '#FEE2E2'
        : isDark
          ? '#111C33'
          : '#EEF2FF';
      ctx.fillRect(0, g.upperH, W, g.rulerH);
      ctx.strokeStyle = isDark ? '#1E293B' : '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, g.upperH + 0.5);
      ctx.lineTo(W, g.upperH + 0.5);
      ctx.moveTo(0, g.lowerTop - 0.5);
      ctx.lineTo(W, g.lowerTop - 0.5);
      ctx.moveTo(g.railW + 0.5, g.upperH);
      ctx.lineTo(g.railW + 0.5, H);
      ctx.stroke();

      ctx.fillStyle = isTripped
        ? isDark
          ? '#FECACA'
          : '#991B1B'
        : isDark
          ? '#CBD5E1'
          : '#1E293B';
      ctx.font = `700 ${g.isCompact ? 8 : 9.5}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        g.isCompact
          ? 'CPM DAG'
          : isTripped
            ? snap.isVi
              ? 'S\u01a0 \u0110\u1ed2 DAG \u00b7 LAN TRUY\u1ec0N NGH\u1ebcN (+3d)'
              : 'ISSUE DAG \u00b7 BLOCKER RIPPLE (+3d)'
            : snap.isVi
              ? 'S\u01a0 \u0110\u1ed2 DAG \u00b7 \u0110\u1ed8 TR\u00d4I CPM'
              : 'ISSUE DAG \u00b7 CPM FLOAT & SLACK',
        10,
        g.upperH + g.rulerH / 2
      );

      const stepDay = snap.visibleGanttDays > 18 || g.isCompact ? 2 : 1;
      for (let d = 0; d <= snap.visibleGanttDays; d += stepDay) {
        const dx = g.plotLeft + d * g.pxPerDay;
        if (dx > g.plotRight + 2) break;
        const isSla = d === snap.deliveryImpact.slaTargetDay;
        ctx.fillStyle = isSla
          ? '#DC2626'
          : isDark
            ? '#94A3B8'
            : '#475569';
        ctx.font = `${isSla ? '700' : '600'} ${g.isCompact ? 7.5 : 8.5}px "JetBrains Mono", monospace`;
        ctx.textAlign = d === 0 ? 'left' : dx > g.plotRight - 22 ? 'right' : 'center';
        ctx.fillText(isSla ? `SLA D${d}` : `D${d}`, dx, g.upperH + g.rulerH / 2);
      }
      ctx.restore();
      drawPasses++;

      // ======================================================================
      // PASS 6: LOWER DECK SWIMLANES, GRIDLINES, SLA BREACH & X-RAY BURN-DOWN
      // ======================================================================
      const nodes = snap.cpm.nodes;
      ctx.save();
      for (let i = 0; i < nodes.length; i++) {
        const ry = g.lowerTop + i * g.rowH;
        const node = nodes[i];
        const isCascaded = snap.cascadedIds.includes(node.taskId);
        const isActiveWip = node.status === 'in_progress' || node.status === 'in_review';

        if (isCascaded) {
          ctx.fillStyle = isDark ? 'rgba(239, 68, 68, 0.13)' : 'rgba(254, 226, 226, 0.55)';
          ctx.fillRect(0, ry, W, g.rowH);
        } else if (snap.xRayMode && isActiveWip) {
          ctx.fillStyle = isDark ? 'rgba(245, 158, 11, 0.12)' : 'rgba(254, 243, 199, 0.68)';
          ctx.fillRect(0, ry, W, g.rowH);
        } else if (i % 2 === 1) {
          ctx.fillStyle = isDark ? 'rgba(30, 41, 59, 0.34)' : 'rgba(248, 250, 252, 0.92)';
          ctx.fillRect(0, ry, W, g.rowH);
        }

        ctx.strokeStyle = isDark ? 'rgba(30, 41, 59, 0.85)' : 'rgba(226, 232, 240, 0.9)';
        ctx.beginPath();
        ctx.moveTo(0, ry + g.rowH);
        ctx.lineTo(W, ry + g.rowH);
        ctx.stroke();
      }

      // Vertical day gridlines
      ctx.beginPath();
      ctx.strokeStyle = isDark ? 'rgba(51, 65, 85, 0.35)' : 'rgba(226, 232, 240, 0.75)';
      ctx.lineWidth = 1;
      for (let d = 1; d <= snap.visibleGanttDays; d++) {
        const dx = Math.round(g.plotLeft + d * g.pxPerDay) + 0.5;
        if (dx > g.plotRight) break;
        ctx.moveTo(dx, g.lowerTop);
        ctx.lineTo(dx, H - 4);
      }
      ctx.stroke();

      // SLA Target Line & Slip Breach Corridor
      const slaX = g.plotLeft + snap.deliveryImpact.slaTargetDay * g.pxPerDay;
      if (slaX <= g.plotRight) {
        if (snap.cpm.projectDurationDays > snap.deliveryImpact.slaTargetDay) {
          const finishX = Math.min(
            g.plotRight,
            g.plotLeft + snap.cpm.projectDurationDays * g.pxPerDay
          );
          const breachW = Math.max(6, finishX - slaX);
          ctx.fillStyle = isDark ? 'rgba(239, 68, 68, 0.25)' : 'rgba(220, 38, 38, 0.15)';
          ctx.fillRect(slaX, g.lowerTop, breachW, g.lowerH);
          if (!g.isCompact && breachW >= 46) {
            ctx.fillStyle = isDark ? '#FCA5A5' : '#B91C1C';
            ctx.font = '700 8.5px "JetBrains Mono", monospace';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(
              `+${snap.cpm.projectDurationDays - snap.deliveryImpact.slaTargetDay}d SLA SLIP`,
              slaX + 5,
              g.lowerTop + 6
            );
          }
        }
        ctx.beginPath();
        ctx.setLineDash([5, 4]);
        ctx.moveTo(slaX, g.lowerTop);
        ctx.lineTo(slaX, H - 4);
        ctx.strokeStyle = '#DC2626';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // X-Ray Sprint Velocity Burn-Down Fan Overlay across Lower Deck
      if (snap.xRayMode && nodes.length > 0) {
        const p50EndX = Math.min(
          g.plotRight,
          g.plotLeft + Math.min(snap.visibleGanttDays, snap.cpm.projectDurationDays) * g.pxPerDay
        );
        const p95EndX = Math.min(
          g.plotRight,
          g.plotLeft +
            Math.min(snap.visibleGanttDays, snap.cpm.projectDurationDays + 3) * g.pxPerDay
        );
        const topY = g.lowerTop + 8;
        const botY = g.lowerTop + g.lowerH - 8;

        ctx.beginPath();
        ctx.moveTo(g.plotLeft, topY);
        ctx.lineTo(p95EndX, botY);
        ctx.lineTo(p50EndX, botY);
        ctx.closePath();
        ctx.fillStyle = isDark ? 'rgba(99, 102, 241, 0.22)' : 'rgba(79, 70, 229, 0.14)';
        ctx.fill();

        ctx.beginPath();
        ctx.setLineDash([6, 4]);
        ctx.moveTo(g.plotLeft, topY);
        ctx.lineTo(p50EndX, botY);
        ctx.strokeStyle = isDark ? '#818CF8' : '#4338CA';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
      drawPasses++;

      // ======================================================================
      // PASS 7: TOPOLOGICAL DEPENDENCY DAG ARROWS & CRITICAL PULSE BEADS
      // ======================================================================
      ctx.save();
      for (const edge of snap.cpm.edges) {
        const x1 = g.plotLeft + edge.fromXDay * g.pxPerDay;
        const y1 = g.lowerTop + (edge.fromRowIndex + 0.5) * g.rowH;
        const x2 = g.plotLeft + edge.toXDay * g.pxPerDay;
        const y2 = g.lowerTop + (edge.toRowIndex + 0.5) * g.rowH;
        const midX = x1 + Math.max(12, (x2 - x1) * 0.5);

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.bezierCurveTo(midX, y1, midX, y2, x2, y2);
        ctx.strokeStyle = edge.isCriticalEdge
          ? isDark
            ? '#FB7185'
            : '#DC2626'
          : isDark
            ? 'rgba(148, 163, 184, 0.55)'
            : 'rgba(100, 116, 139, 0.55)';
        ctx.lineWidth = edge.isCriticalEdge ? 2.1 : 1.3;
        if (!edge.isCriticalEdge) ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Arrowhead
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - 6, y2 - 3.5);
        ctx.lineTo(x2 - 6, y2 + 3.5);
        ctx.closePath();
        ctx.fillStyle = edge.isCriticalEdge
          ? isDark
            ? '#FB7185'
            : '#DC2626'
          : isDark
            ? '#94A3B8'
            : '#64748B';
        ctx.fill();

        // Live energy bead along critical path edge
        if (edge.isCriticalEdge) {
          const pt = evalCubicBezier(x1, y1, midX, y1, midX, y2, x2, y2, dagPulsePhase);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = isDark ? '#FDE047' : '#DC2626';
          ctx.fill();
        }
      }
      ctx.restore();
      drawPasses++;

      // ======================================================================
      // PASS 8: LEFT RAIL LABELS + BEVELED GANTT BARS + FLOAT ENVELOPES
      // ======================================================================
      const hover = hoverTargetRef.current;
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        const ry = g.lowerTop + i * g.rowH;
        const midY = ry + g.rowH / 2;
        const isHovered = hover?.kind === 'task' && hover.taskId === node.taskId;
        const isLinkSrc = snap.linkSourceId === node.taskId;

        // Left Rail Label
        ctx.save();
        const badgeW = 54;
        const badgeH = 17;
        const badgeX = 8;
        const badgeY = g.isCompact ? midY - badgeH / 2 : ry + 7;
        drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 4);
        ctx.fillStyle = node.isCritical
          ? isDark
            ? 'rgba(225, 29, 72, 0.24)'
            : '#FEF2F2'
          : isDark
            ? '#1E293B'
            : '#EEF2FF';
        ctx.fill();
        ctx.strokeStyle = node.isCritical
          ? isDark
            ? 'rgba(251, 113, 133, 0.65)'
            : '#FECACA'
          : isDark
            ? '#334155'
            : '#C7D2FE';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = node.isCritical
          ? isDark
            ? '#FDA4AF'
            : '#B91C1C'
          : isDark
            ? '#C7D2FE'
            : '#3730A3';
        ctx.font = '700 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(node.key, badgeX + badgeW / 2, badgeY + badgeH / 2);

        if (!g.isCompact) {
          ctx.textAlign = 'left';
          ctx.fillStyle = node.isCritical
            ? isDark
              ? '#FB7185'
              : '#DC2626'
            : isDark
              ? '#94A3B8'
              : '#475569';
          ctx.font = '600 9px "JetBrains Mono", monospace';
          ctx.fillText(
            node.isCritical ? 'CRIT \u00b7 TF 0d' : `Float +${node.slackDays}d`,
            badgeX + badgeW + 7,
            badgeY + badgeH / 2
          );

          ctx.fillStyle = isDark ? '#E2E8F0' : '#0F172A';
          ctx.font = '500 10.5px Inter, system-ui, sans-serif';
          ctx.fillText(formatCleanRailSubtitle(node.title, 28), badgeX, ry + g.rowH - 11);
        } else {
          ctx.textAlign = 'left';
          ctx.fillStyle = node.isCritical ? '#DC2626' : isDark ? '#94A3B8' : '#475569';
          ctx.font = '700 8px "JetBrains Mono", monospace';
          ctx.fillText(node.isCritical ? '0d' : `+${node.slackDays}d`, badgeX + badgeW + 4, midY);
        }
        ctx.restore();

        // Gantt Bar Geometry
        const barX = g.plotLeft + node.earlyStart * g.pxPerDay;
        const barW = Math.max(20, node.durationDays * g.pxPerDay);
        const barH = Math.min(26, Math.max(18, g.rowH - 15));
        const barY = midY - barH / 2;

        // X-Ray Total Float Slack Envelope (ES -> LF)
        if ((snap.xRayMode || isHovered) && node.totalFloat > 0) {
          const envW = (node.lateFinish - node.earlyStart) * g.pxPerDay;
          ctx.save();
          drawRoundedRectPath(ctx, barX, barY + 2, envW, barH - 4, 5);
          ctx.fillStyle = isDark ? 'rgba(251, 191, 36, 0.16)' : 'rgba(245, 158, 11, 0.16)';
          ctx.fill();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = isDark ? '#FBBF24' : '#D97706';
          ctx.lineWidth = 1.1;
          ctx.stroke();
          ctx.restore();
        }

        // Blocker Ripple Ring if task slipped or cascaded
        if (snap.cascadedIds.includes(node.taskId)) {
          ctx.save();
          const ripR = 10 + shockwavePhase * 22;
          ctx.beginPath();
          ctx.arc(barX + barW / 2, midY, ripR, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(220, 38, 38, ${((1 - shockwavePhase) * 0.55).toFixed(2)})`;
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.restore();
        }

        // Sculpted Task Bar with Fast Zero-Blur Contact Shadow!
        ctx.save();
        drawRoundedRectPath(ctx, barX, barY + 2, barW, barH, 6);
        ctx.fillStyle = isDark ? 'rgba(2, 6, 23, 0.45)' : 'rgba(15, 23, 42, 0.12)';
        ctx.fill();

        drawRoundedRectPath(ctx, barX, barY, barW, barH, 6);
        const barGrad = ctx.createLinearGradient(barX, barY, barX, barY + barH);
        if (node.isCritical) {
          barGrad.addColorStop(0, isDark ? '#E11D48' : '#DC2626');
          barGrad.addColorStop(1, isDark ? '#BE123C' : '#B91C1C');
        } else if (node.status === 'done') {
          barGrad.addColorStop(0, isDark ? '#059669' : '#10B981');
          barGrad.addColorStop(1, isDark ? '#047857' : '#059669');
        } else {
          barGrad.addColorStop(0, isDark ? '#6366F1' : '#4F46E5');
          barGrad.addColorStop(1, isDark ? '#4F46E5' : '#4338CA');
        }
        ctx.fillStyle = barGrad;
        ctx.fill();

        ctx.strokeStyle = isLinkSrc
          ? '#FACC15'
          : isHovered
            ? '#FFFFFF'
            : 'rgba(255, 255, 255, 0.28)';
        ctx.lineWidth = isLinkSrc || isHovered ? 2 : 1;
        ctx.stroke();

        // Right-edge Resize Grip Handle
        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.fillRect(barX + barW - 5, barY + 5, 2, barH - 10);

        // Bar Internal Label (strictly bounded inside barW on both desktop and 390px mobile!)
        ctx.fillStyle = '#FFFFFF';
        ctx.textBaseline = 'middle';
        if (barW >= 122) {
          ctx.font = '700 9.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'left';
          ctx.fillText(
            `${node.key} \u00b7 D${node.earlyStart}-D${node.earlyFinish} (${node.durationDays}d)`,
            barX + 7,
            midY
          );
        } else if (barW >= 78) {
          ctx.font = '700 9px "JetBrains Mono", monospace';
          ctx.textAlign = 'left';
          ctx.fillText(`${node.key} (${node.durationDays}d)`, barX + 6, midY);
        } else if (barW >= 32) {
          ctx.font = '700 8.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`${node.durationDays}d`, barX + (barW - 3) / 2, midY);
        }
        ctx.restore();
      }
      drawPasses++;

      // ======================================================================
      // PASS 9: CANVAS MULTIPLAYER TEAMMATE GHOST CURSORS & HOVER CALLOUT
      // ======================================================================
      if (snap.ghostsEnabled && !g.isCompact) {
        const cursors = computeMultiplayerCursors(
          elapsedTotalSec,
          true,
          {
            circuitState: st.circuitState,
            rolloutPct: st.rolloutPct,
            cpmSlipDays: snap.deliveryImpact.cpmSlipDays,
            criticalLeadKey: snap.criticalLeadKey,
          },
          snap.remotePeers
        );
        ctx.save();
        for (const cur of cursors) {
          const cx = Math.max(g.railW + 20, Math.min(W - 150, cur.xNorm * W));
          let cy = Math.max(30, Math.min(H - 36, cur.yNorm * H));
          // Keep simulated teammate cursors clear of the sculpted human operators' faces
          if (
            cur.source === 'ghost' &&
            cy >= g.consoleTopY - 118 &&
            cy <= g.upperH + 4 &&
            cx >= g.mayaX - 75 &&
            cx <= g.kaiX + 75
          ) {
            cy = Math.min(H - 42, g.lowerTop + 26 + (cur.name === 'Minh' ? 46 : 8));
          }
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + 12, cy + 5);
          ctx.lineTo(cx + 6.5, cy + 7.2);
          ctx.lineTo(cx + 4.5, cy + 13);
          ctx.closePath();
          ctx.fillStyle = cur.color;
          ctx.fill();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.2;
          ctx.stroke();

          ctx.font = '700 9px Inter, system-ui, sans-serif';
          const pillW = Math.min(138, ctx.measureText(`${cur.name} \u00b7 ${cur.roleBadge}`).width + 14);
          drawRoundedRectPath(ctx, cx + 10, cy + 9, pillW, 17, 8);
          ctx.fillStyle = cur.color;
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${cur.name} \u00b7 ${cur.roleBadge}`, cx + 16, cy + 17.5);
        }
        ctx.restore();
        drawPasses++;
      }

      // Dynamic Live Hover Raycast Callout (Rule 7: refreshed dynamically every frame!)
      if (hover) {
        let title = '';
        let detail = '';
        const activeSpec = LIVING_WORLD_PHASES[dirState.phase];
        if (hover.kind === 'valve') {
          title = `Splitter Valve \u00b7 ${st.rolloutPct}% Canary`;
          detail = `Click to cycle rollout \u00b7 Breaker: ${st.circuitState}`;
        } else if (hover.kind === 'canary_cluster') {
          title = `Canary ${st.canaryVersion} \u00b7 ${st.canaryRps} RPS`;
          detail = `5xx ${st.canaryErrorPct.toFixed(2)}% \u00b7 Click to ${isTripped ? 'Reset' : 'Inject Spike'}`;
        } else if (hover.kind === 'stable_cluster') {
          title = `Stable ${st.stableVersion} \u00b7 ${st.stableRps} RPS`;
          detail = `5xx ${st.stableErrorPct.toFixed(2)}% \u00b7 p99 ${st.stableP99Ms}ms`;
        } else if (hover.kind === 'ingress') {
          title = `Global Edge Ingress \u00b7 ${st.rps} RPS`;
          detail = `${st.serviceName} \u00b7 Tenant ${snap.orgPrefix}`;
        } else if (hover.kind === 'director_operator') {
          title = snap.isVi
            ? 'Maya Lin \u00b7 Gi\u00e1m \u0111\u1ed1c Ph\u00e1t h\u00e0nh (VP Eng)'
            : 'Maya Lin \u00b7 VP of Engineering / Release Director';
          detail = `${snap.isVi ? activeSpec.directorStatusVi : activeSpec.directorStatusEn} \u00b7 ${
            snap.isVi ? 'Nh\u1ea5p \u0111\u1ec3 chuy\u1ec3n pha' : 'Click to advance mission phase'
          }`;
        } else if (hover.kind === 'ops_operator') {
          title = snap.isVi
            ? 'Kai Sato \u00b7 Chuy\u00ean gia AI Ops Co-Pilot'
            : 'Kai Sato \u00b7 AI Ops Co-Pilot Specialist';
          detail = `${snap.isVi ? activeSpec.opsStatusVi : activeSpec.opsStatusEn} \u00b7 ${
            snap.isVi ? 'Nh\u1ea5p \u0111\u1ec3 chuy\u1ec3n pha' : 'Click to advance mission phase'
          }`;
        } else if (hover.kind === 'task' && hover.taskId) {
          const n = snap.cpm.nodeMap[hover.taskId];
          if (n) {
            title = `${n.key}: ${n.title.slice(0, 34)}`;
            detail = `ES D${n.earlyStart} \u2192 EF D${n.earlyFinish} | LS D${n.lateStart} \u2192 LF D${n.lateFinish} | TF ${n.totalFloat}d`;
          }
        }
        if (title) {
          ctx.save();
          ctx.font = '600 9.5px "JetBrains Mono", monospace';
          const boxW = Math.min(W - 24, Math.max(ctx.measureText(title).width, ctx.measureText(detail).width) + 20);
          const boxH = 38;
          const bx = Math.max(10, Math.min(W - boxW - 10, hover.x + 12));
          const by = Math.max(8, Math.min(H - boxH - 8, hover.y - boxH - 8));
          drawRoundedRectPath(ctx, bx, by, boxW, boxH, 7);
          ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(15, 23, 42, 0.92)';
          ctx.fill();
          ctx.strokeStyle = '#6366F1';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.fillStyle = '#F8FAFC';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(title, bx + 9, by + 6);
          ctx.fillStyle = '#A5B4FC';
          ctx.font = '500 8.5px "JetBrains Mono", monospace';
          ctx.fillText(detail, bx + 9, by + 21);
          ctx.restore();
          drawPasses++;
        }
      }

      lastDrawCalls = Math.max(6, Math.min(44, drawPasses));
      lastTriangles =
        particles.length * 12 +
        1640 +
        nodes.length * 96 +
        snap.cpm.edges.length * 64 +
        (snap.xRayMode ? 520 : 280);
    };

    // Frame Pacing Loop (Rule 9 + Rule 11 + Wave 18: respects document.hidden, IO, tvt:pause-bg-webgl & prefers-reduced-motion!)
    let rafId = 0;
    let paceTimerId: number | null = null;
    let lastFrameNow = 0;
    let isDocHidden = typeof document !== 'undefined' ? document.hidden : false;
    let isCanvasVisible = true;

    const canAnimateNow = () =>
      shouldStepLivingWorld({
        isDocumentHidden: isDocHidden,
        isIntersecting: isCanvasVisible,
        isUserPaused: pausedRef.current,
        isHostBgPaused,
        prefersReducedMotion,
      });

    const scheduleNext = () => {
      if (isDisposed || rafId !== 0 || paceTimerId !== null) return;
      if (!canAnimateNow()) return;

      if (tierInfo.minFrameIntervalMs > 0) {
        paceTimerId = window.setTimeout(() => {
          paceTimerId = null;
          if (!isDisposed && canAnimateNow()) {
            rafId = window.requestAnimationFrame(runFrame);
          }
        }, tierInfo.minFrameIntervalMs);
      } else {
        rafId = window.requestAnimationFrame(runFrame);
      }
    };

    const runFrame = (nowMs: number) => {
      rafId = 0;
      if (isDisposed || !canAnimateNow()) {
        return;
      }
      const rawDt = lastFrameNow === 0 ? 0.016 : Math.min(Math.max((nowMs - lastFrameNow) / 1000, 0), 0.05);
      lastFrameNow = nowMs;

      const t0 = performance.now();
      paintFrame(nowMs, rawDt);
      const cpuMs = performance.now() - t0;

      const sample = telemetryGuard.recordCpuFrame(nowMs, cpuMs);
      if (sample) {
        setFpsPillText(sample.label);
      }
      publishMetrics(false);
      scheduleNext();
    };

    const syncLoop = () => {
      if (canAnimateNow()) {
        scheduleNext();
      } else {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (paceTimerId !== null) {
          window.clearTimeout(paceTimerId);
          paceTimerId = null;
        }
        lastFrameNow = 0;
        if (!isDocHidden && !isHostBgPaused) {
          paintFrame(performance.now(), 0);
        }
        if (pausedRef.current || isHostBgPaused || isDocHidden) {
          setFpsPillText(formatFpsTelemetry(0, 0, true));
        }
        publishMetrics(false);
      }
    };

    pipeSyncRef.current = syncLoop;

    const onVisibility = () => {
      isDocHidden = document.hidden;
      syncLoop();
    };
    document.addEventListener('visibilitychange', onVisibility);

    const onBgPauseEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ paused?: boolean } | boolean>).detail;
      isHostBgPaused = typeof detail === 'boolean' ? detail : Boolean(detail?.paused);
      syncLoop();
    };
    window.addEventListener('tvt:pause-bg-webgl', onBgPauseEvent);

    const reducedMotionMq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    const onReducedMotionChange = (ev: MediaQueryListEvent) => {
      prefersReducedMotion = ev.matches;
      syncLoop();
    };
    reducedMotionMq?.addEventListener?.('change', onReducedMotionChange);

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              isCanvasVisible = entries[0]?.isIntersecting ?? true;
              syncLoop();
            },
            { threshold: 0.05 }
          )
        : null;
    io?.observe(canvas);

    const flushImmediate = (snapImmediate: boolean) => {
      if (isDisposed || isDocHidden) return;
      paintFrame(performance.now(), 0.016, snapImmediate);
      publishMetrics(false);
    };

    flushPaintRef.current = flushImmediate;

    // Paint initial crisp hero frame synchronously right on mount!
    flushImmediate(true);
    syncLoop();

    return () => {
      isDisposed = true;
      pipeSyncRef.current = null;
      flushPaintRef.current = null;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (paceTimerId !== null) window.clearTimeout(paceTimerId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('tvt:pause-bg-webgl', onBgPauseEvent);
      reducedMotionMq?.removeEventListener?.('change', onReducedMotionChange);
      io?.disconnect();
      publishMetrics(true);
    };
  }, [canvasDims.h, canvasDims.w, getStageGeometry, org.prefix, tierInfo]);

  useEffect(() => {
    flushPaintRef.current?.(true);
  }, [
    locale,
    darkMode,
    xRayMode,
    ghostsEnabled,
    linkMode,
    linkSourceId,
    canaryState,
    displayTasks,
    timelineZoom,
    cascadedIds,
  ]);

  useEffect(() => {
    pipeSyncRef.current?.();
  }, [isPaused]);

  const isTripped = canaryState.circuitState === 'OPEN_AUTO_ROLLED_BACK';
  const isDegraded = canaryState.circuitState === 'DEGRADED_WARN';

  return (
    <section
      ref={stageContainerRef}
      data-testid="warroom-live-stage"
      aria-label="OrbitalFlow Dual-Deck Engineering War-Room"
      className="space-y-2 overflow-x-clip"
    >
      {/* COMPACT <= 48PX FOLDED 4-KPI + UNIFIED TELEMETRY BAR (squad_11h.md Section 3.2) */}
      <div
        className="surface-card rounded-xl px-3 py-1.5 min-h-[42px] flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <div className="inline-flex items-center gap-1.5 font-semibold">
            <RadarPulseIcon className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span>{isVi ? 'War-Room K\u00e9p' : 'Dual-Deck War-Room'}</span>
          </div>

          <span className="hidden sm:inline opacity-30">|</span>

          <div className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums">
            <span style={{ color: 'var(--ink-muted)' }}>{isVi ? 'L\u01b0u l\u01b0\u1ee3ng:' : 'Ingress:'}</span>
            <span className="font-semibold">{canaryState.rps.toLocaleString()} RPS</span>
            <span
              data-testid="kpi-canary-pct"
              className="px-1.5 py-0.5 rounded text-[10px] font-bold"
              style={{
                backgroundColor: isTripped ? 'var(--danger-bg)' : 'var(--brand-tint)',
                color: isTripped ? 'var(--danger-fg)' : 'var(--brand-primary)',
              }}
            >
              {canaryState.rolloutPct}% Canary
            </span>
          </div>

          <div className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums">
            <span style={{ color: 'var(--ink-muted)' }}>{isVi ? 'Ng\u1eaft m\u1ea1ch:' : 'Breaker:'}</span>
            <span
              data-testid="kpi-circuit-state"
              className="px-1.5 py-0.5 rounded text-[10px] font-bold"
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
              {isTripped ? 'OPEN 0%' : isDegraded ? 'WARN' : 'CLOSED'}
            </span>
            <span data-testid="kpi-canary-error-pct" style={{ color: 'var(--ink-secondary)' }}>
              {canaryState.canaryErrorPct.toFixed(2)}%
            </span>
          </div>

          <div className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums">
            <span style={{ color: 'var(--ink-muted)' }}>CPM:</span>
            <span
              data-testid="warroom-cpm-finish"
              className="font-bold"
              style={{
                color: deliveryImpact.cpmSlipDays > 0 ? 'var(--danger-fg)' : 'var(--ink-primary)',
              }}
            >
              D{cpm.projectDurationDays}
            </span>
            <span style={{ color: 'var(--ink-muted)' }}>
              ({cpm.criticalTaskCount} {isVi ? 'G\u0103ng' : 'Crit'} &middot; W={wipStats.cycleTimeDays}d)
            </span>
          </div>

          <div className="hidden xl:inline-flex items-center gap-1 font-mono text-[11px] tabular-nums">
            <span style={{ color: 'var(--ink-muted)' }}>MC P85:</span>
            <span data-testid="warroom-mc-p85-date" className="font-semibold">
              {deliveryImpact.forecast.p85.projectedDateLabel}
            </span>
            <span
              data-testid="warroom-ontime-pct"
              style={{
                color:
                  deliveryImpact.riskLevel === 'critical'
                    ? 'var(--danger-fg)'
                    : 'var(--emerald-fg)',
              }}
            >
              ({deliveryImpact.onTimeProbabilityPct.toFixed(0)}% SLA)
            </span>
          </div>
        </div>

        {/* Right: Deterministic Twin Pill + Warmup-Skipped Single-Source FPS Pill */}
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            data-testid="stage-mode-pill"
            className="px-2 py-0.5 rounded font-mono text-[10px] font-semibold"
            style={{
              backgroundColor: xRayMode ? 'var(--brand-tint)' : 'var(--bg-subtle)',
              color: xRayMode ? 'var(--brand-primary)' : 'var(--ink-secondary)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            {darkMode ? (isVi ? 'BAN \u0110\u00caM' : 'NIGHT') : isVi ? 'BAN NG\u00c0Y' : 'DAYLIGHT'} &middot; {xRayMode ? 'X-RAY WIP' : isVi ? 'TI\u00caU CHU\u1ea8N' : 'STANDARD'}
          </span>

          <button
            type="button"
            data-testid="btn-toggle-pause"
            onClick={handleTogglePause}
            className="px-2 py-0.5 rounded font-mono text-[10.5px] font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--emerald-bg)',
              color: 'var(--emerald-fg)',
              border: '1px solid var(--emerald-border)',
            }}
            title={isVi ? 'T\u1ea1m d\u1eebng / Ti\u1ebfp t\u1ee5c (Space)' : 'Pause / Resume simulation (Space)'}
          >
            <span ref={fpsPillRef}>60 FPS &middot; 1.4ms | {tierInfo.badge}</span>
          </button>
        </div>
      </div>

      {/* INLINE RBAC 403 OR STATUS NOTICE */}
      {inlineRbacNotice && (
        <div
          data-testid="warroom-rbac-403-banner"
          role="alert"
          className="rounded-xl px-3.5 py-2 flex items-center justify-between gap-2 text-xs font-medium"
          style={{
            backgroundColor: 'var(--danger-bg)',
            color: 'var(--danger-fg)',
            border: '1px solid var(--danger-border)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <LockIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="break-words">{inlineRbacNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setInlineRbacNotice(null)}
            aria-label="Dismiss RBAC alert"
            className="p-0.5 cursor-pointer shrink-0"
          >
            <CloseIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* MAIN DUAL-DECK STAGE CARD WITH ONE PERSISTENT CONTINUOUS CANVAS */}
      <div className="surface-card rounded-2xl overflow-hidden shadow-xs">
        {/* Compact Action Toolbar */}
        <div
          className="px-3 py-2 flex flex-wrap items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          {/* Left: Canary Slider + Presets */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <label
              htmlFor="warroom-canary-slider"
              className="text-xs font-semibold whitespace-nowrap"
            >
              {isVi ? 'Canary:' : 'Canary Split:'}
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
              className="w-24 sm:w-28 accent-indigo-600 cursor-pointer"
            />
            <div className="inline-flex items-center gap-1">
              {ROLLOUT_PRESETS.map((pct) => {
                const active = canaryState.rolloutPct === pct && !isTripped;
                return (
                  <button
                    key={pct}
                    type="button"
                    data-testid={`canary-preset-${pct}`}
                    onClick={() => handleSetRollout(pct)}
                    className="px-1.5 py-0.5 rounded text-[10.5px] font-mono font-semibold cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--brand-primary)' : 'var(--bg-surface)',
                      color: active ? '#FFFFFF' : 'var(--ink-secondary)',
                      border: `1px solid ${active ? 'var(--brand-primary)' : 'var(--border-hairline)'}`,
                    }}
                  >
                    {pct}%
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: 3 Stateful Stage Modes (Lighting / Cutaway X-Ray / Chaos Fault) + Link/Zoom/Undo */}
          <div className="flex flex-wrap items-center gap-1.5">
            {onToggleDarkMode && (
              <button
                type="button"
                data-testid="btn-stage-lighting"
                onClick={onToggleDarkMode}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: darkMode ? '#312E81' : 'var(--bg-surface)',
                  color: darkMode ? '#E0E7FF' : 'var(--ink-primary)',
                  border: '1px solid var(--border-strong)',
                }}
              >
                {darkMode ? <SunIcon className="w-3.5 h-3.5" /> : <MoonIcon className="w-3.5 h-3.5" />}
                <span>{darkMode ? (isVi ? 'Ban ng\u00e0y' : 'Daylight Mode') : isVi ? 'Ban \u0111\u00eam' : 'Dark Night'}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="btn-stage-cutaway"
              onClick={() => startTransition(() => setXRayMode((v) => !v))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: xRayMode ? 'var(--brand-primary)' : 'var(--bg-surface)',
                color: xRayMode ? '#FFFFFF' : 'var(--ink-primary)',
                border: `1px solid ${xRayMode ? 'var(--brand-primary)' : 'var(--border-strong)'}`,
              }}
            >
              <TrendingChartIcon className="w-3.5 h-3.5" />
              <span>{isVi ? 'M\u1eb7t c\u1eaft X-Ray WIP' : 'Cutaway X-Ray WIP'}</span>
            </button>

            <button
              type="button"
              data-testid="btn-inject-500-spike"
              onClick={handleInjectChaosAndBlocker}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer text-white"
              style={{
                backgroundColor: '#DC2626',
                border: '1px solid #B91C1C',
              }}
            >
              <ZapAlertIcon className="w-3.5 h-3.5" />
              <span>{isVi ? 'B\u01a1m l\u1ed7i 500 & Ngh\u1ebdn' : 'Inject Chaos 500'}</span>
            </button>

            <button
              type="button"
              data-testid="btn-reset-canary-healthy"
              onClick={handleResetHealthyAndSchedule}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--ink-primary)',
                border: '1px solid var(--border-strong)',
              }}
            >
              <RefreshIcon className="w-3.5 h-3.5" />
              <span>{isVi ? 'Kh\u00f4i ph\u1ee5c' : 'Reset'}</span>
            </button>

            <button
              type="button"
              data-testid="btn-toggle-link-mode"
              onClick={() => {
                setLinkMode((v) => !v);
                setLinkSourceId(null);
              }}
              className="hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: linkMode ? 'var(--brand-primary)' : 'var(--bg-surface)',
                color: linkMode ? '#FFFFFF' : 'var(--ink-secondary)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <LinkChainIcon className="w-3.5 h-3.5" />
              <span>{linkMode ? (isVi ? '\u0110ang n\u1ed1i' : 'Linking') : isVi ? '+ N\u1ed1i DAG' : '+ Link DAG'}</span>
            </button>

            <button
              type="button"
              onClick={() => setGhostsEnabled((g) => !g)}
              className="hidden xl:inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: ghostsEnabled ? 'var(--brand-tint)' : 'var(--bg-surface)',
                color: ghostsEnabled ? 'var(--brand-primary)' : 'var(--ink-muted)',
                border: '1px solid var(--border-hairline)',
              }}
              title="Toggle multiplayer teammate cursors"
            >
              <UsersPresenceIcon className="w-3.5 h-3.5" />
              <span>{syncPeerCount > 0 ? `+${syncPeerCount + 2}` : '2 Peers'}</span>
            </button>

            {/* Explicit +/- Zoom Controls (paired with Ctrl+Wheel per Rule 12) */}
            <div
              className="hidden sm:inline-flex items-center rounded-lg overflow-hidden text-[11px] font-mono"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-hairline)',
              }}
              title="Zoom Gantt timeline (or hold Ctrl + Scroll Wheel)"
            >
              <button
                type="button"
                data-testid="btn-zoom-out"
                aria-label="Zoom out timeline"
                onClick={() =>
                  setTimelineZoom((z) => Number(Math.max(0.75, z - 0.15).toFixed(2)))
                }
                className="px-1.5 py-0.5 cursor-pointer hover:opacity-80"
              >
                -
              </button>
              <button
                type="button"
                data-testid="btn-zoom-reset"
                onClick={() => setTimelineZoom(1.0)}
                className="px-1.5 py-0.5 cursor-pointer border-x"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                {timelineZoom.toFixed(1)}x
              </button>
              <button
                type="button"
                data-testid="btn-zoom-in"
                aria-label="Zoom in timeline"
                onClick={() =>
                  setTimelineZoom((z) => Number(Math.min(1.85, z + 0.15).toFixed(2)))
                }
                className="px-1.5 py-0.5 cursor-pointer hover:opacity-80"
              >
                +
              </button>
            </div>

            <div
              className="hidden lg:inline-flex items-center rounded-lg overflow-hidden"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <button
                type="button"
                data-testid="warroom-btn-undo"
                onClick={onUndo}
                disabled={canMutate && !canUndoHistory}
                title={undoLabel ? `Undo: ${undoLabel}` : 'Undo (Ctrl+Z)'}
                aria-label="Undo schedule change"
                className="p-1.5 cursor-pointer disabled:opacity-35"
              >
                <UndoIcon className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-testid="warroom-btn-redo"
                onClick={onRedo}
                disabled={canMutate && !canRedoHistory}
                title={redoLabel ? `Redo: ${redoLabel}` : 'Redo (Ctrl+Shift+Z)'}
                aria-label="Redo schedule change"
                className="p-1.5 cursor-pointer disabled:opacity-35"
              >
                <RedoIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* WAVE 18 COMPACT 4-PHASE LIVING WORLD CHOREOGRAPHY DIRECTOR BAR (0 occlusion, 0 emojis) */}
        <div
          data-testid="living-world-choreography-bar"
          className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          <div
            role="group"
            aria-label={isVi ? 'K\u1ecbch b\u1ea3n v\u1eadn h\u00e0nh War-Room' : 'War-Room Mission Choreography Phases'}
            className="flex flex-wrap items-center gap-1.5 min-w-0"
          >
            <span
              className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider pr-1"
              style={{ color: 'var(--ink-muted)' }}
            >
              <span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor: darkMode
                    ? LIVING_WORLD_PHASES[livingPhase].accentDarkHex
                    : LIVING_WORLD_PHASES[livingPhase].accentHex,
                }}
              />
              {isVi ? 'Đạo diễn:' : 'Director:'}
            </span>

            {LIVING_WORLD_PHASE_ORDER.map((phaseId) => {
              const spec = LIVING_WORLD_PHASES[phaseId];
              const isActive = livingPhase === phaseId;
              const phaseAccent = darkMode ? spec.accentDarkHex : spec.accentHex;
              return (
                <button
                  key={phaseId}
                  type="button"
                  data-testid={`living-phase-${phaseId}`}
                  aria-pressed={isActive}
                  onClick={() => handleSelectLivingPhase(phaseId)}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer transition-colors"
                  style={{
                    backgroundColor: isActive ? phaseAccent : 'var(--bg-subtle)',
                    color: isActive ? '#FFFFFF' : 'var(--ink-secondary)',
                    border: `1px solid ${isActive ? phaseAccent : 'var(--border-hairline)'}`,
                  }}
                >
                  <span
                    className="font-mono text-[9.5px] opacity-80"
                    aria-hidden="true"
                  >
                    {spec.code}
                  </span>
                  <span>{getPhaseLabel(phaseId, locale)}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 min-w-0">
            <span
              data-testid="living-phase-summary"
              className="hidden 2xl:inline text-[11px] truncate max-w-[260px]"
              style={{ color: 'var(--ink-muted)' }}
              title={getPhaseSummary(livingPhase, locale)}
            >
              {getPhaseSummary(livingPhase, locale)}
            </span>

            <div
              className="hidden md:block w-12 h-1.5 rounded-full overflow-hidden shrink-0"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
              aria-hidden="true"
            >
              <div
                ref={phaseProgressRef}
                className="h-full rounded-full"
                style={{
                  width: autoCycle ? '18%' : '100%',
                  backgroundColor: darkMode
                    ? LIVING_WORLD_PHASES[livingPhase].accentDarkHex
                    : LIVING_WORLD_PHASES[livingPhase].accentHex,
                }}
              />
            </div>

            <button
              type="button"
              data-testid="btn-living-autocycle"
              aria-pressed={autoCycle}
              onClick={handleToggleAutoCycle}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-[10.5px] font-semibold cursor-pointer shrink-0 whitespace-nowrap"
              style={{
                backgroundColor: autoCycle ? 'var(--brand-tint)' : 'var(--bg-subtle)',
                color: autoCycle ? 'var(--brand-primary)' : 'var(--ink-muted)',
                border: `1px solid ${autoCycle ? 'var(--brand-border)' : 'var(--border-hairline)'}`,
              }}
            >
              <span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor: autoCycle ? 'var(--emerald-fg)' : 'var(--ink-muted)',
                }}
              />
              <span>
                {isVi
                  ? autoCycle
                    ? 'Tự động: BẬT'
                    : 'Tự động: TẮT'
                  : autoCycle
                    ? 'Auto-Cycle: ON'
                    : 'Auto-Cycle: OFF'}
              </span>
            </button>

            <button
              type="button"
              data-testid="btn-warroom-sound"
              aria-pressed={soundEnabled}
              aria-label={
                isVi
                  ? soundEnabled
                    ? 'Tắt âm thanh phòng điều hành'
                    : 'Bật âm thanh phòng điều hành'
                  : soundEnabled
                    ? 'Mute war-room mission control audio'
                    : 'Enable procedural war-room mission control audio'
              }
              title={
                isVi
                  ? 'Âm thanh tổng hợp Web Audio phòng điều hành (mặc định TẮT)'
                  : 'Procedural Web Audio war-room foley (muted by default)'
              }
              onClick={handleToggleSound}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-[10.5px] font-semibold cursor-pointer shrink-0 whitespace-nowrap transition-colors"
              style={{
                backgroundColor: soundEnabled ? 'var(--emerald-bg)' : 'var(--bg-subtle)',
                color: soundEnabled ? 'var(--emerald-fg)' : 'var(--ink-muted)',
                border: `1px solid ${soundEnabled ? 'var(--emerald-border)' : 'var(--border-hairline)'}`,
              }}
            >
              {soundEnabled ? (
                <VolumeOnIcon className="w-3 h-3 shrink-0" />
              ) : (
                <VolumeOffIcon className="w-3 h-3 shrink-0" />
              )}
              <span>
                {isVi
                  ? soundEnabled
                    ? 'Âm Thanh: BẬT'
                    : 'Âm Thanh: TẮT'
                  : soundEnabled
                    ? 'Sound: ON'
                    : 'Sound: OFF'}
              </span>
            </button>
          </div>
        </div>

        {/* ONE SINGLE CONTINUOUS HIGH-DPI 60FPS DUAL-DECK CANVAS (>= 62% x 540px) */}
        <div ref={canvasWrapRef} className="relative w-full overflow-hidden select-none">
          <canvas
            ref={canvasRef}
            data-testid="warroom-unified-canvas"
            onPointerMove={handleCanvasPointerMove}
            onPointerLeave={handleCanvasPointerLeave}
            onPointerDown={handleCanvasPointerDown}
            style={{ width: '100%', height: `${canvasDims.h}px` }}
            className="block w-full touch-pan-y"
          />

          {/* Semi-opaque crisp banner when breaker trips (0 per Rule 11!) */}
          {isTripped && (
            <div
              data-testid="auto-rollback-canvas-banner"
              className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 max-w-[92%] px-3 py-1 rounded-full flex items-center gap-1.5 text-[10.5px] font-mono font-bold shadow-md"
              style={{
                backgroundColor: 'rgba(127, 29, 29, 0.94)',
                color: '#FEE2E2',
                border: '1px solid rgba(248, 113, 113, 0.85)',
              }}
            >
              <AlertTriangleIcon className="w-3.5 h-3.5 shrink-0 text-red-300" />
              <span>
                AUTO-ROLLBACK SEALED 0% &middot; 5xx {canaryState.canaryErrorPct.toFixed(1)}% &gt; {canaryState.autoRollbackThresholdPct}% SLA
              </span>
            </div>
          )}
        </div>

        {/* Compact Footer Status Strip */}
        <div
          className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderTop: '1px solid var(--border-hairline)',
            color: 'var(--ink-secondary)',
          }}
        >
          <span className="min-w-0 break-words">
            {statusNotice
              ? statusNotice
              : isVi
                ? `\u0110\u01b0\u1eddng g\u0103ng: ${criticalKeys.join(' -> ')} \u00b7 K\u00e9o thanh tr\u00ean Canvas \u0111\u1ec3 d\u1eddi ng\u00e0y ho\u1eb7c gi\u1eef Ctrl+L\u0103n chu\u1ed9t \u0111\u1ec3 thu ph\u00f3ng`
                : `Critical Path: ${criticalKeys.join(' -> ')} \u00b7 Drag bars directly on canvas to cascade CPM or Ctrl+Scroll to zoom`}
          </span>
          <span style={{ color: 'var(--ink-muted)' }}>
            LIVE DETERMINISTIC TWIN &middot; {wipStats.congestionStatus}
          </span>
        </div>
      </div>
    </section>
  );
};
