/**
 * Stripe-Style Hybrid Seat + Graduated Usage Metering & Mid-Cycle Proration Engine
 * All monetary amounts are computed in exact integer USD cents to prevent floating-point drift.
 */

export type BillingPlanId = 'starter' | 'growth' | 'enterprise';

export interface BillingPlan {
  id: BillingPlanId;
  name: string;
  seatPriceCents: number;
  includedApiCalls: number;
  slaUptime: string;
}

export interface UsageTier {
  id: string;
  label: string;
  fromCalls: number;
  upToCalls: number | null; // null = infinity
  unitPriceUsd: number;     // USD per 1 API call
}

export interface TierUsageBreakdown {
  tierId: string;
  label: string;
  unitsInTier: number;
  unitPriceUsd: number;
  amountCents: number;
}

export interface ProrationInput {
  currentSeats: number;
  newSeats: number;
  seatPriceCents: number;
  daysRemaining: number;
  daysInCycle: number;
}

export interface ProrationResult {
  hasChange: boolean;
  seatDelta: number;
  prorationFactor: number;
  unusedCreditCents: number;   // negative when crediting unused time on previous seat count
  newChargeCents: number;      // positive charge for remaining cycle on new seat count
  netProrationCents: number;   // newChargeCents + unusedCreditCents
}

export interface PromoCoupon {
  code: string;
  label: string;
  type: 'percent' | 'fixed_cents';
  value: number;         // percent (0-100) or fixed cents
  maxDiscountCents?: number;
}

export interface InvoiceLineItem {
  id: string;
  category: 'subscription' | 'proration_credit' | 'proration_charge' | 'usage';
  description: string;
  quantity: number;
  unitLabel: string;
  unitAmountUsd: number;
  amountCents: number;
}

export interface InvoiceCalculationInput {
  invoiceNumber: string;
  orgName: string;
  orgTaxId: string;
  orgAddress: string;
  planId: BillingPlanId;
  currentSeats: number;
  targetSeats: number;
  daysRemaining: number;
  daysInCycle: number;
  apiCallsCount: number;
  taxRatePercent: number;
  taxLabel: string;
  couponCode: string | null;
  issueDateIso: string;
  dueDateIso: string;
  billingPeriodLabel: string;
}

export interface CommercialInvoice {
  invoiceNumber: string;
  orgName: string;
  orgTaxId: string;
  orgAddress: string;
  plan: BillingPlan;
  issueDateIso: string;
  dueDateIso: string;
  billingPeriodLabel: string;
  apiCallsCount: number;
  tierBreakdowns: TierUsageBreakdown[];
  proration: ProrationResult;
  lineItems: InvoiceLineItem[];
  baseSeatSubtotalCents: number;
  usageSubtotalCents: number;
  prorationNetCents: number;
  subtotalCents: number;
  appliedCoupon: PromoCoupon | null;
  discountCents: number;
  taxableAmountCents: number;
  taxLabel: string;
  taxRatePercent: number;
  taxCents: number;
  totalCents: number;
  effectiveCostPer1kCallsUsd: number;
}

export const BILLING_PLANS: Record<BillingPlanId, BillingPlan> = {
  starter: {
    id: 'starter',
    name: 'Starter Cloud',
    seatPriceCents: 2900,
    includedApiCalls: 100_000,
    slaUptime: '99.9%',
  },
  growth: {
    id: 'growth',
    name: 'Growth Scale',
    seatPriceCents: 5900,
    includedApiCalls: 100_000,
    slaUptime: '99.95%',
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise Dedicated',
    seatPriceCents: 9900,
    includedApiCalls: 100_000,
    slaUptime: '99.99%',
  },
};

export const GRADUATED_USAGE_TIERS: readonly UsageTier[] = [
  { id: 'tier_1', label: 'Tier 1 (0 – 100,000 calls)', fromCalls: 0, upToCalls: 100_000, unitPriceUsd: 0 },
  { id: 'tier_2', label: 'Tier 2 (100,001 – 1,000,000 calls)', fromCalls: 100_000, upToCalls: 1_000_000, unitPriceUsd: 0.002 },
  { id: 'tier_3', label: 'Tier 3 (1,000,001+ calls)', fromCalls: 1_000_000, upToCalls: null, unitPriceUsd: 0.0012 },
] as const;

export const PROMO_COUPONS: Record<string, PromoCoupon> = {
  ORBIT20: {
    code: 'ORBIT20',
    label: '20% Partner Discount (cap $1,500)',
    type: 'percent',
    value: 20,
    maxDiscountCents: 150_000,
  },
  SCALE10: {
    code: 'SCALE10',
    label: '10% Annual Commitment',
    type: 'percent',
    value: 10,
  },
  CREDIT250: {
    code: 'CREDIT250',
    label: '$250 Infrastructure Credit',
    type: 'fixed_cents',
    value: 25_000,
  },
};

export function calculateGraduatedUsage(
  totalCalls: number,
  tiers: readonly UsageTier[] = GRADUATED_USAGE_TIERS
): { breakdowns: TierUsageBreakdown[]; totalUsageCents: number } {
  const safeCalls = Math.max(0, Math.floor(totalCalls));
  const breakdowns: TierUsageBreakdown[] = [];
  let totalUsageCents = 0;

  for (const tier of tiers) {
    const upperBound = tier.upToCalls === null ? Infinity : tier.upToCalls;
    const unitsInTier = Math.max(0, Math.min(safeCalls, upperBound) - tier.fromCalls);
    // unitPriceUsd * 100 gives cents per call
    const amountCents = Math.round(unitsInTier * (tier.unitPriceUsd * 100));
    totalUsageCents += amountCents;
    breakdowns.push({
      tierId: tier.id,
      label: tier.label,
      unitsInTier,
      unitPriceUsd: tier.unitPriceUsd,
      amountCents,
    });
  }

  return { breakdowns, totalUsageCents };
}

export function calculateMidCycleProration(input: ProrationInput): ProrationResult {
  const currentSeats = Math.max(1, Math.floor(input.currentSeats));
  const newSeats = Math.max(1, Math.floor(input.newSeats));
  const daysInCycle = Math.max(1, Math.floor(input.daysInCycle));
  const daysRemaining = Math.max(0, Math.min(daysInCycle, Math.floor(input.daysRemaining)));
  const seatPriceCents = Math.max(0, Math.round(input.seatPriceCents));

  const seatDelta = newSeats - currentSeats;
  const prorationFactor = Number((daysRemaining / daysInCycle).toFixed(6));

  if (seatDelta === 0 || daysRemaining === 0) {
    return {
      hasChange: false,
      seatDelta: 0,
      prorationFactor,
      unusedCreditCents: 0,
      newChargeCents: 0,
      netProrationCents: 0,
    };
  }

  const unusedCreditCents = -Math.round(currentSeats * seatPriceCents * (daysRemaining / daysInCycle));
  const newChargeCents = Math.round(newSeats * seatPriceCents * (daysRemaining / daysInCycle));
  const netProrationCents = newChargeCents + unusedCreditCents;

  return {
    hasChange: true,
    seatDelta,
    prorationFactor,
    unusedCreditCents,
    newChargeCents,
    netProrationCents,
  };
}

export function resolveCoupon(code: string | null): PromoCoupon | null {
  if (!code) return null;
  const normalized = code.trim().toUpperCase();
  return PROMO_COUPONS[normalized] ?? null;
}

export function calculateCommercialInvoice(input: InvoiceCalculationInput): CommercialInvoice {
  const plan = BILLING_PLANS[input.planId];
  const currentSeats = Math.max(1, Math.floor(input.currentSeats));
  const targetSeats = Math.max(1, Math.floor(input.targetSeats));
  const apiCallsCount = Math.max(0, Math.floor(input.apiCallsCount));
  const taxRatePercent = Math.max(0, Math.min(50, input.taxRatePercent));

  const baseSeatSubtotalCents = currentSeats * plan.seatPriceCents;
  const proration = calculateMidCycleProration({
    currentSeats,
    newSeats: targetSeats,
    seatPriceCents: plan.seatPriceCents,
    daysRemaining: input.daysRemaining,
    daysInCycle: input.daysInCycle,
  });

  const { breakdowns: tierBreakdowns, totalUsageCents: usageSubtotalCents } =
    calculateGraduatedUsage(apiCallsCount);

  const lineItems: InvoiceLineItem[] = [
    {
      id: 'line-base-seats',
      category: 'subscription',
      description: `${plan.name} — Base Seat Subscription (${currentSeats} seats)`,
      quantity: currentSeats,
      unitLabel: 'seat/mo',
      unitAmountUsd: plan.seatPriceCents / 100,
      amountCents: baseSeatSubtotalCents,
    },
  ];

  if (proration.hasChange) {
    lineItems.push({
      id: 'line-proration-credit',
      category: 'proration_credit',
      description: `Unused time credit (${currentSeats} seats × ${input.daysRemaining}/${input.daysInCycle} days)`,
      quantity: currentSeats,
      unitLabel: 'prorated',
      unitAmountUsd: -(plan.seatPriceCents * proration.prorationFactor) / 100,
      amountCents: proration.unusedCreditCents,
    });
    lineItems.push({
      id: 'line-proration-charge',
      category: 'proration_charge',
      description: `Remaining cycle charge (${targetSeats} seats × ${input.daysRemaining}/${input.daysInCycle} days)`,
      quantity: targetSeats,
      unitLabel: 'prorated',
      unitAmountUsd: (plan.seatPriceCents * proration.prorationFactor) / 100,
      amountCents: proration.newChargeCents,
    });
  }

  for (const tb of tierBreakdowns) {
    if (tb.unitsInTier > 0 || tb.tierId === 'tier_1') {
      lineItems.push({
        id: `line-${tb.tierId}`,
        category: 'usage',
        description: `Metered API Calls — ${tb.label}`,
        quantity: tb.unitsInTier,
        unitLabel: 'calls',
        unitAmountUsd: tb.unitPriceUsd,
        amountCents: tb.amountCents,
      });
    }
  }

  const subtotalCents = baseSeatSubtotalCents + proration.netProrationCents + usageSubtotalCents;
  const appliedCoupon = resolveCoupon(input.couponCode);

  let discountCents = 0;
  if (appliedCoupon && subtotalCents > 0) {
    if (appliedCoupon.type === 'percent') {
      discountCents = Math.round(subtotalCents * (appliedCoupon.value / 100));
      if (appliedCoupon.maxDiscountCents !== undefined) {
        discountCents = Math.min(discountCents, appliedCoupon.maxDiscountCents);
      }
    } else {
      discountCents = Math.min(subtotalCents, appliedCoupon.value);
    }
  }

  const taxableAmountCents = Math.max(0, subtotalCents - discountCents);
  const taxCents = Math.round(taxableAmountCents * (taxRatePercent / 100));
  const totalCents = taxableAmountCents + taxCents;

  const effectiveCostPer1kCallsUsd =
    apiCallsCount > 0 ? Number(((usageSubtotalCents / 100 / apiCallsCount) * 1000).toFixed(4)) : 0;

  return {
    invoiceNumber: input.invoiceNumber,
    orgName: input.orgName,
    orgTaxId: input.orgTaxId,
    orgAddress: input.orgAddress,
    plan,
    issueDateIso: input.issueDateIso,
    dueDateIso: input.dueDateIso,
    billingPeriodLabel: input.billingPeriodLabel,
    apiCallsCount,
    tierBreakdowns,
    proration,
    lineItems,
    baseSeatSubtotalCents,
    usageSubtotalCents,
    prorationNetCents: proration.netProrationCents,
    subtotalCents,
    appliedCoupon,
    discountCents,
    taxableAmountCents,
    taxLabel: input.taxLabel,
    taxRatePercent,
    taxCents,
    totalCents,
    effectiveCostPer1kCallsUsd,
  };
}

export function formatCentsUsd(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents) / 100;
  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function escapeSafeCsvCell(value: string | number): string {
  const str = String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

/**
 * Generates RFC 4180 formula-safe UTF-8 BOM billing ledger CSV.
 */
export function exportInvoiceCsv(invoice: CommercialInvoice): string {
  const headers = [
    'InvoiceNumber',
    'Organization',
    'BillingPeriod',
    'LineId',
    'Category',
    'Description',
    'Quantity',
    'Unit',
    'UnitAmountUSD',
    'AmountUSD',
  ];

  const rows: string[][] = invoice.lineItems.map((item) => [
    invoice.invoiceNumber,
    invoice.orgName,
    invoice.billingPeriodLabel,
    item.id,
    item.category,
    item.description,
    String(item.quantity),
    item.unitLabel,
    item.unitAmountUsd.toFixed(4),
    (item.amountCents / 100).toFixed(2),
  ]);

  if (invoice.discountCents > 0 && invoice.appliedCoupon) {
    rows.push([
      invoice.invoiceNumber,
      invoice.orgName,
      invoice.billingPeriodLabel,
      'discount',
      'discount',
      `Coupon ${invoice.appliedCoupon.code} (${invoice.appliedCoupon.label})`,
      '1',
      'coupon',
      (-invoice.discountCents / 100).toFixed(2),
      (-invoice.discountCents / 100).toFixed(2),
    ]);
  }

  rows.push([
    invoice.invoiceNumber,
    invoice.orgName,
    invoice.billingPeriodLabel,
    'tax',
    'tax',
    `${invoice.taxLabel} (${invoice.taxRatePercent}%)`,
    '1',
    'tax',
    (invoice.taxCents / 100).toFixed(2),
    (invoice.taxCents / 100).toFixed(2),
  ]);

  rows.push([
    invoice.invoiceNumber,
    invoice.orgName,
    invoice.billingPeriodLabel,
    'total',
    'total',
    'Grand Total Due',
    '1',
    'invoice',
    (invoice.totalCents / 100).toFixed(2),
    (invoice.totalCents / 100).toFixed(2),
  ]);

  const csvBody = [
    headers.map(escapeSafeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeSafeCsvCell).join(',')),
  ].join('\r\n');

  return `\uFEFF${csvBody}`;
}
