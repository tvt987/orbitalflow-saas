import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OrgBillingState } from './components/BillingUsageView';
import { CommandPalette } from './components/CommandPalette';
import { AlertTriangleIcon, CheckCircleIcon, CloseIcon } from './components/Icons';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import {
  INITIAL_AUDIT_SEED,
  INITIAL_TASKS_BY_ORG,
  ORGANIZATIONS,
  buildInitialApiKeys,
  buildInitialWebhooks,
} from './data/seedData';
import {
  type AuditCategory,
  type AuditLedgerEntry,
  type AuditOutcome,
  appendAuditEntry,
  exportAuditCsv,
  loadAuditLedger,
  saveAuditLedger,
  verifyAuditChain,
} from './engines/auditLedgerEngine';
import type { FeatureFlagConfig } from './engines/featureFlagsEngine';
import {
  type MultiTabSyncClient,
  createMultiTabSyncClient,
} from './engines/multiTabSyncEngine';
import {
  type PolicyEvaluation,
  type RbacRole,
  canPerform,
  formatHttp403GuardMessage,
  getRoleDisplayLabel,
} from './engines/rbacEngine';
import type { SprintTask } from './engines/sprintGanttEngine';
import {
  type UndoStack,
  canRedo,
  canUndo,
  createUndoStack,
  getRedoLabel,
  getUndoLabel,
  pushSnapshot,
  redoSnapshot,
  replacePresentWithoutHistory,
  undoSnapshot,
} from './engines/undoStackEngine';
import type { ScopedApiKeyRecord, WebhookDeliveryRecord } from './engines/webhookCryptoEngine';
import {
  type WebhookDlqEvent,
  buildInitialDlqEvents,
  replayAllDlqEvents,
  replayDlqEvent,
} from './engines/webhookDlqEngine';
import type { CanaryPipeState, RemotePeerCursorInput } from './engines/warRoomLiveEngine';
import { MODULE_TAB_ORDER, resolveOrbitalShortcut } from './engines/studioMotion';
import { type Locale, type ModuleId, TRANSLATIONS } from './i18n/translations';

// Code-split workspace modules via React.lazy so initial entry JS stays lean (< 95 kB)
const WarRoomLiveStage = React.lazy(() =>
  import('./components/WarRoomLiveStage').then((m) => ({ default: m.WarRoomLiveStage }))
);
const SprintBoardGanttView = React.lazy(() =>
  import('./components/SprintBoardGanttView').then((m) => ({ default: m.SprintBoardGanttView }))
);
const MonteCarloForecastView = React.lazy(() =>
  import('./components/MonteCarloForecastView').then((m) => ({ default: m.MonteCarloForecastView }))
);
const FeatureFlagsExperimentLab = React.lazy(() =>
  import('./components/FeatureFlagsExperimentLab').then((m) => ({
    default: m.FeatureFlagsExperimentLab,
  }))
);
const WebhookDlqConsole = React.lazy(() =>
  import('./components/WebhookDlqConsole').then((m) => ({ default: m.WebhookDlqConsole }))
);
const BillingUsageView = React.lazy(() =>
  import('./components/BillingUsageView').then((m) => ({ default: m.BillingUsageView }))
);
const ApiWebhooksView = React.lazy(() =>
  import('./components/ApiWebhooksView').then((m) => ({ default: m.ApiWebhooksView }))
);
const RbacAuditView = React.lazy(() =>
  import('./components/RbacAuditView').then((m) => ({ default: m.RbacAuditView }))
);
const ArchitectureProofView = React.lazy(() =>
  import('./components/ArchitectureProofView').then((m) => ({ default: m.ArchitectureProofView }))
);

interface ToastBanner {
  id: number;
  tone: 'denied' | 'info';
  message: string;
}

const ModuleLoadingFallback: React.FC = () => (
  <div className="surface-card rounded-xl p-6 space-y-4 animate-pulse" aria-busy="true">
    <div className="h-5 w-48 rounded" style={{ backgroundColor: 'var(--bg-subtle)' }} />
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {[0, 1, 2, 3].map((idx) => (
        <div key={idx} className="h-20 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }} />
      ))}
    </div>
    <div className="h-56 rounded-xl" style={{ backgroundColor: 'var(--bg-subtle)' }} />
  </div>
);

function buildInitialBillingByOrg(): Record<string, OrgBillingState> {
  const map: Record<string, OrgBillingState> = {};
  for (const org of ORGANIZATIONS) {
    map[org.id] = {
      planId: org.planId,
      currentSeats: org.currentSeats,
      targetSeats: org.targetSeats,
      daysRemaining: org.daysRemaining,
      apiCallsCount: org.apiCallsCount,
      taxRatePercent: org.taxRatePercent,
      taxLabel: org.taxLabel,
      couponCode: org.defaultCoupon,
    };
  }
  return map;
}

function buildInitialTaskHistoryByOrg(): Record<string, UndoStack<SprintTask[]>> {
  const map: Record<string, UndoStack<SprintTask[]>> = {};
  for (const org of ORGANIZATIONS) {
    map[org.id] = createUndoStack<SprintTask[]>(
      INITIAL_TASKS_BY_ORG[org.id] ?? [],
      40,
      'Initial sprint snapshot'
    );
  }
  return map;
}

export const App: React.FC = () => {
  const [locale, setLocale] = useState<Locale>('en');
  const [darkMode, setDarkMode] = useState(false); // Default: Crisp Daylight!
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [warRoomPaused, setWarRoomPaused] = useState(false);
  const [warRoomResetTick, setWarRoomResetTick] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const [activeOrgId, setActiveOrgId] = useState<string>(ORGANIZATIONS[0].id);
  const [activeRole, setActiveRole] = useState<RbacRole>('Owner');
  const [activeModule, setActiveModule] = useState<ModuleId>('warroom');

  const [taskHistoryByOrg, setTaskHistoryByOrg] = useState<
    Record<string, UndoStack<SprintTask[]>>
  >(buildInitialTaskHistoryByOrg);

  const [canaryByOrg, setCanaryByOrg] = useState<Record<string, CanaryPipeState>>({});
  const [remotePeerCursors, setRemotePeerCursors] = useState<
    Record<string, RemotePeerCursorInput & { updatedAt: number }>
  >({});

  const [billingByOrg, setBillingByOrg] = useState<Record<string, OrgBillingState>>(
    buildInitialBillingByOrg
  );
  const [apiKeys, setApiKeys] = useState<ScopedApiKeyRecord[]>(buildInitialApiKeys);
  const [webhooks, setWebhooks] = useState<WebhookDeliveryRecord[]>(buildInitialWebhooks);
  const [dlqEvents, setDlqEvents] = useState<WebhookDlqEvent[]>(buildInitialDlqEvents);
  const [persistedFlags, setPersistedFlags] = useState<FeatureFlagConfig[] | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditLedgerEntry[]>(() =>
    loadAuditLedger(INITIAL_AUDIT_SEED)
  );
  const [toast, setToast] = useState<ToastBanner | null>(null);

  // Real-time multi-tab BroadcastChannel state
  const syncClientRef = useRef<MultiTabSyncClient | null>(null);
  const [syncSupported, setSyncSupported] = useState(false);
  const [syncPeerCount, setSyncPeerCount] = useState(0);
  const [lastSyncPulseAt, setLastSyncPulseAt] = useState(0);

  const t = TRANSLATIONS[locale];
  const activeOrg = useMemo(
    () => ORGANIZATIONS.find((o) => o.id === activeOrgId) ?? ORGANIZATIONS[0],
    [activeOrgId]
  );

  const activeTaskStack =
    taskHistoryByOrg[activeOrg.id] ??
    createUndoStack<SprintTask[]>(INITIAL_TASKS_BY_ORG[activeOrg.id] ?? [], 40);
  const activeTasks = activeTaskStack.present.state;

  const auditReport = useMemo(() => verifyAuditChain(auditEntries), [auditEntries]);

  const activeOrgDlqPendingCount = useMemo(
    () => dlqEvents.filter((ev) => ev.orgId === activeOrg.id && ev.queueStatus === 'dlq').length,
    [dlqEvents, activeOrg.id]
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    saveAuditLedger(auditEntries);
  }, [auditEntries]);

  const showToast = useCallback((tone: 'denied' | 'info', message: string) => {
    setToast({ id: Date.now(), tone, message });
  }, []);

  // Initialize Real-Time BroadcastChannel Multi-Tab Sync
  useEffect(() => {
    const client = createMultiTabSyncClient({
      onPeersChange: (count) => setSyncPeerCount(count),
      onMessage: (envelope) => {
        const msg = envelope.payload;
        setLastSyncPulseAt(Date.now());
        if (msg.type === 'TASKS_SYNC') {
          setTaskHistoryByOrg((prev) => {
            const existing =
              prev[msg.orgId] ?? createUndoStack<SprintTask[]>(msg.tasks, 40, msg.summary);
            return {
              ...prev,
              [msg.orgId]: replacePresentWithoutHistory(existing, msg.tasks, msg.summary),
            };
          });
          showToast('info', `Multi-Tab Sync: ${msg.summary}`);
        } else if (msg.type === 'BILLING_SYNC') {
          setBillingByOrg((prev) => ({ ...prev, [msg.orgId]: msg.billing }));
          showToast('info', `Multi-Tab Sync: ${msg.summary}`);
        } else if (msg.type === 'AUDIT_SYNC') {
          setAuditEntries(msg.entries);
        } else if (msg.type === 'WARROOM_CANARY_SYNC') {
          setCanaryByOrg((prev) => {
            const existing = prev[msg.orgId];
            if (!existing) return prev;
            const canaryRps = Math.round((existing.rps * msg.rolloutPct) / 100);
            return {
              ...prev,
              [msg.orgId]: {
                ...existing,
                rolloutPct: msg.rolloutPct,
                stableRps: existing.rps - canaryRps,
                canaryRps,
                canaryErrorPct: msg.canaryErrorPct,
                canaryP99Ms: msg.canaryP99Ms,
                circuitState: msg.circuitState,
                spikeInjected: msg.spikeInjected,
              },
            };
          });
          showToast('info', `Multi-Tab Sync: ${msg.summary}`);
        } else if (msg.type === 'WARROOM_CURSOR_SYNC') {
          const peerId = envelope.senderTabId;
          setRemotePeerCursors((prev) => ({
            ...prev,
            [peerId]: {
              peerId,
              peerLabel: msg.peerLabel,
              xNorm: msg.xNorm,
              yNorm: msg.yNorm,
              actionBadge: msg.actionBadge,
              updatedAt: Date.now(),
            },
          }));
        }
      },
    });
    syncClientRef.current = client;
    setSyncSupported(client.supported);
    return () => {
      client.close();
      syncClientRef.current = null;
    };
  }, [showToast]);

  const recordAudit = useCallback(
    (params: {
      orgId?: string;
      orgName?: string;
      actor?: string;
      role?: RbacRole;
      action: string;
      category: AuditCategory;
      target: string;
      outcome: AuditOutcome;
      detail: string;
    }) => {
      setAuditEntries((prev) => {
        const next = appendAuditEntry(prev, {
          orgId: params.orgId ?? activeOrg.id,
          orgName: params.orgName ?? activeOrg.name,
          actor: params.actor ?? activeOrg.primaryActor,
          role: params.role ?? activeRole,
          action: params.action,
          category: params.category,
          target: params.target,
          outcome: params.outcome,
          detail: params.detail,
        });
        syncClientRef.current?.broadcast({ type: 'AUDIT_SYNC', entries: next });
        return next;
      });
    },
    [activeOrg, activeRole]
  );

  const handleRbacDenied = useCallback(
    (evaluation: PolicyEvaluation, target: string) => {
      const guardMessage = formatHttp403GuardMessage(evaluation, target);
      recordAudit({
        action: `rbac.denied.${evaluation.capability}`,
        category: 'governance',
        target,
        outcome: 'denied',
        detail: guardMessage,
      });
      showToast('denied', guardMessage);
    },
    [recordAudit, showToast]
  );

  const handleUndoTasks = useCallback(() => {
    if (!canPerform(activeRole, 'issue:write')) {
      handleRbacDenied(
        {
          allowed: false,
          role: activeRole,
          capability: 'issue:write',
          reasonCode: 'INSUFFICIENT_ROLE',
          message: `Role "${activeRole}" lacks "issue:write". Requires Member or higher.`,
          requiredRoles: ['Member', 'Admin', 'Owner'],
        },
        'history:undo'
      );
      return;
    }

    let revertedLabel: string | null = null;
    let syncedTasks: SprintTask[] | null = null;

    setTaskHistoryByOrg((prev) => {
      const current = prev[activeOrg.id];
      if (!current) return prev;
      const result = undoSnapshot(current);
      if (!result.changed) return prev;
      revertedLabel = result.revertedLabel;
      syncedTasks = result.stack.present.state;
      return { ...prev, [activeOrg.id]: result.stack };
    });

    if (revertedLabel && syncedTasks) {
      const summary = `Undid "${revertedLabel}"`;
      syncClientRef.current?.broadcast({
        type: 'TASKS_SYNC',
        orgId: activeOrg.id,
        tasks: syncedTasks,
        summary,
      });
      recordAudit({
        action: 'history.undo',
        category: 'delivery',
        target: activeOrg.prefix,
        outcome: 'allowed',
        detail: `Reverted sprint board mutation via Ctrl+Z: ${revertedLabel}.`,
      });
      showToast('info', `${summary} (Ctrl+Shift+Z to redo)`);
    }
  }, [activeOrg.id, activeOrg.prefix, activeRole, handleRbacDenied, recordAudit, showToast]);

  const handleRedoTasks = useCallback(() => {
    if (!canPerform(activeRole, 'issue:write')) {
      handleRbacDenied(
        {
          allowed: false,
          role: activeRole,
          capability: 'issue:write',
          reasonCode: 'INSUFFICIENT_ROLE',
          message: `Role "${activeRole}" lacks "issue:write". Requires Member or higher.`,
          requiredRoles: ['Member', 'Admin', 'Owner'],
        },
        'history:redo'
      );
      return;
    }

    let reappliedLabel: string | null = null;
    let syncedTasks: SprintTask[] | null = null;

    setTaskHistoryByOrg((prev) => {
      const current = prev[activeOrg.id];
      if (!current) return prev;
      const result = redoSnapshot(current);
      if (!result.changed) return prev;
      reappliedLabel = result.reappliedLabel;
      syncedTasks = result.stack.present.state;
      return { ...prev, [activeOrg.id]: result.stack };
    });

    if (reappliedLabel && syncedTasks) {
      const summary = `Redid "${reappliedLabel}"`;
      syncClientRef.current?.broadcast({
        type: 'TASKS_SYNC',
        orgId: activeOrg.id,
        tasks: syncedTasks,
        summary,
      });
      recordAudit({
        action: 'history.redo',
        category: 'delivery',
        target: activeOrg.prefix,
        outcome: 'allowed',
        detail: `Reapplied sprint board mutation via Ctrl+Shift+Z: ${reappliedLabel}.`,
      });
      showToast('info', summary);
    }
  }, [activeOrg.id, activeOrg.prefix, activeRole, handleRbacDenied, recordAudit, showToast]);

  // Global keyboard shortcuts: Cmd/Ctrl+K, Ctrl+Z/Shift+Z + Wave 9 VIP Pro Studio Shortcuts (1-9, Space, R, L, ?)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }

      if (mod) {
        // Never intercept Undo/Redo when editing text inside inputs/textareas/selects
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }

        if ((activeModule === 'sprint' || activeModule === 'warroom') && key === 'z') {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedoTasks();
          } else {
            handleUndoTasks();
          }
        } else if ((activeModule === 'sprint' || activeModule === 'warroom') && key === 'y') {
          e.preventDefault();
          handleRedoTasks();
        }
        return;
      }

      const action = resolveOrbitalShortcut(e);
      if (!action) return;

      switch (action.type) {
        case 'select_module': {
          const nextMod = MODULE_TAB_ORDER[action.index];
          if (nextMod) {
            e.preventDefault();
            setActiveModule(nextMod);
          }
          break;
        }
        case 'toggle_play_pause':
          e.preventDefault();
          setWarRoomPaused((p) => !p);
          break;
        case 'reset_view':
          e.preventDefault();
          setWarRoomResetTick((n) => n + 1);
          break;
        case 'toggle_locale':
          e.preventDefault();
          setLocale((l) => (l === 'en' ? 'vi' : 'en'));
          break;
        case 'toggle_help':
          e.preventDefault();
          setShortcutsOpen((v) => !v);
          break;
        case 'close_overlays':
          setShortcutsOpen(false);
          setPaletteOpen(false);
          setMobileMenuOpen(false);
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeModule, handleRedoTasks, handleUndoTasks]);

  const handleSelectOrg = useCallback(
    (nextOrgId: string) => {
      if (nextOrgId === activeOrgId) return;
      const nextOrg = ORGANIZATIONS.find((o) => o.id === nextOrgId);
      if (!nextOrg) return;
      setActiveOrgId(nextOrgId);
      recordAudit({
        orgId: nextOrg.id,
        orgName: nextOrg.name,
        actor: nextOrg.primaryActor,
        action: 'tenant.context_switched',
        category: 'governance',
        target: nextOrg.slug,
        outcome: 'allowed',
        detail: `Switched workspace tenant context to ${nextOrg.name} (${nextOrg.region}).`,
      });
    },
    [activeOrgId, recordAudit]
  );

  const handleSelectRole = useCallback(
    (nextRole: RbacRole) => {
      if (nextRole === activeRole) return;
      const fromLabel = getRoleDisplayLabel(activeRole);
      const nextLabel = getRoleDisplayLabel(nextRole);
      setActiveRole(nextRole);
      recordAudit({
        role: nextRole,
        action: 'rbac.role_switched',
        category: 'governance',
        target: nextLabel,
        outcome: 'allowed',
        detail: `Active session RBAC impersonation changed from ${fromLabel} to ${nextLabel}.`,
      });
      showToast(
        'info',
        `Impersonating ${nextLabel}${
          nextRole === 'Viewer'
            ? ' — mutations enforced with HTTP 403 Policy Guard & DENIED audit logging'
            : ''
        }.`
      );
    },
    [activeRole, recordAudit, showToast]
  );

  const handleWarRoomCanaryChange = useCallback(
    (
      nextState: CanaryPipeState,
      auditAction: string,
      target: string,
      detail: string,
      toastMessage?: string
    ) => {
      setCanaryByOrg((prev) => ({ ...prev, [activeOrg.id]: nextState }));
      syncClientRef.current?.broadcast({
        type: 'WARROOM_CANARY_SYNC',
        orgId: activeOrg.id,
        rolloutPct: nextState.rolloutPct,
        canaryErrorPct: nextState.canaryErrorPct,
        canaryP99Ms: nextState.canaryP99Ms,
        circuitState: nextState.circuitState,
        spikeInjected: nextState.spikeInjected,
        summary: `${nextState.serviceName} (${nextState.rolloutPct}% · ${nextState.circuitState})`,
      });
      recordAudit({
        action: auditAction,
        category: auditAction.includes('rollback') || auditAction.includes('spike') ? 'security' : 'delivery',
        target,
        outcome: 'allowed',
        detail,
      });
      if (toastMessage) {
        showToast(auditAction.includes('rollback') || auditAction.includes('spike') ? 'denied' : 'info', toastMessage);
      }
    },
    [activeOrg.id, recordAudit, showToast]
  );

  const handleLocalCursorBroadcast = useCallback(
    (xNorm: number, yNorm: number, actionBadge: string) => {
      syncClientRef.current?.broadcast({
        type: 'WARROOM_CURSOR_SYNC',
        peerLabel: `${activeOrg.prefix} Tab`,
        xNorm,
        yNorm,
        actionBadge,
      });
    },
    [activeOrg.prefix]
  );

  const activeRemotePeers = useMemo(() => {
    const cutoff = Date.now() - 10_000;
    return Object.values(remotePeerCursors).filter((p) => p.updatedAt >= cutoff);
  }, [remotePeerCursors]);

  const handleTasksChange = useCallback(
    (
      nextTasks: SprintTask[],
      auditAction: string,
      target: string,
      detail: string,
      historyLabel?: string
    ) => {
      const label = historyLabel ?? `${auditAction} (${target})`;
      setTaskHistoryByOrg((prev) => {
        const current =
          prev[activeOrg.id] ??
          createUndoStack<SprintTask[]>(INITIAL_TASKS_BY_ORG[activeOrg.id] ?? [], 40);
        return {
          ...prev,
          [activeOrg.id]: pushSnapshot(current, nextTasks, label),
        };
      });
      syncClientRef.current?.broadcast({
        type: 'TASKS_SYNC',
        orgId: activeOrg.id,
        tasks: nextTasks,
        summary: label,
      });
      recordAudit({
        action: auditAction,
        category: 'delivery',
        target,
        outcome: 'allowed',
        detail,
      });
    },
    [activeOrg.id, recordAudit]
  );

  const handleBillingUpdate = useCallback(
    (nextState: OrgBillingState, action: string, detail: string) => {
      setBillingByOrg((prev) => ({ ...prev, [activeOrg.id]: nextState }));
      syncClientRef.current?.broadcast({
        type: 'BILLING_SYNC',
        orgId: activeOrg.id,
        billing: nextState,
        summary: `${activeOrg.prefix} billing updated (${nextState.targetSeats} seats)`,
      });
      recordAudit({
        action,
        category: 'billing',
        target: activeOrg.invoiceNumber,
        outcome: 'allowed',
        detail,
      });
    },
    [activeOrg.id, activeOrg.invoiceNumber, activeOrg.prefix, recordAudit]
  );

  const handleApiKeysChange = useCallback(
    (
      nextKeys: ScopedApiKeyRecord[],
      auditAction: string,
      target: string,
      detail: string
    ) => {
      setApiKeys(nextKeys);
      recordAudit({
        action: auditAction,
        category: 'security',
        target,
        outcome: 'allowed',
        detail,
      });
    },
    [recordAudit]
  );

  const handleWebhooksChange = useCallback(
    (
      nextWebhooks: WebhookDeliveryRecord[],
      auditAction: string,
      target: string,
      detail: string
    ) => {
      setWebhooks(nextWebhooks);
      recordAudit({
        action: auditAction,
        category: 'security',
        target,
        outcome: 'allowed',
        detail,
      });
    },
    [recordAudit]
  );

  const handleReplaySingleDlq = useCallback(
    (targetEvent: WebhookDlqEvent) => {
      const result = replayDlqEvent(targetEvent, {
        role: activeRole,
        actorTenantId: activeOrg.id,
      });
      if (!result.ok) {
        handleRbacDenied(result.policy, `dlq:replay:${targetEvent.id}`);
        return;
      }
      setDlqEvents((prev) => prev.map((ev) => (ev.id === targetEvent.id ? result.event : ev)));
      recordAudit({
        action: 'webhook.dlq_replayed',
        category: 'security',
        target: targetEvent.id,
        outcome: 'allowed',
        detail: `Replayed ${targetEvent.provider.toUpperCase()} DLQ event ${targetEvent.eventType} (${targetEvent.id}) -> HTTP 200 OK with fresh HMAC-SHA256 signature.`,
      });
      showToast(
        'info',
        `HTTP 200 OK · Replayed ${targetEvent.id} (${targetEvent.provider.toUpperCase()}) with verified HMAC-SHA256 signature.`
      );
    },
    [activeOrg.id, activeRole, handleRbacDenied, recordAudit, showToast]
  );

  const handleReplayAllDlq = useCallback(() => {
    const batch = replayAllDlqEvents(dlqEvents, {
      orgId: activeOrg.id,
      role: activeRole,
    });
    if (!batch.ok) {
      handleRbacDenied(batch.policy, `dlq:replay_all:${activeOrg.slug}`);
      return;
    }
    if (batch.replayedCount === 0) {
      showToast('info', `No failed DLQ events pending for ${activeOrg.name}.`);
      return;
    }
    setDlqEvents(batch.events);
    recordAudit({
      action: 'webhook.dlq_replayed_all',
      category: 'security',
      target: `${activeOrg.slug} (${batch.replayedCount} events)`,
      outcome: 'allowed',
      detail: `Replayed ${batch.replayedCount} DLQ events [${batch.replayedIds.join(', ')}] -> HTTP 200 OK with fresh HMAC-SHA256 signatures.`,
    });
    showToast(
      'info',
      `HTTP 200 OK · Replayed all ${batch.replayedCount} DLQ webhook events for ${activeOrg.name}.`
    );
  }, [activeOrg.id, activeOrg.name, activeOrg.slug, activeRole, dlqEvents, handleRbacDenied, recordAudit, showToast]);

  const handleQuickExportAudit = useCallback(() => {
    if (!canPerform(activeRole, 'audit:export')) {
      handleRbacDenied(
        {
          allowed: false,
          role: activeRole,
          capability: 'audit:export',
          reasonCode: 'INSUFFICIENT_ROLE',
          message: `Role "${activeRole}" lacks "audit:export". Requires Admin or higher.`,
          requiredRoles: ['Admin', 'Owner'],
        },
        'audit:csv'
      );
      return;
    }
    const csv = exportAuditCsv(auditEntries);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orbitalflow-audit-${activeOrg.slug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('info', `Exported ${auditEntries.length} verified audit entries to CSV.`);
  }, [activeOrg.slug, activeRole, auditEntries, handleRbacDenied, showToast]);

  return (
    <div
      className="min-h-screen flex"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--ink-primary)' }}
    >
      <Sidebar
        t={t}
        organizations={ORGANIZATIONS}
        activeOrg={activeOrg}
        onSelectOrg={handleSelectOrg}
        activeRole={activeRole}
        onSelectRole={handleSelectRole}
        activeModule={activeModule}
        onSelectModule={setActiveModule}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        auditValid={auditReport.valid}
        auditCount={auditEntries.length}
        dlqPendingCount={activeOrgDlqPendingCount}
      />

      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <TopBar
          t={t}
          activeOrg={activeOrg}
          activeModule={activeModule}
          activeRole={activeRole}
          onSelectRole={handleSelectRole}
          locale={locale}
          onToggleLocale={() => setLocale((l) => (l === 'en' ? 'vi' : 'en'))}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          syncSupported={syncSupported}
          syncPeerCount={syncPeerCount}
          lastSyncPulseAt={lastSyncPulseAt}
          onToggleShortcutsHelp={() => setShortcutsOpen((v) => !v)}
          shortcutsOpen={shortcutsOpen}
        />

        {/* Inline Toast Notification (RBAC Denials / Role Shifts / Undo / Multi-Tab Sync) */}
        {toast && (
          <div className="no-print px-4 sm:px-6 pt-3">
            <div
              data-testid="workspace-toast"
              className="rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-medium"
              style={{
                backgroundColor:
                  toast.tone === 'denied' ? 'var(--danger-bg)' : 'var(--brand-tint)',
                color:
                  toast.tone === 'denied' ? 'var(--danger-fg)' : 'var(--brand-primary)',
                border: `1px solid ${
                  toast.tone === 'denied' ? 'var(--danger-border)' : 'var(--brand-border)'
                }`,
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                {toast.tone === 'denied' ? (
                  <AlertTriangleIcon className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircleIcon className="w-4 h-4 shrink-0" />
                )}
                <span className="break-words">{toast.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="p-0.5 cursor-pointer shrink-0"
                aria-label="Dismiss notification"
              >
                <CloseIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Active Module Workspace (Code-Split via React.lazy + Suspense) */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          <Suspense fallback={<ModuleLoadingFallback />}>
            {activeModule === 'warroom' && (
              <WarRoomLiveStage
                t={t}
                org={activeOrg}
                role={activeRole}
                tasks={activeTasks}
                baselineTasks={INITIAL_TASKS_BY_ORG[activeOrg.id] ?? []}
                persistedCanaryState={canaryByOrg[activeOrg.id] ?? null}
                onCanaryStateChange={handleWarRoomCanaryChange}
                onTasksChange={handleTasksChange}
                onRbacDenied={handleRbacDenied}
                canUndoHistory={canUndo(activeTaskStack)}
                canRedoHistory={canRedo(activeTaskStack)}
                undoLabel={getUndoLabel(activeTaskStack)}
                redoLabel={getRedoLabel(activeTaskStack)}
                onUndo={handleUndoTasks}
                onRedo={handleRedoTasks}
                onNavigateModule={setActiveModule}
                syncPeerCount={syncPeerCount}
                remotePeers={activeRemotePeers}
                onLocalCursorBroadcast={handleLocalCursorBroadcast}
                isPaused={warRoomPaused}
                onTogglePause={() => setWarRoomPaused((p) => !p)}
                resetSignal={warRoomResetTick}
              />
            )}

            {activeModule === 'sprint' && (
              <SprintBoardGanttView
                t={t}
                org={activeOrg}
                role={activeRole}
                tasks={activeTasks}
                canUndoHistory={canUndo(activeTaskStack)}
                canRedoHistory={canRedo(activeTaskStack)}
                undoLabel={getUndoLabel(activeTaskStack)}
                redoLabel={getRedoLabel(activeTaskStack)}
                onUndo={handleUndoTasks}
                onRedo={handleRedoTasks}
                onTasksChange={handleTasksChange}
                onRbacDenied={handleRbacDenied}
              />
            )}

            {activeModule === 'forecast' && (
                <MonteCarloForecastView
                  t={t}
                  org={activeOrg}
                  tasks={activeTasks}
                />
              )}

              {activeModule === 'flags' && (
                <FeatureFlagsExperimentLab
                  t={t}
                  org={activeOrg}
                  role={activeRole}
                  persistedFlags={persistedFlags}
                  onFlagsStateChange={setPersistedFlags}
                  onLogFlagAudit={(action, target, detail) => {
                    recordAudit({
                      action,
                      category: action.includes('kill_switch') ? 'security' : 'delivery',
                      target,
                      outcome: 'allowed',
                      detail,
                    });
                    showToast('info', detail);
                  }}
                  onRbacDenied={handleRbacDenied}
                />
              )}

              {activeModule === 'dlq' && (
                <WebhookDlqConsole
                  t={t}
                  org={activeOrg}
                  role={activeRole}
                  events={dlqEvents}
                  onReplaySingle={handleReplaySingleDlq}
                  onReplayAllDlq={handleReplayAllDlq}
                  onRbacDenied={handleRbacDenied}
                />
              )}

              {activeModule === 'billing' && (
                <BillingUsageView
                  t={t}
                  org={activeOrg}
                  role={activeRole}
                  billingState={billingByOrg[activeOrg.id]}
                  onUpdateBilling={handleBillingUpdate}
                  onRbacDenied={handleRbacDenied}
                  onExportAuditLog={(action, target, detail) =>
                    recordAudit({
                      action,
                      category: 'billing',
                      target,
                      outcome: 'allowed',
                      detail,
                    })
                  }
                />
              )}

              {activeModule === 'webhooks' && (
                <ApiWebhooksView
                  t={t}
                  org={activeOrg}
                  role={activeRole}
                  apiKeys={apiKeys}
                  webhooks={webhooks}
                  onApiKeysChange={handleApiKeysChange}
                  onWebhooksChange={handleWebhooksChange}
                  onRbacDenied={handleRbacDenied}
                />
              )}

              {activeModule === 'audit' && (
                <RbacAuditView
                  t={t}
                  locale={locale}
                  org={activeOrg}
                  role={activeRole}
                  auditEntries={auditEntries}
                  onRbacDenied={handleRbacDenied}
                  onLogAuditAction={(action, target, detail) =>
                    recordAudit({
                      action,
                      category: 'governance',
                      target,
                      outcome: 'allowed',
                      detail,
                    })
                  }
                />
              )}

              {activeModule === 'architecture' && (
                <ArchitectureProofView t={t} activeOrg={activeOrg} />
              )}
          </Suspense>
        </main>
      </div>

      {shortcutsOpen && (
        <aside
          role="dialog"
          aria-label={locale === 'vi' ? 'Phím tắt OrbitalFlow Studio' : 'OrbitalFlow Studio Shortcuts'}
          data-testid="studio-shortcut-legend"
          className="no-print fixed bottom-4 right-4 z-50 w-[308px] max-w-[calc(100vw-2rem)] rounded-xl shadow-xl p-3.5 backdrop-blur-md"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-strong)',
            color: 'var(--ink-primary)',
          }}
        >
          <div
            className="flex items-center justify-between gap-2 pb-2 mb-2"
            style={{ borderBottom: '1px solid var(--border-hairline)' }}
          >
            <span
              className="font-mono text-[11px] font-bold uppercase tracking-wider"
              style={{ color: 'var(--brand-primary)' }}
            >
              {locale === 'vi' ? 'Phím tắt Studio' : 'Studio Shortcuts'}
            </span>
            <button
              type="button"
              onClick={() => setShortcutsOpen(false)}
              aria-label="Close shortcuts legend"
              className="p-0.5 rounded cursor-pointer"
              style={{ color: 'var(--ink-muted)' }}
            >
              <CloseIcon className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-1.5 text-xs">
            {[
              ['1 - 9', locale === 'vi' ? 'Chuyển nhanh các phân hệ' : 'Switch Workspace Modules'],
              ['Space', locale === 'vi' ? 'Tạm dừng / Chạy ống lưu lượng' : 'Pause / Resume Canary Pipe'],
              ['R', locale === 'vi' ? 'Đặt lại lịch trình War-Room' : 'Reset War-Room View / CPM'],
              ['L', locale === 'vi' ? 'Đổi ngôn ngữ EN / VI' : 'Toggle EN / VI Locale'],
              ['Ctrl+K', locale === 'vi' ? 'Mở bảng lệnh nhanh' : 'Command Palette'],
              ['Ctrl+Z', locale === 'vi' ? 'Hoàn tác / Làm lại Gantt' : 'Undo / Redo Sprint Gantt'],
              ['?', locale === 'vi' ? 'Hiện / Ẩn bảng phím tắt' : 'Toggle Shortcut Legend'],
            ].map(([k, desc]) => (
              <div key={k} className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--ink-secondary)' }}>{desc}</span>
                <kbd
                  className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-strong)',
                    color: 'var(--brand-primary)',
                  }}
                >
                  {k}
                </kbd>
              </div>
            ))}
          </div>
        </aside>
      )}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        t={t}
        organizations={ORGANIZATIONS}
        onSelectOrg={handleSelectOrg}
        onSelectRole={handleSelectRole}
        onSelectModule={setActiveModule}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onToggleLocale={() => setLocale((l) => (l === 'en' ? 'vi' : 'en'))}
        onQuickPrintInvoice={() => {
          setActiveModule('billing');
          setTimeout(() => window.print(), 180);
        }}
        onQuickExportAudit={handleQuickExportAudit}
      />
    </div>
  );
};

export default App;
