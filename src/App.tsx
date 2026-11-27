import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiWebhooksView } from './components/ApiWebhooksView';
import { ArchitectureProofView } from './components/ArchitectureProofView';
import { BillingUsageView, type OrgBillingState } from './components/BillingUsageView';
import { CommandPalette } from './components/CommandPalette';
import { AlertTriangleIcon, CheckCircleIcon, CloseIcon } from './components/Icons';
import { RbacAuditView } from './components/RbacAuditView';
import { Sidebar } from './components/Sidebar';
import { SprintBoardGanttView } from './components/SprintBoardGanttView';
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
import {
  type PolicyEvaluation,
  type RbacRole,
  canPerform,
} from './engines/rbacEngine';
import type { SprintTask } from './engines/sprintGanttEngine';
import type { ScopedApiKeyRecord, WebhookDeliveryRecord } from './engines/webhookCryptoEngine';
import { type Locale, type ModuleId, TRANSLATIONS } from './i18n/translations';

interface ToastBanner {
  id: number;
  tone: 'denied' | 'info';
  message: string;
}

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

export const App: React.FC = () => {
  const [locale, setLocale] = useState<Locale>('en');
  const [darkMode, setDarkMode] = useState(false); // Default: Crisp Daylight!
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [activeOrgId, setActiveOrgId] = useState<string>(ORGANIZATIONS[0].id);
  const [activeRole, setActiveRole] = useState<RbacRole>('Owner');
  const [activeModule, setActiveModule] = useState<ModuleId>('sprint');

  const [tasksByOrg, setTasksByOrg] = useState<Record<string, SprintTask[]>>(
    () => ({ ...INITIAL_TASKS_BY_ORG })
  );
  const [billingByOrg, setBillingByOrg] = useState<Record<string, OrgBillingState>>(
    buildInitialBillingByOrg
  );
  const [apiKeys, setApiKeys] = useState<ScopedApiKeyRecord[]>(buildInitialApiKeys);
  const [webhooks, setWebhooks] = useState<WebhookDeliveryRecord[]>(buildInitialWebhooks);
  const [auditEntries, setAuditEntries] = useState<AuditLedgerEntry[]>(() =>
    loadAuditLedger(INITIAL_AUDIT_SEED)
  );
  const [toast, setToast] = useState<ToastBanner | null>(null);

  const t = TRANSLATIONS[locale];
  const activeOrg = useMemo(
    () => ORGANIZATIONS.find((o) => o.id === activeOrgId) ?? ORGANIZATIONS[0],
    [activeOrgId]
  );

  const auditReport = useMemo(() => verifyAuditChain(auditEntries), [auditEntries]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    saveAuditLedger(auditEntries);
  }, [auditEntries]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const showToast = useCallback((tone: 'denied' | 'info', message: string) => {
    setToast({ id: Date.now(), tone, message });
  }, []);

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
      setAuditEntries((prev) =>
        appendAuditEntry(prev, {
          orgId: params.orgId ?? activeOrg.id,
          orgName: params.orgName ?? activeOrg.name,
          actor: params.actor ?? activeOrg.primaryActor,
          role: params.role ?? activeRole,
          action: params.action,
          category: params.category,
          target: params.target,
          outcome: params.outcome,
          detail: params.detail,
        })
      );
    },
    [activeOrg, activeRole]
  );

  const handleRbacDenied = useCallback(
    (evaluation: PolicyEvaluation, target: string) => {
      recordAudit({
        action: `rbac.denied.${evaluation.capability}`,
        category: 'governance',
        target,
        outcome: 'denied',
        detail: evaluation.message,
      });
      showToast('denied', `RBAC Blocked: ${evaluation.message}`);
    },
    [recordAudit, showToast]
  );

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
      setActiveRole(nextRole);
      recordAudit({
        role: nextRole,
        action: 'rbac.role_switched',
        category: 'governance',
        target: nextRole,
        outcome: 'allowed',
        detail: `Active session RBAC role changed from ${activeRole} to ${nextRole}.`,
      });
      showToast(
        'info',
        `Active RBAC role set to ${nextRole}${nextRole === 'Viewer' ? ' (Read-Only lock enforced)' : ''}.`
      );
    },
    [activeRole, recordAudit, showToast]
  );

  const handleTasksChange = useCallback(
    (nextTasks: SprintTask[], auditAction: string, target: string, detail: string) => {
      setTasksByOrg((prev) => ({ ...prev, [activeOrg.id]: nextTasks }));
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
      recordAudit({
        action,
        category: 'billing',
        target: activeOrg.invoiceNumber,
        outcome: 'allowed',
        detail,
      });
    },
    [activeOrg.id, activeOrg.invoiceNumber, recordAudit]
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
      />

      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <TopBar
          t={t}
          activeOrg={activeOrg}
          activeModule={activeModule}
          activeRole={activeRole}
          locale={locale}
          onToggleLocale={() => setLocale((l) => (l === 'en' ? 'vi' : 'en'))}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        {/* Inline Toast Notification (RBAC Denials / Role Shifts) */}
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
                <span className="truncate">{toast.message}</span>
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

        {/* Active Module Workspace */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeModule === 'sprint' && (
            <SprintBoardGanttView
              t={t}
              org={activeOrg}
              role={activeRole}
              tasks={tasksByOrg[activeOrg.id] ?? []}
              onTasksChange={handleTasksChange}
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
        </main>
      </div>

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
          setTimeout(() => window.print(), 120);
        }}
        onQuickExportAudit={handleQuickExportAudit}
      />
    </div>
  );
};

export default App;
