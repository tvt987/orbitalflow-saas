import React, { useMemo, useState } from 'react';
import type { OrganizationProfile } from '../data/seedData';
import {
  type AuditCategory,
  type AuditLedgerEntry,
  type AuditOutcome,
  exportAuditCsv,
  exportAuditJson,
  filterAuditEntries,
  verifyAuditChain,
} from '../engines/auditLedgerEngine';
import {
  CAPABILITY_CATALOG,
  ROLE_HIERARCHY,
  type PolicyEvaluation,
  type RbacRole,
  canPerform,
  getRoleDisplayLabel,
} from '../engines/rbacEngine';
import type { Locale, Translations } from '../i18n/translations';
import { AlertTriangleIcon, CheckCircleIcon, DownloadIcon } from './Icons';
import { GuardedButton } from './PermissionGuard';

interface RbacAuditViewProps {
  t: Translations;
  locale: Locale;
  org: OrganizationProfile;
  role: RbacRole;
  auditEntries: AuditLedgerEntry[];
  onRbacDenied: (evaluation: PolicyEvaluation, target: string) => void;
  onLogAuditAction: (action: string, target: string, detail: string) => void;
}

export const RbacAuditView: React.FC<RbacAuditViewProps> = ({
  t,
  locale,
  org,
  role,
  auditEntries,
  onRbacDenied,
  onLogAuditAction,
}) => {
  const [scopeOrg, setScopeOrg] = useState<'all' | 'current'>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | AuditOutcome>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | AuditCategory>('all');
  const [search, setSearch] = useState('');
  const [simulatedTamper, setSimulatedTamper] = useState(false);

  const inspectedChain = useMemo(() => {
    if (!simulatedTamper || auditEntries.length === 0) return auditEntries;
    const idx = Math.min(1, auditEntries.length - 1);
    return auditEntries.map((entry, i) =>
      i === idx ? { ...entry, detail: '[TAMPERED BY SIMULATOR] Unauthorized edit' } : entry
    );
  }, [auditEntries, simulatedTamper]);

  const verification = useMemo(() => verifyAuditChain(inspectedChain), [inspectedChain]);

  const filteredEntries = useMemo(
    () =>
      filterAuditEntries(inspectedChain, {
        orgId: scopeOrg === 'current' ? org.id : 'all',
        outcome: outcomeFilter,
        category: categoryFilter,
        search,
      })
        .slice()
        .reverse(),
    [inspectedChain, scopeOrg, org.id, outcomeFilter, categoryFilter, search]
  );

  const handleExportCsv = () => {
    const csv = exportAuditCsv(auditEntries);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orbitalflow-audit-ledger-${org.slug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onLogAuditAction(
      'audit.csv_exported',
      `${auditEntries.length} entries`,
      'Exported formula-safe RFC 4180 UTF-8 BOM hash-chained audit CSV.'
    );
  };

  const handleExportJson = () => {
    const json = exportAuditJson(auditEntries);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orbitalflow-audit-ledger-${org.slug}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onLogAuditAction(
      'audit.json_exported',
      `${auditEntries.length} entries`,
      'Exported verified SHA-256 hash-chained audit JSON bundle.'
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-semibold tracking-tight">{t.audit.title}</h1>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
            {t.audit.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <GuardedButton
            role={role}
            capability="audit:export"
            orgId={org.id}
            targetName="audit:csv"
            testId="btn-export-audit-csv"
            onAllowed={handleExportCsv}
            onDenied={onRbacDenied}
            className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#4F46E5] text-white hover:bg-[#4338CA]"
          >
            <DownloadIcon className="w-3.5 h-3.5" />
            {t.audit.exportCsv}
          </GuardedButton>

          <GuardedButton
            role={role}
            capability="audit:export"
            orgId={org.id}
            targetName="audit:json"
            onAllowed={handleExportJson}
            onDenied={onRbacDenied}
            className="px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)]"
          >
            <DownloadIcon className="w-3.5 h-3.5" />
            {t.audit.exportJson}
          </GuardedButton>
        </div>
      </div>

      {/* Hash-Chained Audit Trail */}
      <section className="surface-card rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-sm font-semibold">{t.audit.ledgerHeading}</h2>
            <span
              data-testid="audit-integrity-badge"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold"
              style={{
                backgroundColor: verification.valid ? 'var(--emerald-bg)' : 'var(--danger-bg)',
                color: verification.valid ? 'var(--emerald-fg)' : 'var(--danger-fg)',
                border: `1px solid ${verification.valid ? 'var(--emerald-border)' : 'var(--danger-border)'}`,
              }}
            >
              {verification.valid ? (
                <CheckCircleIcon className="w-3.5 h-3.5" />
              ) : (
                <AlertTriangleIcon className="w-3.5 h-3.5" />
              )}
              {verification.valid ? t.audit.chainVerified : t.audit.chainCompromised} (
              {verification.totalEntries})
            </span>
          </div>

          <button
            type="button"
            data-testid="btn-toggle-tamper"
            onClick={() => setSimulatedTamper((prev) => !prev)}
            className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
            style={{
              backgroundColor: simulatedTamper ? 'var(--emerald-bg)' : 'var(--amber-bg)',
              color: simulatedTamper ? 'var(--emerald-fg)' : 'var(--amber-fg)',
              border: `1px solid ${simulatedTamper ? 'var(--emerald-border)' : 'var(--amber-border)'}`,
            }}
          >
            {simulatedTamper ? t.audit.restoreChain : t.audit.simulateTamper}
          </button>
        </div>

        {!verification.valid && (
          <div
            className="px-3.5 py-2.5 rounded-lg text-xs font-mono"
            style={{
              backgroundColor: 'var(--danger-bg)',
              color: 'var(--danger-fg)',
              border: '1px solid var(--danger-border)',
            }}
          >
            {verification.reason}
          </div>
        )}

        {/* Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.audit.searchPlaceholder}
            className="rounded-lg px-3 py-2 outline-none"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--ink-primary)',
            }}
          />

          <select
            value={scopeOrg}
            onChange={(e) => setScopeOrg(e.target.value as 'all' | 'current')}
            className="rounded-lg px-3 py-2 outline-none cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--ink-primary)',
            }}
          >
            <option value="all">{t.audit.filterAllOrgs}</option>
            <option value="current">
              {t.audit.filterCurrentOrg} ({org.name})
            </option>
          </select>

          <select
            value={outcomeFilter}
            onChange={(e) => setOutcomeFilter(e.target.value as 'all' | AuditOutcome)}
            className="rounded-lg px-3 py-2 outline-none cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--ink-primary)',
            }}
          >
            <option value="all">{t.audit.filterAllOutcomes}</option>
            <option value="allowed">{t.audit.filterAllowed}</option>
            <option value="denied">{t.audit.filterDenied}</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | AuditCategory)}
            className="rounded-lg px-3 py-2 outline-none cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--ink-primary)',
            }}
          >
            <option value="all">All Categories</option>
            <option value="delivery">Delivery</option>
            <option value="billing">Billing</option>
            <option value="security">Security</option>
            <option value="governance">Governance</option>
          </select>
        </div>

        {/* Audit Ledger Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[780px]">
            <thead>
              <tr
                className="text-[10.5px] uppercase tracking-wider font-semibold"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderBottom: '1px solid var(--border-hairline)',
                  color: 'var(--ink-muted)',
                }}
              >
                <th className="py-2 px-2.5">{t.audit.seq}</th>
                <th className="py-2 px-2.5">{t.audit.timestamp}</th>
                <th className="py-2 px-2.5">{t.audit.actorRole}</th>
                <th className="py-2 px-2.5">{t.audit.actionTarget}</th>
                <th className="py-2 px-2.5">{t.audit.outcome}</th>
                <th className="py-2 px-2.5">{t.audit.hashChain}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {filteredEntries.map((entry) => {
                const isBrokenRow =
                  !verification.valid &&
                  verification.brokenAtIndex !== null &&
                  inspectedChain[verification.brokenAtIndex]?.id === entry.id;
                return (
                  <tr
                    key={entry.id}
                    style={{
                      backgroundColor: isBrokenRow ? 'var(--danger-bg)' : undefined,
                    }}
                  >
                    <td className="py-2.5 px-2.5 font-mono font-semibold tabular-nums">
                      #{entry.seq}
                    </td>
                    <td
                      className="py-2.5 px-2.5 font-mono text-[11px] whitespace-nowrap"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      {entry.timestampIso.replace('T', ' ').slice(0, 19)}Z
                    </td>
                    <td className="py-2.5 px-2.5">
                      <div className="font-medium truncate max-w-[180px]">{entry.actor}</div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span
                          className="text-[10px] font-mono px-1.5 py-0.5 rounded"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--ink-secondary)',
                          }}
                        >
                          {entry.role}
                        </span>
                        <span className="text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
                          {entry.orgName}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-2.5">
                      <div className="font-mono text-[11.5px] font-semibold">
                        {entry.action}{' '}
                        <span className="font-normal" style={{ color: 'var(--brand-primary)' }}>
                          {entry.target}
                        </span>
                      </div>
                      <div
                        className="text-[11px] mt-0.5 max-w-[300px] truncate"
                        style={{ color: 'var(--ink-secondary)' }}
                        title={entry.detail}
                      >
                        {entry.detail}
                      </div>
                    </td>
                    <td className="py-2.5 px-2.5">
                      <span
                        className="px-2 py-0.5 rounded-full font-mono text-[10.5px] font-semibold uppercase"
                        style={{
                          backgroundColor:
                            entry.outcome === 'allowed'
                              ? 'var(--emerald-bg)'
                              : 'var(--danger-bg)',
                          color:
                            entry.outcome === 'allowed'
                              ? 'var(--emerald-fg)'
                              : 'var(--danger-fg)',
                        }}
                      >
                        {entry.outcome}
                      </span>
                    </td>
                    <td
                      className="py-2.5 px-2.5 font-mono text-[10.5px]"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      <div>prev: {entry.prevHash.slice(0, 10)}…</div>
                      <div style={{ color: 'var(--ink-primary)' }}>
                        sha256: {entry.hash.slice(0, 14)}…
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Live RBAC Capability Matrix */}
      <section className="surface-card rounded-xl p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{t.audit.rbacMatrixHeading}</h2>
          <span
            className="text-[11px] font-mono px-2 py-0.5 rounded"
            style={{
              backgroundColor: 'var(--brand-tint)',
              color: 'var(--brand-primary)',
            }}
          >
            Active: {getRoleDisplayLabel(role)}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[600px]">
            <thead>
              <tr
                className="text-[10.5px] uppercase tracking-wider font-semibold"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderBottom: '1px solid var(--border-hairline)',
                  color: 'var(--ink-muted)',
                }}
              >
                <th className="py-2 px-3">{t.audit.capability}</th>
                <th className="py-2 px-2.5">{t.audit.domain}</th>
                {ROLE_HIERARCHY.slice()
                  .reverse()
                  .map((r) => (
                    <th
                      key={r}
                      className="py-2 px-2.5 text-center"
                      style={{
                        backgroundColor: r === role ? 'var(--brand-tint)' : undefined,
                        color: r === role ? 'var(--brand-primary)' : undefined,
                      }}
                    >
                      {getRoleDisplayLabel(r)}
                    </th>
                  ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {CAPABILITY_CATALOG.map((cap) => (
                <tr key={cap.capability}>
                  <td className="py-2 px-3">
                    <span className="font-mono text-[11px] font-semibold">{cap.capability}</span>
                    <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      {locale === 'vi' ? cap.labelVi : cap.labelEn}
                    </div>
                  </td>
                  <td className="py-2 px-2.5 font-mono text-[10.5px] uppercase" style={{ color: 'var(--ink-muted)' }}>
                    {cap.domain}
                  </td>
                  {ROLE_HIERARCHY.slice()
                    .reverse()
                    .map((r) => {
                      const allowed = canPerform(r, cap.capability);
                      return (
                        <td
                          key={r}
                          className="py-2 px-2.5 text-center font-mono text-xs"
                          style={{
                            backgroundColor: r === role ? 'var(--brand-tint)' : undefined,
                            color: allowed ? 'var(--emerald-fg)' : 'var(--ink-muted)',
                            fontWeight: allowed ? 700 : 400,
                          }}
                        >
                          {allowed ? 'ALLOW' : '—'}
                        </td>
                      );
                    })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
