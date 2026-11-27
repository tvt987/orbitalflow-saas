import React from 'react';
import type { OrganizationProfile } from '../data/seedData';
import type { RbacRole } from '../engines/rbacEngine';
import type { Locale, ModuleId, Translations } from '../i18n/translations';
import { GlobeIcon, LockIcon, MenuIcon, MoonIcon, SearchIcon, SunIcon } from './Icons';

interface TopBarProps {
  t: Translations;
  activeOrg: OrganizationProfile;
  activeModule: ModuleId;
  activeRole: RbacRole;
  locale: Locale;
  onToggleLocale: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenPalette: () => void;
  onOpenMobileMenu: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  t,
  activeOrg,
  activeModule,
  activeRole,
  locale,
  onToggleLocale,
  darkMode,
  onToggleDarkMode,
  onOpenPalette,
  onOpenMobileMenu,
}) => {
  return (
    <header
      className="no-print h-14 px-3 sm:px-5 flex items-center justify-between gap-2 shrink-0"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderBottom: '1px solid var(--border-hairline)',
      }}
    >
      {/* Left: Mobile Drawer Button + Breadcrumb */}
      <div className="flex items-center gap-2.5 min-w-0">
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
            className="hidden sm:inline font-mono text-xs px-1.5 py-0.5 rounded shrink-0"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--ink-secondary)',
            }}
          >
            {activeOrg.slug}
          </span>
          <span className="hidden sm:inline" style={{ color: 'var(--ink-muted)' }}>
            /
          </span>
          <span className="font-semibold truncate">{t.nav[activeModule].title}</span>
          {activeRole === 'Viewer' && (
            <span
              className="hidden md:inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full shrink-0"
              style={{
                backgroundColor: 'var(--amber-bg)',
                color: 'var(--amber-fg)',
                border: '1px solid var(--amber-border)',
              }}
            >
              <LockIcon className="w-3 h-3" />
              Viewer Read-Only
            </span>
          )}
        </div>
      </div>

      {/* Right: Command Launcher + EN/VI + Light/Dark */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <button
          type="button"
          data-testid="open-command-palette"
          onClick={onOpenPalette}
          className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--ink-muted)',
          }}
        >
          <SearchIcon className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden md:inline max-w-[180px] truncate">
            {t.commandSearchPlaceholder}
          </span>
          <kbd
            className="font-mono text-[10px] px-1.5 py-0.5 rounded"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-strong)',
              color: 'var(--ink-secondary)',
            }}
          >
            {t.commandKHint}
          </kbd>
        </button>

        <button
          type="button"
          data-testid="toggle-locale"
          onClick={onToggleLocale}
          aria-label="Switch language EN/VI"
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold cursor-pointer"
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
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--ink-primary)',
          }}
        >
          {darkMode ? <SunIcon className="w-3.5 h-3.5" /> : <MoonIcon className="w-3.5 h-3.5" />}
          <span className="hidden xl:inline">{darkMode ? t.lightMode : t.darkMode}</span>
        </button>
      </div>
    </header>
  );
};
