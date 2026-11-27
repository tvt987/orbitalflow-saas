import { describe, expect, it } from 'vitest';
import {
  BILLING_PLANS,
  calculateCommercialInvoice,
  calculateGraduatedUsage,
  calculateMidCycleProration,
  exportInvoiceCsv,
  formatCentsUsd,
  resolveCoupon,
} from '../billingMeterEngine';

describe('billingMeterEngine', () => {
  it('charges $0.00 for usage within the free 0–100K Tier 1 bracket', () => {
    expect(calculateGraduatedUsage(0).totalUsageCents).toBe(0);
    expect(calculateGraduatedUsage(50_000).totalUsageCents).toBe(0);
    expect(calculateGraduatedUsage(100_000).totalUsageCents).toBe(0);
  });

  it('calculates Tier 2 graduated usage at $0.002/call accurately', () => {
    const res = calculateGraduatedUsage(250_000);
    // 100k free + 150k * $0.002 = $300.00 = 30,000 cents
    expect(res.breakdowns[0].unitsInTier).toBe(100_000);
    expect(res.breakdowns[1].unitsInTier).toBe(150_000);
    expect(res.breakdowns[1].amountCents).toBe(30_000);
    expect(res.breakdowns[2].unitsInTier).toBe(0);
    expect(res.totalUsageCents).toBe(30_000);
  });

  it('calculates exact boundary at 1,000,000 API calls', () => {
    const res = calculateGraduatedUsage(1_000_000);
    // 900,000 * $0.002 = $1,800.00 = 180,000 cents
    expect(res.totalUsageCents).toBe(180_000);
  });

  it('calculates multi-tier graduated usage across Tier 1, Tier 2, and Tier 3 (1M+ @ $0.0012)', () => {
    const res = calculateGraduatedUsage(1_500_000);
    // Tier 1: 100k -> $0
    // Tier 2: 900k * $0.002 -> $1,800.00 (180,000c)
    // Tier 3: 500k * $0.0012 -> $600.00 (60,000c)
    expect(res.breakdowns[2].unitsInTier).toBe(500_000);
    expect(res.breakdowns[2].amountCents).toBe(60_000);
    expect(res.totalUsageCents).toBe(240_000);
  });

  it('sanitizes negative call values to zero', () => {
    expect(calculateGraduatedUsage(-5000).totalUsageCents).toBe(0);
  });

  it('computes mid-cycle seat upgrade proration credits and charges accurately', () => {
    const res = calculateMidCycleProration({
      currentSeats: 10,
      newSeats: 15,
      seatPriceCents: BILLING_PLANS.growth.seatPriceCents, // $59.00
      daysRemaining: 15,
      daysInCycle: 30,
    });
    expect(res.hasChange).toBe(true);
    expect(res.seatDelta).toBe(5);
    expect(res.prorationFactor).toBe(0.5);
    expect(res.unusedCreditCents).toBe(-29_500); // -$295.00
    expect(res.newChargeCents).toBe(44_250);     // +$442.50
    expect(res.netProrationCents).toBe(14_750);  // +$147.50
  });

  it('computes negative net proration credit for mid-cycle seat downgrade', () => {
    const res = calculateMidCycleProration({
      currentSeats: 20,
      newSeats: 12,
      seatPriceCents: BILLING_PLANS.enterprise.seatPriceCents, // $99.00
      daysRemaining: 10,
      daysInCycle: 30,
    });
    expect(res.hasChange).toBe(true);
    expect(res.seatDelta).toBe(-8);
    expect(res.netProrationCents).toBe(-26_400); // -8 * 9900 / 3
  });

  it('returns zero proration when seat count is unchanged or 0 days remain', () => {
    expect(
      calculateMidCycleProration({
        currentSeats: 10,
        newSeats: 10,
        seatPriceCents: 5900,
        daysRemaining: 14,
        daysInCycle: 30,
      }).hasChange
    ).toBe(false);

    expect(
      calculateMidCycleProration({
        currentSeats: 10,
        newSeats: 25,
        seatPriceCents: 5900,
        daysRemaining: 0,
        daysInCycle: 30,
      }).hasChange
    ).toBe(false);
  });

  it('resolves valid promo coupons case-insensitively and returns null for unknown codes', () => {
    expect(resolveCoupon(' orbit20 ')?.code).toBe('ORBIT20');
    expect(resolveCoupon('CREDIT250')?.type).toBe('fixed_cents');
    expect(resolveCoupon('INVALID')).toBeNull();
    expect(resolveCoupon(null)).toBeNull();
  });

  it('computes complete commercial invoice with proration, graduated tiers, percent coupon, and VAT', () => {
    const invoice = calculateCommercialInvoice({
      invoiceNumber: 'INV-2026-001',
      orgName: 'Acme Fintech Ltd',
      orgTaxId: 'GB-992841203',
      orgAddress: '22 Bishopsgate, London EC2N 4BQ, UK',
      planId: 'growth',
      currentSeats: 10,
      targetSeats: 15,
      daysRemaining: 15,
      daysInCycle: 30,
      apiCallsCount: 250_000,
      taxRatePercent: 20,
      taxLabel: 'UK VAT',
      couponCode: 'SCALE10',
      issueDateIso: '2026-11-27',
      dueDateIso: '2026-12-27',
      billingPeriodLabel: 'Nov 1 – Nov 30, 2026',
    });

    // Base seats: 10 * 5900 = 59,000
    // Net proration: +14,750
    // Usage: 30,000
    // Subtotal: 103,750 ($1,037.50)
    // SCALE10 (10%): 10,375
    // Taxable: 93,375
    // UK VAT 20%: 18,675
    // Total: 112,050 ($1,120.50)
    expect(invoice.baseSeatSubtotalCents).toBe(59_000);
    expect(invoice.prorationNetCents).toBe(14_750);
    expect(invoice.usageSubtotalCents).toBe(30_000);
    expect(invoice.subtotalCents).toBe(103_750);
    expect(invoice.discountCents).toBe(10_375);
    expect(invoice.taxableAmountCents).toBe(93_375);
    expect(invoice.taxCents).toBe(18_675);
    expect(invoice.totalCents).toBe(112_050);
  });

  it('enforces max discount cap on ORBIT20 coupon for large enterprise invoices', () => {
    const invoice = calculateCommercialInvoice({
      invoiceNumber: 'INV-2026-999',
      orgName: 'Enterprise Whale',
      orgTaxId: 'US-881234',
      orgAddress: 'San Francisco, CA',
      planId: 'enterprise',
      currentSeats: 100,
      targetSeats: 100,
      daysRemaining: 10,
      daysInCycle: 30,
      apiCallsCount: 5_000_000,
      taxRatePercent: 0,
      taxLabel: 'Tax Exempt',
      couponCode: 'ORBIT20',
      issueDateIso: '2026-11-27',
      dueDateIso: '2026-12-27',
      billingPeriodLabel: 'Nov 2026',
    });
    // Subtotal > $15,000, 20% would exceed cap -> capped at $1,500 (150,000 cents)
    expect(invoice.discountCents).toBe(150_000);
    expect(invoice.taxCents).toBe(0);
  });

  it('never lets fixed credit coupon reduce taxable total below $0', () => {
    const invoice = calculateCommercialInvoice({
      invoiceNumber: 'INV-2026-002',
      orgName: 'Small Startup',
      orgTaxId: 'SG-1234',
      orgAddress: 'Singapore',
      planId: 'starter',
      currentSeats: 2, // $58
      targetSeats: 2,
      daysRemaining: 10,
      daysInCycle: 30,
      apiCallsCount: 20_000, // $0
      taxRatePercent: 9,
      taxLabel: 'SG GST',
      couponCode: 'CREDIT250', // $250 credit > $58 subtotal
      issueDateIso: '2026-11-27',
      dueDateIso: '2026-12-27',
      billingPeriodLabel: 'Nov 2026',
    });
    expect(invoice.discountCents).toBe(5800);
    expect(invoice.taxableAmountCents).toBe(0);
    expect(invoice.totalCents).toBe(0);
  });

  it('formats positive, zero, and negative USD cents cleanly', () => {
    expect(formatCentsUsd(0)).toBe('$0.00');
    expect(formatCentsUsd(112_050)).toBe('$1,120.50');
    expect(formatCentsUsd(-29_500)).toBe('-$295.00');
  });

  it('exports UTF-8 BOM RFC 4180 CSV neutralizing spreadsheet formula injection', () => {
    const invoice = calculateCommercialInvoice({
      invoiceNumber: 'INV-SAFE-1',
      orgName: '=HYPERLINK("http://evil.example","Click")',
      orgTaxId: 'GB-123',
      orgAddress: 'London',
      planId: 'starter',
      currentSeats: 3,
      targetSeats: 3,
      daysRemaining: 15,
      daysInCycle: 30,
      apiCallsCount: 150_000,
      taxRatePercent: 10,
      taxLabel: 'VAT',
      couponCode: 'SCALE10',
      issueDateIso: '2026-11-27',
      dueDateIso: '2026-12-27',
      billingPeriodLabel: 'Nov 2026',
    });
    const csv = exportInvoiceCsv(invoice);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain('Grand Total Due');
    expect(csv).toContain('Coupon SCALE10');
  });
});
