import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { OrganizationProfile } from '../data/seedData';
import { ROLE_HIERARCHY, type RbacRole, getRoleDisplayLabel } from '../engines/rbacEngine';
import type { ModuleId, Translations } from '../i18n/translations';
import { CloseIcon, SearchIcon } from './Icons';

interface CommandItem {
  id: string;
  section: string;
  label: string;
  hint: string;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  t: Translations;
  organizations: readonly OrganizationProfile[];
  onSelectOrg: (orgId: string) => void;
  onSelectRole: (role: RbacRole) => void;
  onSelectModule: (mod: ModuleId) => void;
  onToggleTheme: () => void;
  onToggleLocale: () => void;
  onQuickPrintInvoice: () => void;
  onQuickExportAudit: () => void;
}

const MODULES: ModuleId[] = ['warroom', 'sprint', 'forecast', 'flags', 'billing', 'dlq', 'webhooks', 'audit', 'architecture'];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  t,
  organizations,
  onSelectOrg,
  onSelectRole,
  onSelectModule,
  onToggleTheme,
  onToggleLocale,
  onQuickPrintInvoice,
  onQuickExportAudit,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const items = useMemo<CommandItem[]>(() => {
    const all: CommandItem[] = [
      ...MODULES.map((mod) => ({
        id: `mod-${mod}`,
        section: t.palette.sections.modules,
        label: t.nav[mod].title,
        hint: t.nav[mod].subtitle,
        onSelect: () => onSelectModule(mod),
      })),
      ...organizations.map((org) => ({
        id: `org-${org.id}`,
        section: t.palette.sections.organizations,
        label: org.name,
        hint: `${org.region} · ${org.planId.toUpperCase()}`,
        onSelect: () => onSelectOrg(org.id),
      })),
      ...ROLE_HIERARCHY.slice()
        .reverse()
        .map((role) => ({
          id: `role-${role}`,
          section: t.palette.sections.roles,
          label: `Role: ${getRoleDisplayLabel(role)}`,
          hint: t.roles[role],
          onSelect: () => onSelectRole(role),
        })),
      {
        id: 'act-theme',
        section: t.palette.sections.actions,
        label: t.palette.actions.toggleTheme,
        hint: 'UI',
        onSelect: onToggleTheme,
      },
      {
        id: 'act-lang',
        section: t.palette.sections.actions,
        label: t.palette.actions.toggleLang,
        hint: 'EN / VI',
        onSelect: onToggleLocale,
      },
      {
        id: 'act-invoice',
        section: t.palette.sections.actions,
        label: t.palette.actions.printInvoice,
        hint: 'A4 PDF',
        onSelect: onQuickPrintInvoice,
      },
      {
        id: 'act-audit',
        section: t.palette.sections.actions,
        label: t.palette.actions.exportAudit,
        hint: 'CSV',
        onSelect: onQuickExportAudit,
      },
    ];

    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.hint.toLowerCase().includes(q) ||
        i.section.toLowerCase().includes(q)
    );
  }, [
    query,
    t,
    organizations,
    onSelectModule,
    onSelectOrg,
    onSelectRole,
    onToggleTheme,
    onToggleLocale,
    onQuickPrintInvoice,
    onQuickExportAudit,
  ]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 10);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].onSelect();
      onClose();
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-slate-900/50"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
    >
      <div
        className="w-full max-w-xl rounded-xl shadow-2xl overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-strong)',
        }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div
          className="flex items-center gap-2.5 px-4 h-12"
          style={{ borderBottom: '1px solid var(--border-hairline)' }}
        >
          <SearchIcon className="w-4 h-4 shrink-0" />
          <input
            ref={inputRef}
            data-testid="command-palette-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.palette.placeholder}
            className="flex-1 bg-transparent text-sm outline-none"
            style={{ color: 'var(--ink-primary)' }}
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--ink-muted)' }}
            aria-label="Close palette"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[360px] overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-8 text-center text-xs" style={{ color: 'var(--ink-muted)' }}>
              {t.palette.empty}
            </div>
          ) : (
            items.map((item, idx) => {
              const isSelected = idx === activeIndex;
              const prevSection = idx > 0 ? items[idx - 1].section : null;
              const showSection = item.section !== prevSection;
              return (
                <React.Fragment key={item.id}>
                  {showSection && (
                    <div
                      className="px-2.5 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      {item.section}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      item.onSelect();
                      onClose();
                    }}
                    className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer"
                    style={{
                      backgroundColor: isSelected ? 'var(--brand-tint)' : 'transparent',
                      color: isSelected ? 'var(--brand-primary)' : 'var(--ink-primary)',
                    }}
                  >
                    <span className="font-medium truncate">{item.label}</span>
                    <span
                      className="text-[11px] font-mono truncate max-w-[220px]"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      {item.hint}
                    </span>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
