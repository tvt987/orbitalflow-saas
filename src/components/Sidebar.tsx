import React from 'react';
import type { OrganizationProfile } from '../data/seedData';
import {
  ROLE_HIERARCHY,
  type RbacRole,
  countRoleCapabilities,
  getRoleDisplayLabel,
} from '../engines/rbacEngine';
import type { ModuleId, Translations } from '../i18n/translations';
import {
  BillingIcon,
  BrandOrbitIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DlqQueueIcon,
  FlagExperimentIcon,
  KanbanIcon,
  LockIcon,
  RadarPulseIcon,
  ServerArchIcon,
  ShieldAuditIcon,
  TrendingChartIcon,
  WebhookKeyIcon,
} from './Icons';

interface SidebarProps {
  t: Translations;
  organizations: readonly OrganizationProfile[];
  activeOrg: OrganizationProfile;
  onSelectOrg: (orgId: string) => void;
  activeRole: RbacRole;
  onSelectRole: (role: RbacRole) => void;
  activeModule: ModuleId;
  onSelectModule: (module: ModuleId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  auditValid: boolean;
  auditCount: number;
  dlqPendingCount: number;
}

const MODULE_ICONS: Record<ModuleId, React.FC<{ className?: string }>> = {
  warroom: RadarPulseIcon,
  sprint: KanbanIcon,
  forecast: TrendingChartIcon,
  flags: FlagExperimentIcon,
  billing: BillingIcon,
  dlq: DlqQueueIcon,
  webhooks: WebhookKeyIcon,
  audit: ShieldAuditIcon,
  architecture: ServerArchIcon,
};

const MODULE_LIST: ModuleId[] = [
  'warroom',
  'sprint',
  'forecast',
  'flags',
  'billing',
  'dlq',
  'webhooks',
  'audit',
  'architecture',
];

const COMPACT_ROLE_LABEL: Record<RbacRole, string> = {
  Owner: 'Owner',
  Admin: 'Admin',
  Member: 'Engineer',
  Viewer: 'Viewer',
};

export const Sidebar: React.FC<SidebarProps> = ({
  t,
  organizations,
  activeOrg,
  onSelectOrg,
  activeRole,
  onSelectRole,
  activeModule,
  onSelectModule,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  auditValid,
  auditCount,
  dlqPendingCount,
}) => {
  const capSummary = countRoleCapabilities(activeRole);

  const renderContent = (isCompact: boolean, isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full select-none">
      {/* Brand Header */}
      <div
        className="flex items-center justify-between px-3 h-12 shrink-0"
        style={{ borderBottom: '1px solid var(--border-hairline)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <BrandOrbitIcon className="w-6 h-6 shrink-0" />
          {!isCompact && (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-semibold text-sm tracking-tight">OrbitalFlow</span>
              <span
                className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: 'var(--brand-tint)',
                  color: 'var(--brand-primary)',
                }}
              >
                v5.2
              </span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={isMobileDrawer ? onCloseMobile : onToggleCollapse}
          aria-label={isCompact ? t.expandSidebar : t.collapseSidebar}
          className="p-1 rounded-md hover:opacity-80 transition-opacity cursor-pointer shrink-0"
          style={{ color: 'var(--ink-muted)' }}
        >
          {isMobileDrawer ? (
            <CloseIcon className="w-4 h-4" />
          ) : isCompact ? (
            <ChevronRightIcon className="w-4 h-4" />
          ) : (
            <ChevronLeftIcon className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Organization Switcher */}
      <div
        className="p-2.5 shrink-0"
        style={{ borderBottom: '1px solid var(--border-hairline)' }}
      >
        {!isCompact ? (
          <>
            <label
              htmlFor={isMobileDrawer ? 'org-switcher-mobile' : 'org-switcher'}
              className="block text-[10px] font-semibold uppercase tracking-wider mb-1"
              style={{ color: 'var(--ink-muted)' }}
            >
              {t.organization}
            </label>
            <select
              id={isMobileDrawer ? 'org-switcher-mobile' : 'org-switcher'}
              data-testid={isMobileDrawer ? 'org-switcher-mobile' : 'org-switcher'}
              value={activeOrg.id}
              onChange={(e) => onSelectOrg(e.target.value)}
              className="w-full text-xs font-medium rounded-lg px-2 py-1.5 outline-none cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--ink-primary)',
              }}
            >
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name} ({org.prefix})
                </option>
              ))}
            </select>
            <div className="mt-1.5 flex items-center justify-between text-[10.5px] font-mono">
              <span style={{ color: 'var(--ink-muted)' }}>{activeOrg.region.split(' ')[0]}</span>
              <span
                className="px-1.5 py-0.5 rounded font-semibold uppercase"
                style={{
                  backgroundColor: 'var(--emerald-bg)',
                  color: 'var(--emerald-fg)',
                }}
              >
                {activeOrg.planId}
              </span>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            title={activeOrg.name}
            className="w-full h-8 rounded-lg text-xs font-mono font-bold flex items-center justify-center cursor-pointer"
            style={{
              backgroundColor: 'var(--brand-tint)',
              color: 'var(--brand-primary)',
            }}
          >
            {activeOrg.prefix}
          </button>
        )}
      </div>

      {/* RBAC Role Switcher */}
      <div
        className="p-2.5 shrink-0"
        style={{ borderBottom: '1px solid var(--border-hairline)' }}
      >
        {!isCompact ? (
          <>
            <div className="flex items-center justify-between mb-1">
              <span
                className="text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--ink-muted)' }}
              >
                {t.rbacRole}
              </span>
              <span
                className="text-[10px] font-mono tabular-nums"
                style={{ color: 'var(--ink-muted)' }}
              >
                {capSummary.mutating}w/{capSummary.readOnly}r
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {ROLE_HIERARCHY.slice()
                .reverse()
                .map((role) => {
                  const selected = role === activeRole;
                  const isViewer = role === 'Viewer';
                  return (
                    <button
                      key={role}
                      type="button"
                      data-testid={
                        isMobileDrawer
                          ? `mobile-role-btn-${role.toLowerCase()}`
                          : `role-btn-${role.toLowerCase()}`
                      }
                      title={getRoleDisplayLabel(role)}
                      onClick={() => onSelectRole(role)}
                      className="px-1.5 py-1 rounded-md text-[11px] font-medium transition-all cursor-pointer flex items-center justify-center gap-1"
                      style={{
                        backgroundColor: selected
                          ? isViewer
                            ? 'var(--amber-bg)'
                            : 'var(--brand-primary)'
                          : 'var(--bg-subtle)',
                        color: selected
                          ? isViewer
                            ? 'var(--amber-fg)'
                            : '#FFFFFF'
                          : 'var(--ink-secondary)',
                        border: selected
                          ? isViewer
                            ? '1px solid var(--amber-border)'
                            : '1px solid var(--brand-primary)'
                          : '1px solid var(--border-hairline)',
                      }}
                    >
                      {isViewer && <LockIcon className="w-3 h-3 shrink-0" />}
                      <span>{COMPACT_ROLE_LABEL[role]}</span>
                    </button>
                  );
                })}
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            title={`Role: ${activeRole}`}
            className="w-full h-8 rounded-lg text-[10px] font-mono font-semibold flex items-center justify-center cursor-pointer"
            style={{
              backgroundColor: activeRole === 'Viewer' ? 'var(--amber-bg)' : 'var(--bg-subtle)',
              color: activeRole === 'Viewer' ? 'var(--amber-fg)' : 'var(--ink-primary)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            {activeRole.slice(0, 3).toUpperCase()}
          </button>
        )}
      </div>

      {/* Module Navigation (Zero-Ellipsis EN & VI) */}
      <nav
        className="flex-1 overflow-y-auto p-2 space-y-0.5 scroll-contain"
        aria-label="Workspace navigation"
      >
        {MODULE_LIST.map((mod) => {
          const Icon = MODULE_ICONS[mod];
          const active = mod === activeModule;
          return (
            <button
              key={mod}
              type="button"
              data-testid={isMobileDrawer ? `mobile-nav-${mod}` : `nav-${mod}`}
              onClick={() => {
                onSelectModule(mod);
                if (isMobileDrawer) onCloseMobile();
              }}
              title={isCompact ? t.nav[mod].title : t.nav[mod].subtitle}
              className={`w-full flex items-center ${
                isCompact ? 'justify-center px-1.5 py-2' : 'gap-2 px-2.5 py-2 text-left'
              } rounded-lg transition-colors cursor-pointer`}
              style={{
                backgroundColor: active ? 'var(--brand-tint)' : 'transparent',
                color: active ? 'var(--brand-primary)' : 'var(--ink-secondary)',
                fontWeight: active ? 600 : 500,
              }}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {!isCompact && (
                <div className="min-w-0 flex-1 flex items-center justify-between gap-1">
                  <span className="text-[11.5px] leading-snug break-words">
                    {t.nav[mod].title}
                  </span>
                  {mod === 'warroom' && (
                    <span
                      data-testid="sidebar-warroom-badge"
                      className="px-1 py-0.5 rounded font-mono text-[9px] font-bold shrink-0"
                      style={{
                        backgroundColor: 'var(--emerald-bg)',
                        color: 'var(--emerald-fg)',
                      }}
                    >
                      LIVE
                    </span>
                  )}
                  {mod === 'dlq' && (
                    <span
                      data-testid="sidebar-dlq-badge"
                      className="px-1 py-0.5 rounded font-mono text-[9px] font-bold shrink-0"
                      style={{
                        backgroundColor:
                          dlqPendingCount > 0 ? 'var(--danger-bg)' : 'var(--emerald-bg)',
                        color:
                          dlqPendingCount > 0 ? 'var(--danger-fg)' : 'var(--emerald-fg)',
                      }}
                    >
                      {dlqPendingCount}
                    </span>
                  )}
                </div>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer Integrity Pill */}
      <div
        className="p-2.5 shrink-0"
        style={{ borderTop: '1px solid var(--border-hairline)' }}
      >
        {!isCompact ? (
          <div
            className="flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px]"
            style={{
              backgroundColor: auditValid ? 'var(--emerald-bg)' : 'var(--danger-bg)',
              color: auditValid ? 'var(--emerald-fg)' : 'var(--danger-fg)',
              border: `1px solid ${auditValid ? 'var(--emerald-border)' : 'var(--danger-border)'}`,
            }}
          >
            <span className="font-medium">
              {auditValid ? 'SHA-256 OK' : 'Tampered'}
            </span>
            <span className="font-mono tabular-nums font-semibold">{auditCount}</span>
          </div>
        ) : (
          <div
            className="w-2.5 h-2.5 rounded-full mx-auto"
            style={{ backgroundColor: auditValid ? 'var(--emerald-fg)' : 'var(--danger-fg)' }}
            title={auditValid ? 'SHA-256 Ledger Verified' : 'Ledger Tampered'}
          />
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar (224px expanded -> > 81% canvas width!) */}
      <aside
        className={`no-print hidden lg:flex flex-col shrink-0 transition-[width] duration-200 ${
          collapsed ? 'w-[64px]' : 'w-[224px]'
        }`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderRight: '1px solid var(--border-hairline)',
        }}
      >
        {renderContent(collapsed, false)}
      </aside>

      {/* Mobile Slide-Over Sidebar (0 backdrop-blur!) */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside
            data-testid="mobile-sidebar"
            className="relative z-10 w-[268px] max-w-[85vw] h-full shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderRight: '1px solid var(--border-hairline)',
            }}
          >
            {renderContent(false, true)}
          </aside>
        </div>
      )}
    </>
  );
};
