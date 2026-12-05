import React from 'react';
import type { OrganizationProfile } from '../data/seedData';
import type { AuditLedgerEntry } from '../engines/auditLedgerEngine';
import type { FeatureFlagConfig } from '../engines/featureFlagsEngine';
import type { PolicyEvaluation, RbacRole } from '../engines/rbacEngine';
import type { SprintTask } from '../engines/sprintGanttEngine';
import type { ScopedApiKeyRecord, WebhookDeliveryRecord } from '../engines/webhookCryptoEngine';
import type { WebhookDlqEvent } from '../engines/webhookDlqEngine';
import type { Locale, ModuleId, Translations } from '../i18n/translations';
import { ApiWebhooksView } from './ApiWebhooksView';
import { ArchitectureProofView } from './ArchitectureProofView';
import { BillingUsageView, type OrgBillingState } from './BillingUsageView';
import { FeatureFlagsExperimentLab } from './FeatureFlagsExperimentLab';
import { MonteCarloForecastView } from './MonteCarloForecastView';
import { RbacAuditView } from './RbacAuditView';
import { SprintBoardGanttView } from './SprintBoardGanttView';
import { WebhookDlqConsole } from './WebhookDlqConsole';

export type WorkbenchTabId = Exclude<ModuleId, 'warroom'>;

const WORKBENCH_TABS: readonly WorkbenchTabId[] = [
  'sprint',
  'forecast',
  'flags',
  'billing',
  'dlq',
  'webhooks',
  'audit',
  'architecture',
] as const;

interface CoupledWorkbenchSectionProps {
  t: Translations;
  locale: Locale;
  activeTab: WorkbenchTabId;
  onSelectTab: (tab: WorkbenchTabId) => void;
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
  persistedFlags: FeatureFlagConfig[] | null;
  onFlagsStateChange: (flags: FeatureFlagConfig[]) => void;
  onLogFlagAudit: (action: string, target: string, detail: string) => void;
  dlqEvents: WebhookDlqEvent[];
  onReplaySingleDlq: (event: WebhookDlqEvent) => void;
  onReplayAllDlq: () => void;
  billingState: OrgBillingState;
  onUpdateBilling: (nextState: OrgBillingState, action: string, detail: string) => void;
  onExportBillingAudit: (action: string, target: string, detail: string) => void;
  apiKeys: ScopedApiKeyRecord[];
  webhooks: WebhookDeliveryRecord[];
  onApiKeysChange: (
    nextKeys: ScopedApiKeyRecord[],
    auditAction: string,
    target: string,
    detail: string
  ) => void;
  onWebhooksChange: (
    nextWebhooks: WebhookDeliveryRecord[],
    auditAction: string,
    target: string,
    detail: string
  ) => void;
  auditEntries: AuditLedgerEntry[];
  onLogAuditAction: (action: string, target: string, detail: string) => void;
}

export const CoupledWorkbenchSection: React.FC<CoupledWorkbenchSectionProps> = ({
  t,
  locale,
  activeTab,
  onSelectTab,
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
  persistedFlags,
  onFlagsStateChange,
  onLogFlagAudit,
  dlqEvents,
  onReplaySingleDlq,
  onReplayAllDlq,
  billingState,
  onUpdateBilling,
  onExportBillingAudit,
  apiKeys,
  webhooks,
  onApiKeysChange,
  onWebhooksChange,
  auditEntries,
  onLogAuditAction,
}) => {
  const isVi = locale === 'vi';

  return (
    <section
      id="coupled-enterprise-workbench"
      data-testid="coupled-enterprise-workbench"
      aria-label="Coupled Multi-Tenant SaaS Workbench"
      className="space-y-4 pt-2"
    >
      {/* Coupled Workbench Navigation Bar */}
      <div className="surface-card rounded-xl p-2.5 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <span
              className="font-mono text-[10.5px] font-bold uppercase px-2 py-0.5 rounded"
              style={{
                backgroundColor: 'var(--brand-tint)',
                color: 'var(--brand-primary)',
              }}
            >
              {isVi ? 'B\u00e0n l\u00e0m vi\u1ec7c li\u00ean k\u1ebft' : 'Coupled SaaS Workbench'}
            </span>
            <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              {isVi
                ? '\u0110\u1ed3ng b\u1ed9 tr\u1ef1c ti\u1ebfp v\u1edbi Canvas War-Room & s\u1ed5 c\u00e1i SHA-256'
                : 'Live-coupled with persistent Dual-Deck War-Room Canvas & SHA-256 Audit Ledger'}
            </span>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Enterprise workbench modules"
          className="flex flex-wrap items-center gap-1.5"
        >
          {WORKBENCH_TABS.map((tabId) => {
            const selected = tabId === activeTab;
            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`workbench-tab-${tabId}`}
                onClick={() => onSelectTab(tabId)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                style={{
                  backgroundColor: selected ? 'var(--brand-primary)' : 'var(--bg-subtle)',
                  color: selected ? '#FFFFFF' : 'var(--ink-secondary)',
                  border: `1px solid ${selected ? 'var(--brand-primary)' : 'var(--border-hairline)'}`,
                }}
              >
                {t.nav[tabId].title}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Coupled Module Panel */}
      <div className="surface-card rounded-2xl p-4 sm:p-5">
        {activeTab === 'sprint' && (
          <SprintBoardGanttView
            t={t}
            org={org}
            role={role}
            tasks={tasks}
            canUndoHistory={canUndoHistory}
            canRedoHistory={canRedoHistory}
            undoLabel={undoLabel}
            redoLabel={redoLabel}
            onUndo={onUndo}
            onRedo={onRedo}
            onTasksChange={onTasksChange}
            onRbacDenied={onRbacDenied}
          />
        )}

        {activeTab === 'forecast' && (
          <MonteCarloForecastView t={t} org={org} tasks={tasks} />
        )}

        {activeTab === 'flags' && (
          <FeatureFlagsExperimentLab
            t={t}
            org={org}
            role={role}
            persistedFlags={persistedFlags}
            onFlagsStateChange={onFlagsStateChange}
            onLogFlagAudit={onLogFlagAudit}
            onRbacDenied={onRbacDenied}
          />
        )}

        {activeTab === 'dlq' && (
          <WebhookDlqConsole
            t={t}
            org={org}
            role={role}
            events={dlqEvents}
            onReplaySingle={onReplaySingleDlq}
            onReplayAllDlq={onReplayAllDlq}
            onRbacDenied={onRbacDenied}
          />
        )}

        {activeTab === 'billing' && (
          <BillingUsageView
            t={t}
            org={org}
            role={role}
            billingState={billingState}
            onUpdateBilling={onUpdateBilling}
            onRbacDenied={onRbacDenied}
            onExportAuditLog={onExportBillingAudit}
          />
        )}

        {activeTab === 'webhooks' && (
          <ApiWebhooksView
            t={t}
            org={org}
            role={role}
            apiKeys={apiKeys}
            webhooks={webhooks}
            onApiKeysChange={onApiKeysChange}
            onWebhooksChange={onWebhooksChange}
            onRbacDenied={onRbacDenied}
          />
        )}

        {activeTab === 'audit' && (
          <RbacAuditView
            t={t}
            locale={locale}
            org={org}
            role={role}
            auditEntries={auditEntries}
            onRbacDenied={onRbacDenied}
            onLogAuditAction={onLogAuditAction}
          />
        )}

        {activeTab === 'architecture' && (
          <ArchitectureProofView t={t} activeOrg={org} />
        )}
      </div>
    </section>
  );
};

export default CoupledWorkbenchSection;
