import React, { startTransition, useDeferredValue, useMemo, useState } from 'react';
import type { OrganizationProfile } from '../data/seedData';
import {
  BILLING_PLANS,
  type BillingPlanId,
  PROMO_COUPONS,
  calculateCommercialInvoice,
  exportInvoiceCsv,
  formatCentsUsd,
} from '../engines/billingMeterEngine';
import { type PolicyEvaluation, type RbacRole, canPerform } from '../engines/rbacEngine';
import type { Translations } from '../i18n/translations';
import { DownloadIcon, PrinterIcon } from './Icons';
import { GuardedButton } from './PermissionGuard';

export interface OrgBillingState {
  planId: BillingPlanId;
  currentSeats: number;
  targetSeats: number;
  daysRemaining: number;
  apiCallsCount: number;
  taxRatePercent: number;
  taxLabel: string;
  couponCode: string | null;
}

interface BillingUsageViewProps {
  t: Translations;
  org: OrganizationProfile;
  role: RbacRole;
  billingState: OrgBillingState;
  onUpdateBilling: (next: OrgBillingState, action: string, detail: string) => void;
  onRbacDenied: (evaluation: PolicyEvaluation, target: string) => void;
  onExportAuditLog: (action: string, target: string, detail: string) => void;
}

const TAX_PRESETS = [
  { label: 'UK VAT', rate: 20 },
  { label: 'EU SE VAT', rate: 25 },
  { label: 'SG GST', rate: 9 },
  { label: 'US CA Sales Tax', rate: 8.25 },
  { label: 'B2B Reverse Charge', rate: 0 },
];

export const BillingUsageView: React.FC<BillingUsageViewProps> = ({
  t,
  org,
  role,
  billingState,
  onUpdateBilling,
  onRbacDenied,
  onExportAuditLog,
}) => {
  const [couponInput, setCouponInput] = useState(billingState.couponCode ?? '');
  const canManage = canPerform(role, 'billing:manage');
  const deferredBillingState = useDeferredValue(billingState);

  const invoice = useMemo(
    () =>
      calculateCommercialInvoice({
        invoiceNumber: org.invoiceNumber,
        orgName: org.name,
        orgTaxId: org.taxId,
        orgAddress: org.address,
        planId: deferredBillingState.planId,
        currentSeats: deferredBillingState.currentSeats,
        targetSeats: deferredBillingState.targetSeats,
        daysRemaining: deferredBillingState.daysRemaining,
        daysInCycle: org.daysInCycle,
        apiCallsCount: deferredBillingState.apiCallsCount,
        taxRatePercent: deferredBillingState.taxRatePercent,
        taxLabel: deferredBillingState.taxLabel,
        couponCode: deferredBillingState.couponCode,
        issueDateIso: '2026-11-27',
        dueDateIso: '2026-12-27',
        billingPeriodLabel: org.billingPeriodLabel,
      }),
    [org, deferredBillingState]
  );

  const attemptMutate = (
    target: string,
    mutate: () => void
  ) => {
    if (!canManage) {
      onRbacDenied(
        {
          allowed: false,
          role,
          capability: 'billing:manage',
          reasonCode: 'INSUFFICIENT_ROLE',
          message: `Role "${role}" lacks "billing:manage". Requires Admin or higher.`,
          requiredRoles: ['Admin', 'Owner'],
        },
        target
      );
      return;
    }
    startTransition(() => {
      mutate();
    });
  };

  const handleExportCsv = () => {
    const csv = exportInvoiceCsv(invoice);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${invoice.invoiceNumber.toLowerCase()}-ledger.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onExportAuditLog(
      'billing.csv_exported',
      invoice.invoiceNumber,
      `Exported RFC 4180 UTF-8 BOM billing ledger CSV (${formatCentsUsd(invoice.totalCents)}).`
    );
  };

  const handlePrintA4 = () => {
    onExportAuditLog(
      'billing.invoice_printed',
      invoice.invoiceNumber,
      `Triggered A4 commercial invoice print for ${org.name}.`
    );
    window.print();
  };

  const totalCallsSafe = Math.max(1, billingState.apiCallsCount);

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-semibold tracking-tight">{t.billing.title}</h1>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
            {t.billing.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <GuardedButton
            role={role}
            capability="invoice:export"
            orgId={org.id}
            targetName={`${org.invoiceNumber}:csv`}
            testId="btn-export-billing-csv"
            onAllowed={handleExportCsv}
            onDenied={onRbacDenied}
            className="px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <DownloadIcon className="w-3.5 h-3.5" />
            {t.billing.exportCsv}
          </GuardedButton>

          <GuardedButton
            role={role}
            capability="invoice:export"
            orgId={org.id}
            targetName={`${org.invoiceNumber}:print`}
            testId="btn-print-invoice"
            onAllowed={handlePrintA4}
            onDenied={onRbacDenied}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#4F46E5] text-white hover:bg-[#4338CA]"
          >
            <PrinterIcon className="w-3.5 h-3.5" />
            {t.billing.printInvoice}
          </GuardedButton>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="surface-card rounded-xl p-3.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--ink-muted)' }}>
            {t.billing.totalDue}
          </div>
          <div
            data-testid="invoice-total-due"
            className="mt-1 text-xl font-semibold font-mono tabular-nums"
            style={{ color: 'var(--brand-primary)' }}
          >
            {formatCentsUsd(invoice.totalCents)}
          </div>
        </div>

        <div className="surface-card rounded-xl p-3.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--ink-muted)' }}>
            {t.billing.prorationNet}
          </div>
          <div
            data-testid="proration-net-value"
            className="mt-1 text-xl font-semibold font-mono tabular-nums"
            style={{
              color:
                invoice.prorationNetCents > 0
                  ? 'var(--amber-fg)'
                  : invoice.prorationNetCents < 0
                    ? 'var(--emerald-fg)'
                    : 'var(--ink-primary)',
            }}
          >
            {invoice.prorationNetCents > 0 ? '+' : ''}
            {formatCentsUsd(invoice.prorationNetCents)}
          </div>
        </div>

        <div className="surface-card rounded-xl p-3.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--ink-muted)' }}>
            {t.billing.usageMetering}
          </div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums">
            {formatCentsUsd(invoice.usageSubtotalCents)}
          </div>
        </div>

        <div className="surface-card rounded-xl p-3.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--ink-muted)' }}>
            {t.billing.effectivePer1k}
          </div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums">
            ${invoice.effectiveCostPer1kCallsUsd.toFixed(3)}
          </div>
        </div>
      </div>

      {/* Main Split Grid: Controls (Left) + Printable Commercial Invoice (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Metering & Proration Workbench */}
        <div className="no-print xl:col-span-5 space-y-4">
          {/* Plan Selection */}
          <div className="surface-card rounded-xl p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
              {t.billing.planTier}
            </h2>
            <div className="grid grid-cols-3 gap-2">
              {(['starter', 'growth', 'enterprise'] as BillingPlanId[]).map((planId) => {
                const plan = BILLING_PLANS[planId];
                const active = billingState.planId === planId;
                return (
                  <GuardedButton
                    key={planId}
                    role={role}
                    capability="billing:manage"
                    orgId={org.id}
                    targetName={`plan:${planId}`}
                    testId={`plan-btn-${planId}`}
                    onAllowed={() =>
                      onUpdateBilling(
                        { ...billingState, planId },
                        'billing.plan_changed',
                        `Switched subscription plan to ${plan.name} (${formatCentsUsd(plan.seatPriceCents)}/seat).`
                      )
                    }
                    onDenied={onRbacDenied}
                    className={`flex-col items-start p-2.5 rounded-lg text-left border ${
                      active
                        ? 'border-[#4F46E5] bg-[var(--brand-tint)] text-[var(--brand-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-primary)]'
                    }`}
                  >
                    <span className="text-xs font-semibold">{plan.name.split(' ')[0]}</span>
                    <span className="text-xs font-mono tabular-nums font-bold mt-0.5">
                      ${plan.seatPriceCents / 100}/mo
                    </span>
                    <span className="text-[10px] font-mono opacity-75">{plan.slaUptime}</span>
                  </GuardedButton>
                );
              })}
            </div>
          </div>

          {/* Mid-Cycle Seat Proration Simulator */}
          <div className="surface-card rounded-xl p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                {t.billing.seatProration}
              </h2>
              <span
                className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--ink-secondary)',
                }}
              >
                Factor {(billingState.daysRemaining / org.daysInCycle).toFixed(3)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--ink-muted)' }}>
                  {t.billing.currentSeats}
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  data-testid="input-current-seats"
                  value={billingState.currentSeats}
                  onChange={(e) => {
                    const val = Math.max(1, Number(e.target.value) || 1);
                    attemptMutate('billing:currentSeats', () =>
                      onUpdateBilling(
                        { ...billingState, currentSeats: val },
                        'billing.seats_updated',
                        `Adjusted baseline seats to ${val}.`
                      )
                    );
                  }}
                  className="w-full rounded-lg px-3 py-2 font-mono tabular-nums outline-none"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--ink-primary)',
                  }}
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--ink-muted)' }}>
                  {t.billing.targetSeats}
                </label>
                <div className="flex items-center gap-1.5">
                  <GuardedButton
                    role={role}
                    capability="billing:manage"
                    orgId={org.id}
                    targetName="seats:decrement"
                    testId="btn-seats-dec"
                    onAllowed={() => {
                      const next = Math.max(1, billingState.targetSeats - 1);
                      onUpdateBilling(
                        { ...billingState, targetSeats: next },
                        'billing.proration_seats',
                        `Prorated seats ${billingState.currentSeats} -> ${next} (${billingState.daysRemaining}/${org.daysInCycle}d).`
                      );
                    }}
                    onDenied={onRbacDenied}
                    className="w-8 h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] font-mono font-bold"
                  >
                    -
                  </GuardedButton>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    data-testid="input-target-seats"
                    value={billingState.targetSeats}
                    onChange={(e) => {
                      const val = Math.max(1, Number(e.target.value) || 1);
                      attemptMutate('billing:targetSeats', () =>
                        onUpdateBilling(
                          { ...billingState, targetSeats: val },
                          'billing.proration_seats',
                          `Prorated seats ${billingState.currentSeats} -> ${val}.`
                        )
                      );
                    }}
                    className="w-full text-center rounded-lg px-2 py-2 font-mono tabular-nums outline-none"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--ink-primary)',
                    }}
                  />
                  <GuardedButton
                    role={role}
                    capability="billing:manage"
                    orgId={org.id}
                    targetName="seats:increment"
                    testId="btn-seats-inc"
                    onAllowed={() => {
                      const next = Math.min(500, billingState.targetSeats + 5);
                      onUpdateBilling(
                        { ...billingState, targetSeats: next },
                        'billing.proration_seats',
                        `Upgraded mid-cycle seats ${billingState.currentSeats} -> ${next} (+5 seats).`
                      );
                    }}
                    onDenied={onRbacDenied}
                    className="w-8 h-9 rounded-lg border border-[var(--brand-border)] bg-[var(--brand-tint)] text-[var(--brand-primary)] font-mono font-bold"
                  >
                    +5
                  </GuardedButton>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px]">
                <span style={{ color: 'var(--ink-muted)' }}>{t.billing.daysRemaining}</span>
                <span className="font-mono font-semibold tabular-nums">
                  {billingState.daysRemaining} / {org.daysInCycle} days
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={org.daysInCycle}
                value={billingState.daysRemaining}
                onChange={(e) => {
                  const days = Number(e.target.value);
                  attemptMutate('billing:daysRemaining', () =>
                    onUpdateBilling(
                      { ...billingState, daysRemaining: days },
                      'billing.proration_window',
                      `Set mid-cycle proration window to ${days}/${org.daysInCycle} days.`
                    )
                  );
                }}
                className="w-full accent-[#4F46E5] cursor-pointer"
              />
            </div>
          </div>

          {/* Graduated API Usage Metering */}
          <div className="surface-card rounded-xl p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                {t.billing.usageMetering}
              </h2>
              <span className="font-mono text-xs font-semibold tabular-nums">
                {billingState.apiCallsCount.toLocaleString('en-US')} calls
              </span>
            </div>

            <input
              type="range"
              min={0}
              max={3_500_000}
              step={25_000}
              data-testid="slider-api-calls"
              value={billingState.apiCallsCount}
              onChange={(e) => {
                const calls = Number(e.target.value);
                attemptMutate('billing:apiCalls', () =>
                  onUpdateBilling(
                    { ...billingState, apiCallsCount: calls },
                    'billing.usage_simulated',
                    `Metered API call volume set to ${calls.toLocaleString('en-US')} calls.`
                  )
                );
              }}
              className="w-full accent-[#4F46E5] cursor-pointer"
            />

            <div className="flex flex-wrap gap-1.5">
              {[80_000, 450_000, 1_420_000, 2_800_000].map((preset) => (
                <GuardedButton
                  key={preset}
                  role={role}
                  capability="billing:manage"
                  orgId={org.id}
                  targetName={`usage:${preset}`}
                  onAllowed={() =>
                    onUpdateBilling(
                      { ...billingState, apiCallsCount: preset },
                      'billing.usage_preset',
                      `Loaded metered usage preset: ${preset.toLocaleString('en-US')} calls.`
                    )
                  }
                  onDenied={onRbacDenied}
                  className="px-2 py-1 rounded text-[11px] font-mono border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
                >
                  {preset >= 1_000_000 ? `${(preset / 1_000_000).toFixed(2)}M` : `${preset / 1000}K`}
                </GuardedButton>
              ))}
            </div>

            {/* Stacked Tier Bar */}
            <div className="space-y-2 pt-1">
              <div className="h-2.5 w-full rounded-full overflow-hidden flex" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                {invoice.tierBreakdowns.map((tb, idx) => {
                  const pct = (tb.unitsInTier / totalCallsSafe) * 100;
                  const colors = ['#059669', '#4F46E5', '#D97706'];
                  return (
                    <div
                      key={tb.tierId}
                      style={{ width: `${pct}%`, backgroundColor: colors[idx] }}
                      title={`${tb.label}: ${tb.unitsInTier.toLocaleString()} calls`}
                    />
                  );
                })}
              </div>
              <div className="space-y-1 text-[11px] font-mono tabular-nums">
                {invoice.tierBreakdowns.map((tb, idx) => {
                  const dots = ['#059669', '#4F46E5', '#D97706'];
                  return (
                    <div key={tb.tierId} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 truncate">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: dots[idx] }}
                        />
                        <span className="truncate font-sans" style={{ color: 'var(--ink-secondary)' }}>
                          {tb.label}
                        </span>
                      </span>
                      <span className="font-semibold shrink-0">
                        {formatCentsUsd(tb.amountCents)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Coupon & Tax Jurisdiction */}
          <div className="surface-card rounded-xl p-4 space-y-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
                {t.billing.couponCode}
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  placeholder="ORBIT20, SCALE10, CREDIT250"
                  className="flex-1 rounded-lg px-2.5 py-1.5 text-xs font-mono uppercase outline-none"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--ink-primary)',
                  }}
                />
                <GuardedButton
                  role={role}
                  capability="billing:manage"
                  orgId={org.id}
                  targetName="coupon:apply"
                  onAllowed={() =>
                    onUpdateBilling(
                      { ...billingState, couponCode: couponInput.trim().toUpperCase() || null },
                      'billing.coupon_applied',
                      `Applied promo code "${couponInput.trim().toUpperCase() || 'NONE'}".`
                    )
                  }
                  onDenied={onRbacDenied}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#4F46E5] text-white"
                >
                  {t.billing.applyCoupon}
                </GuardedButton>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {Object.keys(PROMO_COUPONS).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      setCouponInput(code);
                      attemptMutate(`coupon:${code}`, () =>
                        onUpdateBilling(
                          { ...billingState, couponCode: code },
                          'billing.coupon_applied',
                          `Selected promo coupon ${code}.`
                        )
                      );
                    }}
                    className="px-2 py-0.5 rounded text-[10.5px] font-mono cursor-pointer"
                    style={{
                      backgroundColor:
                        billingState.couponCode === code ? 'var(--emerald-bg)' : 'var(--bg-subtle)',
                      color:
                        billingState.couponCode === code ? 'var(--emerald-fg)' : 'var(--ink-muted)',
                      border: `1px solid ${billingState.couponCode === code ? 'var(--emerald-border)' : 'var(--border-hairline)'}`,
                    }}
                  >
                    {code}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--ink-muted)' }}>
                {t.billing.taxJurisdiction}
              </label>
              <select
                value={`${billingState.taxLabel}|${billingState.taxRatePercent}`}
                onChange={(e) => {
                  const [label, rateStr] = e.target.value.split('|');
                  const rate = Number(rateStr);
                  attemptMutate('billing:tax', () =>
                    onUpdateBilling(
                      { ...billingState, taxLabel: label, taxRatePercent: rate },
                      'billing.tax_updated',
                      `Updated tax jurisdiction to ${label} (${rate}%).`
                    )
                  );
                }}
                className="w-full rounded-lg px-2.5 py-2 text-xs outline-none cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--ink-primary)',
                }}
              >
                {TAX_PRESETS.map((p) => (
                  <option key={p.label} value={`${p.label}|${p.rate}`}>
                    {p.label} — {p.rate}%
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Right: Printable A4 Commercial Invoice */}
        <div className="xl:col-span-7">
          <div className="print-invoice-sheet surface-card rounded-xl p-5 sm:p-7 space-y-6">
            {/* Invoice Top Brand Header */}
            <div
              className="flex flex-wrap items-start justify-between gap-4 pb-5"
              style={{ borderBottom: '1px solid var(--border-hairline)' }}
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold tracking-tight">OrbitalFlow Cloud Inc.</span>
                  <span
                    className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full"
                    style={{
                      backgroundColor: invoice.proration.hasChange
                        ? 'var(--brand-tint)'
                        : 'var(--emerald-bg)',
                      color: invoice.proration.hasChange
                        ? 'var(--brand-primary)'
                        : 'var(--emerald-fg)',
                    }}
                  >
                    {invoice.proration.hasChange ? t.billing.draftStatus : t.billing.paidStatus}
                  </span>
                </div>
                <p className="text-xs mt-1" style={{ color: 'var(--ink-muted)' }}>
                  548 Market St, PMB 94821 · San Francisco, CA 94104 · EIN 88-4920114
                </p>
              </div>
              <div className="text-left sm:text-right font-mono">
                <div className="text-xs uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  COMMERCIAL INVOICE
                </div>
                <div className="text-sm font-bold mt-0.5">{invoice.invoiceNumber}</div>
              </div>
            </div>

            {/* Bill-to & Dates */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <div
                  className="text-[10.5px] font-semibold uppercase tracking-wider mb-1"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  {t.billing.billTo}
                </div>
                <div className="font-semibold text-sm">{invoice.orgName}</div>
                <div className="mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
                  {invoice.orgAddress}
                </div>
                <div className="mt-1 font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Tax ID: {invoice.orgTaxId}
                </div>
              </div>

              <div className="sm:text-right space-y-1 font-mono text-[11.5px] tabular-nums">
                <div>
                  <span style={{ color: 'var(--ink-muted)' }}>Period: </span>
                  <span className="font-semibold">{invoice.billingPeriodLabel}</span>
                </div>
                <div>
                  <span style={{ color: 'var(--ink-muted)' }}>Issued: </span>
                  <span>{invoice.issueDateIso}</span>
                </div>
                <div>
                  <span style={{ color: 'var(--ink-muted)' }}>Due Date: </span>
                  <span>{invoice.dueDateIso}</span>
                </div>
                <div>
                  <span style={{ color: 'var(--ink-muted)' }}>Plan SLA: </span>
                  <span>{invoice.plan.name} ({invoice.plan.slaUptime})</span>
                </div>
              </div>
            </div>

            {/* Line Items Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr
                    className="text-[10.5px] uppercase tracking-wider font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderTop: '1px solid var(--border-hairline)',
                      borderBottom: '1px solid var(--border-hairline)',
                      color: 'var(--ink-muted)',
                    }}
                  >
                    <th className="py-2 px-2.5">{t.billing.lineDescription}</th>
                    <th className="py-2 px-2 text-right">{t.billing.qty}</th>
                    <th className="py-2 px-2 text-right">{t.billing.unitPrice}</th>
                    <th className="py-2 px-2.5 text-right">{t.billing.amount}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {invoice.lineItems.map((line) => (
                    <tr key={line.id}>
                      <td className="py-2.5 px-2.5 font-medium">{line.description}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums" style={{ color: 'var(--ink-secondary)' }}>
                        {line.quantity.toLocaleString('en-US')}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums" style={{ color: 'var(--ink-secondary)' }}>
                        ${Math.abs(line.unitAmountUsd).toFixed(line.category === 'usage' ? 4 : 2)}
                      </td>
                      <td
                        className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold"
                        style={{
                          color:
                            line.amountCents < 0 ? 'var(--emerald-fg)' : 'var(--ink-primary)',
                        }}
                      >
                        {formatCentsUsd(line.amountCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Totals Footer */}
            <div className="flex justify-end">
              <div className="w-full sm:w-72 space-y-2 text-xs font-mono tabular-nums">
                <div className="flex justify-between">
                  <span className="font-sans" style={{ color: 'var(--ink-muted)' }}>
                    {t.billing.subtotal}
                  </span>
                  <span>{formatCentsUsd(invoice.subtotalCents)}</span>
                </div>

                {invoice.discountCents > 0 && invoice.appliedCoupon && (
                  <div className="flex justify-between" style={{ color: 'var(--emerald-fg)' }}>
                    <span className="font-sans">
                      {t.billing.discount} ({invoice.appliedCoupon.code})
                    </span>
                    <span>-{formatCentsUsd(invoice.discountCents)}</span>
                  </div>
                )}

                <div className="flex justify-between">
                  <span className="font-sans" style={{ color: 'var(--ink-muted)' }}>
                    {invoice.taxLabel} ({invoice.taxRatePercent}%)
                  </span>
                  <span>{formatCentsUsd(invoice.taxCents)}</span>
                </div>

                <div
                  className="flex justify-between items-baseline pt-2.5 text-sm font-bold"
                  style={{ borderTop: '2px solid var(--ink-primary)' }}
                >
                  <span className="font-sans">{t.billing.totalDue}</span>
                  <span style={{ color: 'var(--brand-primary)' }}>
                    {formatCentsUsd(invoice.totalCents)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
