import React from 'react';
import type { OrganizationProfile } from '../data/seedData';
import {
  type RbacRole,
  getRoleDisplayLabel,
} from '../engines/rbacEngine';
import type { Locale, ModuleId, Translations } from '../i18n/translations';
import {
  BookOpenIcon,
  BroadcastIcon,
  GlobeIcon,
  LockIcon,
  MenuIcon,
  MoonIcon,
  SearchIcon,
  ShieldUserIcon,
  SunIcon,
} from './Icons';

interface TopBarProps {
  t: Translations;
  activeOrg: OrganizationProfile;
  activeModule: ModuleId;
  activeRole: RbacRole;
  onSelectRole: (role: RbacRole) => void;
  locale: Locale;
  onToggleLocale: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenPalette: () => void;
  onOpenMobileMenu: () => void;
  syncSupported: boolean;
  syncPeerCount: number;
  lastSyncPulseAt: number;
  onToggleShortcutsHelp?: () => void;
  shortcutsOpen?: boolean;
  onOpenDocs?: () => void;
  docsOpen?: boolean;
}

const IMPERSONATION_ROLES: readonly { role: RbacRole; label: string; slug: string }[] = [
  { role: 'Owner', label: 'Owner', slug: 'owner' },
  { role: 'Admin', label: 'Admin', slug: 'admin' },
  { role: 'Member', label: 'Engineer', slug: 'engineer' },
  { role: 'Viewer', label: 'Billing Viewer', slug: 'billing-viewer' },
] as const;

export const TopBar: React.FC<TopBarProps> = ({
  t,
  activeOrg,
  activeModule,
  activeRole,
  onSelectRole,
  locale,
  onToggleLocale,
  darkMode,
  onToggleDarkMode,
  onOpenPalette,
  onOpenMobileMenu,
  syncSupported,
  syncPeerCount,
  lastSyncPulseAt,
  onToggleShortcutsHelp,
  shortcutsOpen,
  onOpenDocs,
  docsOpen = false,
}) => {
  return (
    <header
      className="no-print h-12 px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderBottom: '1px solid var(--border-hairline)',
      }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          data-testid="mobile-menu-btn"
          onClick={onOpenMobileMenu}
          aria-label="Open workspace navigation"
          className="lg:hidden p-1.5 rounded-lg cursor-pointer shrink-0"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--ink-primary)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <MenuIcon className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-1.5 min-w-0 text-xs sm:text-sm">
          <span
            className="hidden xl:inline font-mono text-xs px-1.5 py-0.5 rounded shrink-0"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--ink-secondary)',
            }}
          >
            {activeOrg.slug}
          </span>
          <span className="hidden xl:inline" style={{ color: 'var(--ink-muted)' }}>
            /
          </span>
          <span className="font-semibold truncate">{t.nav[activeModule].title}</span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <div
          data-testid="topbar-role-switcher"
          role="group"
          aria-label="Active Role Impersonation Sandbox"
          className="hidden md:inline-flex items-center gap-1 p-1 rounded-lg shrink-0"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: `1px solid ${activeRole === 'Viewer' ? 'var(--amber-border)' : 'var(--border-hairline)'}`,
          }}
        >
          <span
            className="hidden 2xl:inline-flex items-center gap-1 px-1.5 text-[10.5px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--ink-muted)' }}
          >
            <ShieldUserIcon className="w-3.5 h-3.5" />
            {t.roleSandboxLabel}
          </span>
          {IMPERSONATION_ROLES.map((item) => {
            const active = item.role === activeRole;
            const isViewer = item.role === 'Viewer';
            return (
              <button
                key={item.role}
                type="button"
                data-testid={`topbar-role-${item.slug}`}
                aria-pressed={active}
                onClick={() => onSelectRole(item.role)}
                className="px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                style={{
                  backgroundColor: active
                    ? isViewer
                      ? 'var(--amber-bg)'
                      : 'var(--brand-primary)'
                    : 'transparent',
                  color: active
                    ? isViewer
                      ? 'var(--amber-fg)'
                      : '#FFFFFF'
                    : 'var(--ink-secondary)',
                  border: active
                    ? isViewer
                      ? '1px solid var(--amber-border)'
                      : '1px solid var(--brand-primary)'
                    : '1px solid transparent',
                }}
              >
                {isViewer && <LockIcon className="w-3 h-3 shrink-0" />}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="md:hidden shrink-0">
          <select
            data-testid="topbar-role-select"
            aria-label="Active Role Impersonation"
            value={activeRole}
            onChange={(e) => onSelectRole(e.target.value as RbacRole)}
            className="text-[11px] font-semibold rounded-lg px-2 py-1.5 outline-none cursor-pointer max-w-[118px]"
            style={{
              backgroundColor: activeRole === 'Viewer' ? 'var(--amber-bg)' : 'var(--brand-tint)',
              color: activeRole === 'Viewer' ? 'var(--amber-fg)' : 'var(--brand-primary)',
              border: `1px solid ${activeRole === 'Viewer' ? 'var(--amber-border)' : 'var(--brand-border)'}`,
            }}
          >
            {IMPERSONATION_ROLES.map((item) => (
              <option key={item.role} value={item.role}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        {syncSupported && (
          <div
            data-testid="multi-tab-sync-badge"
            data-peer-count={syncPeerCount}
            data-last-sync={lastSyncPulseAt}
            title={`${t.liveMultiTabSync} (BroadcastChannel) \u00b7 Active Role: ${getRoleDisplayLabel(activeRole)}`}
            className="hidden xl:inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-[11px] font-medium shrink-0"
            style={{
              backgroundColor: 'var(--emerald-bg)',
              color: 'var(--emerald-fg)',
              border: '1px solid var(--emerald-border)',
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: 'var(--emerald-fg)' }}
            />
            <BroadcastIcon className="w-3 h-3 shrink-0" />
            <span className="hidden 2xl:inline">{t.liveMultiTabSync}</span>
            {syncPeerCount > 0 && (
              <span className="font-mono text-[10px] font-semibold tabular-nums">
                ({syncPeerCount + 1} {t.syncPeersConnected})
              </span>
            )}
          </div>
        )}

        {onOpenDocs && (
          <button
            type="button"
            data-testid="project-docs-launcher"
            aria-haspopup="dialog"
            aria-expanded={docsOpen}
            onClick={onOpenDocs}
            aria-label={locale === 'vi' ? 'Mở Tài Liệu Dự Án' : 'Open Project Documentation'}
            title={
              locale === 'vi'
                ? 'Tài Liệu & Kiến Trúc Dự Án (4 tệp Markdown)'
                : 'Project Documentation & Tech Architecture (4 standalone docs)'
            }
            className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0"
            style={{
              backgroundColor: docsOpen ? 'var(--brand-primary)' : 'var(--brand-tint)',
              border: `1px solid ${docsOpen ? 'var(--brand-primary)' : 'var(--brand-border)'}`,
              color: docsOpen ? '#FFFFFF' : 'var(--brand-primary)',
            }}
          >
            <BookOpenIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline whitespace-nowrap">
              {locale === 'vi' ? 'Tài Liệu' : 'Docs & Tech'}
            </span>
          </button>
        )}

        <button
          type="button"
          data-testid="open-command-palette"
          onClick={onOpenPalette}
          aria-label="Open Command Palette"
          className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--ink-muted)',
          }}
        >
          <SearchIcon className="w-3.5 h-3.5 shrink-0" />
          <kbd
            className="hidden sm:inline font-mono text-[10px] px-1 py-0.5 rounded"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-strong)',
              color: 'var(--ink-secondary)',
            }}
          >
            {t.commandKHint}
          </kbd>
        </button>

        {onToggleShortcutsHelp && (
          <button
            type="button"
            data-testid="shortcut-legend-toggle-btn"
            onClick={onToggleShortcutsHelp}
            aria-label="Keyboard shortcuts (?)"
            title={locale === 'vi' ? 'Ph\u00edm t\u1eaft Studio (?)' : 'Studio Shortcuts (?)'}
            className="hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-mono font-bold cursor-pointer transition-colors"
            style={{
              backgroundColor: shortcutsOpen ? 'var(--brand-primary)' : 'var(--bg-subtle)',
              border: `1px solid ${shortcutsOpen ? 'var(--brand-primary)' : 'var(--border-hairline)'}`,
              color: shortcutsOpen ? '#FFFFFF' : 'var(--ink-primary)',
            }}
          >
            ?
          </button>
        )}

        <button
          type="button"
          data-testid="toggle-locale"
          onClick={onToggleLocale}
          aria-label="Switch language EN/VI"
          className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-mono font-semibold cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--ink-primary)',
          }}
        >
          <GlobeIcon className="w-3.5 h-3.5" />
          <span>{locale.toUpperCase()}</span>
        </button>

        <button
          type="button"
          data-testid="toggle-theme"
          onClick={onToggleDarkMode}
          aria-label={darkMode ? t.lightMode : t.darkMode}
          title={darkMode ? t.lightMode : t.darkMode}
          className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--ink-primary)',
          }}
        >
          {darkMode ? <SunIcon className="w-3.5 h-3.5" /> : <MoonIcon className="w-3.5 h-3.5" />}
        </button>
      </div>
    </header>
  );
};
