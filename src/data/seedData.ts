import type { AuditEntryInput } from '../engines/auditLedgerEngine';
import type { BillingPlanId } from '../engines/billingMeterEngine';
import type { SprintTask, WipLimits } from '../engines/sprintGanttEngine';
import {
  type ScopedApiKeyRecord,
  type WebhookDeliveryRecord,
  computeBackoffSchedule,
  generateScopedApiKey,
  signWebhookPayloadSync,
} from '../engines/webhookCryptoEngine';

export interface OrganizationProfile {
  id: string;
  slug: string;
  name: string;
  prefix: string;
  region: string;
  industry: string;
  taxId: string;
  address: string;
  taxLabel: string;
  taxRatePercent: number;
  planId: BillingPlanId;
  currentSeats: number;
  targetSeats: number;
  daysRemaining: number;
  daysInCycle: number;
  apiCallsCount: number;
  defaultCoupon: string | null;
  invoiceNumber: string;
  billingPeriodLabel: string;
  webhookEndpoint: string;
  webhookSecret: string;
  wipLimits: WipLimits;
  primaryActor: string;
}

export const ORGANIZATIONS: readonly OrganizationProfile[] = [
  {
    id: 'org-acme',
    slug: 'acme-fintech',
    name: 'Acme Fintech Ltd',
    prefix: 'ACM',
    region: 'eu-west-2 (London)',
    industry: 'B2B Payments & Treasury',
    taxId: 'GB-992841203',
    address: '22 Bishopsgate, Floor 31, London EC2N 4BQ, United Kingdom',
    taxLabel: 'UK VAT',
    taxRatePercent: 20,
    planId: 'growth',
    currentSeats: 18,
    targetSeats: 24,
    daysRemaining: 14,
    daysInCycle: 30,
    apiCallsCount: 1_420_000,
    defaultCoupon: 'SCALE10',
    invoiceNumber: 'INV-ACM-2026-114',
    billingPeriodLabel: 'Nov 1 – Nov 30, 2026',
    webhookEndpoint: 'https://hooks.acmefintech.co.uk/v2/orbital-events',
    webhookSecret: 'whsec_acme_live_9f8a7c6b5d4e3f2a1b0c9d8e7f6a5b4c',
    wipLimits: { backlog: 99, in_progress: 3, in_review: 2, done: 99 },
    primaryActor: 'claire.vance@acmefintech.co.uk',
  },
  {
    id: 'org-nordic',
    slug: 'nordic-health',
    name: 'Nordic Health Ops',
    prefix: 'NHO',
    region: 'eu-north-1 (Stockholm)',
    industry: 'Clinical Data Infrastructure',
    taxId: 'SE-556912834001',
    address: 'Kungsgatan 44, 111 35 Stockholm, Sweden',
    taxLabel: 'EU SE VAT',
    taxRatePercent: 25,
    planId: 'enterprise',
    currentSeats: 32,
    targetSeats: 38,
    daysRemaining: 18,
    daysInCycle: 30,
    apiCallsCount: 2_650_000,
    defaultCoupon: 'ORBIT20',
    invoiceNumber: 'INV-NHO-2026-089',
    billingPeriodLabel: 'Nov 1 – Nov 30, 2026',
    webhookEndpoint: 'https://ingress.nordichealth.se/webhooks/orbital',
    webhookSecret: 'whsec_nordic_live_4c3b2a1908f7e6d5c4b3a29182736455',
    wipLimits: { backlog: 99, in_progress: 3, in_review: 2, done: 99 },
    primaryActor: 'erik.lindqvist@nordichealth.se',
  },
  {
    id: 'org-pacific',
    slug: 'pacific-retail',
    name: 'Pacific Retail Group',
    prefix: 'PRG',
    region: 'ap-southeast-1 (Singapore)',
    industry: 'Omnichannel ERP & POS',
    taxId: 'SG-201938472K',
    address: '8 Marina View, #24-02 Asia Square Tower 1, Singapore 018960',
    taxLabel: 'SG GST',
    taxRatePercent: 9,
    planId: 'growth',
    currentSeats: 22,
    targetSeats: 22,
    daysRemaining: 11,
    daysInCycle: 30,
    apiCallsCount: 780_000,
    defaultCoupon: 'CREDIT250',
    invoiceNumber: 'INV-PRG-2026-207',
    billingPeriodLabel: 'Nov 1 – Nov 30, 2026',
    webhookEndpoint: 'https://erp.pacificretail.sg/api/webhooks/orbitalflow',
    webhookSecret: 'whsec_pacific_live_778899aabbccddeeff00112233445566',
    wipLimits: { backlog: 99, in_progress: 3, in_review: 2, done: 99 },
    primaryActor: 'minh.tran@pacificretail.sg',
  },
];

export const INITIAL_TASKS_BY_ORG: Record<string, SprintTask[]> = {
  'org-acme': [
    {
      id: 'acm-101',
      key: 'ACM-101',
      orgId: 'org-acme',
      title: 'PostgreSQL RLS tenant_id policy & composite index migration',
      assignee: 'T. Van Tinh',
      status: 'done',
      priority: 'urgent',
      storyPoints: 5,
      durationDays: 3,
      dependencies: [],
      completedDay: 3,
      tags: ['postgresql', 'rls'],
      description: `## Objective
Enforce zero-leakage multi-tenant storage isolation via PostgreSQL \`FORCE ROW LEVEL SECURITY\` across all 14 operational tables.

- Bind \`SET LOCAL app.current_tenant\` inside every PgBouncer transaction block
- Add covering composite index \`(tenant_id, created_at DESC)\`
- Verify cross-tenant read/write rejection under automated integration suite

\`\`\`sql
ALTER TABLE sprint_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE sprint_issues FORCE ROW LEVEL SECURITY;
\`\`\``,
      comments: [
        {
          id: 'cmt_acm_101_1',
          author: 'T. Van Tinh',
          role: 'Owner',
          body: 'Composite covering indexes cut tenant-scoped p99 query latency from 64ms down to 7.8ms under PgBouncer transaction pooling.',
          createdAtIso: '2026-11-25T14:22:00.000Z',
        },
      ],
    },
    {
      id: 'acm-102',
      key: 'ACM-102',
      orgId: 'org-acme',
      title: 'Redis distributed idempotency lock for SEPA ledger payouts',
      assignee: 'M. Kovacs',
      status: 'done',
      priority: 'urgent',
      storyPoints: 8,
      durationDays: 4,
      dependencies: ['acm-101'],
      completedDay: 6,
      tags: ['redis', 'concurrency'],
      description: `## Concurrency Contract
Prevent double-payout races under concurrent retry storms using atomic \`SET NX PX\` fencing tokens and an owner-verified Lua release script.

> All settlement endpoints require an \`Idempotency-Key\` header cached for 24 hours post-commit.`,
      comments: [
        {
          id: 'cmt_acm_102_1',
          author: 'M. Kovacs',
          role: 'Admin',
          body: 'Stress tested with 1,000 duplicate concurrent POSTs — exactly 1 commit executed, 999 served deterministically from cached response.',
          createdAtIso: '2026-11-26T09:15:00.000Z',
        },
      ],
    },
    {
      id: 'acm-103',
      key: 'ACM-103',
      orgId: 'org-acme',
      title: 'Webhook HMAC-SHA256 replay window verifier middleware',
      assignee: 'S. Patel',
      status: 'in_review',
      priority: 'high',
      storyPoints: 5,
      durationDays: 2,
      dependencies: ['acm-101'],
      tags: ['security', 'crypto'],
      description: `## Security Requirements
- Compute RFC 2104 \`HMAC-SHA256\` over \`{unix_timestamp}.{raw_body}\`
- Enforce constant-time digest comparison via \`CryptographicOperations.FixedTimeEquals\`
- Reject replayed events outside the **±300 second** tolerance window`,
      comments: [
        {
          id: 'cmt_acm_103_1',
          author: 'S. Patel',
          role: 'Member',
          body: 'Middleware PR ready for review. Verified constant-time compare against malformed hex and stale timestamps.',
          createdAtIso: '2026-11-27T08:40:00.000Z',
        },
      ],
    },
    {
      id: 'acm-104',
      key: 'ACM-104',
      orgId: 'org-acme',
      title: 'Graduated usage billing aggregator (Dapper batch upsert)',
      assignee: 'T. Van Tinh',
      status: 'in_progress',
      priority: 'urgent',
      storyPoints: 8,
      durationDays: 4,
      dependencies: ['acm-102'],
      tags: ['dotnet', 'billing'],
      description: `## Architecture Spec
Aggregate metered API events per tenant in exact integer **USD cents** to eliminate IEEE-754 floating-point drift across billing cycles.

- Tier 1: \`0 - 100,000\` calls included (**$0.00**)
- Tier 2: \`100,001 - 1,000,000\` calls at \`$0.002/call\`
- Tier 3: \`1,000,001+\` calls at \`$0.0012/call\`

\`\`\`csharp
var result = BillingProrationCalculator.CalculateInvoice(request);
\`\`\``,
      comments: [
        {
          id: 'cmt_acm_104_1',
          author: 'C. Vance',
          role: 'Owner',
          body: 'Please ensure mid-cycle seat proration emits separate unused-time credit and remaining-cycle charge line items.',
          createdAtIso: '2026-11-27T10:05:00.000Z',
        },
        {
          id: 'cmt_acm_104_2',
          author: 'T. Van Tinh',
          role: 'Admin',
          body: 'Confirmed — both frontend TypeScript engine and .NET 10 BillingProrationCalculator share identical integer-cent rounding.',
          createdAtIso: '2026-11-27T11:18:00.000Z',
        },
      ],
    },
    {
      id: 'acm-105',
      key: 'ACM-105',
      orgId: 'org-acme',
      title: 'Stripe proration invoice PDF & CSV ledger reconciliation',
      assignee: 'C. Vance',
      status: 'in_progress',
      priority: 'high',
      storyPoints: 5,
      durationDays: 2,
      dependencies: ['acm-103'],
      tags: ['billing', 'export'],
      description: `## Deliverable
Generate A4 print-ready commercial invoices and RFC 4180 formula-safe **UTF-8 BOM** CSV ledgers reconciled against Stripe proration deltas.`,
      comments: [],
    },
    {
      id: 'acm-106',
      key: 'ACM-106',
      orgId: 'org-acme',
      title: 'SOC2 hash-chained audit export & load test at 5,000 RPS',
      assignee: 'T. Van Tinh',
      status: 'backlog',
      priority: 'high',
      storyPoints: 5,
      durationDays: 3,
      dependencies: ['acm-104', 'acm-105'],
      tags: ['sla', 'audit'],
      description: `## Release Gate
Validate end-to-end **SHA-256** audit chain continuity under 5,000 RPS load while asserting p99 API latency stays under **45ms**.`,
      comments: [],
    },
  ],
  'org-nordic': [
    {
      id: 'nho-201',
      key: 'NHO-201',
      orgId: 'org-nordic',
      title: 'FHIR R4 patient record schema partitioning by clinic_tenant',
      assignee: 'E. Lindqvist',
      status: 'done',
      priority: 'urgent',
      storyPoints: 8,
      durationDays: 3,
      dependencies: [],
      completedDay: 2,
      tags: ['postgresql', 'fhir'],
    },
    {
      id: 'nho-202',
      key: 'NHO-202',
      orgId: 'org-nordic',
      title: 'Zero-trust RBAC policy guard & Viewer lockout audit hooks',
      assignee: 'A. Bergstrom',
      status: 'done',
      priority: 'high',
      storyPoints: 5,
      durationDays: 3,
      dependencies: ['nho-201'],
      completedDay: 5,
      tags: ['rbac', 'compliance'],
    },
    {
      id: 'nho-203',
      key: 'NHO-203',
      orgId: 'org-nordic',
      title: 'Clinical telemetry API metering & burst rate limiter',
      assignee: 'T. Van Tinh',
      status: 'in_progress',
      priority: 'urgent',
      storyPoints: 8,
      durationDays: 4,
      dependencies: ['nho-202'],
      tags: ['redis', 'metering'],
    },
    {
      id: 'nho-204',
      key: 'NHO-204',
      orgId: 'org-nordic',
      title: 'Webhook dead-letter exponential backoff worker (.NET 8)',
      assignee: 'F. Holm',
      status: 'in_review',
      priority: 'medium',
      storyPoints: 3,
      durationDays: 2,
      dependencies: ['nho-201'],
      tags: ['webhooks', 'dotnet'],
    },
    {
      id: 'nho-205',
      key: 'NHO-205',
      orgId: 'org-nordic',
      title: 'EU GDPR VAT invoice localization & regional signing keys',
      assignee: 'E. Lindqvist',
      status: 'backlog',
      priority: 'high',
      storyPoints: 5,
      durationDays: 2,
      dependencies: ['nho-203', 'nho-204'],
      tags: ['eu-vat', 'release'],
    },
  ],
  'org-pacific': [
    {
      id: 'prg-301',
      key: 'PRG-301',
      orgId: 'org-pacific',
      title: '700-store POS voucher optimistic concurrency token guard',
      assignee: 'T. Van Tinh',
      status: 'done',
      priority: 'urgent',
      storyPoints: 8,
      durationDays: 3,
      dependencies: [],
      completedDay: 3,
      tags: ['concurrency', 'pos'],
    },
    {
      id: 'prg-302',
      key: 'PRG-302',
      orgId: 'org-pacific',
      title: 'Dapper SQL read-replica routing for flash-sale promotions',
      assignee: 'M. Tran',
      status: 'done',
      priority: 'urgent',
      storyPoints: 5,
      durationDays: 3,
      dependencies: ['prg-301'],
      completedDay: 6,
      tags: ['dapper', 'sql'],
    },
    {
      id: 'prg-303',
      key: 'PRG-303',
      orgId: 'org-pacific',
      title: 'Scoped API key rotation workflow for franchise ERP connectors',
      assignee: 'K. Lim',
      status: 'in_review',
      priority: 'high',
      storyPoints: 3,
      durationDays: 2,
      dependencies: ['prg-301'],
      tags: ['apikeys', 'erp'],
    },
    {
      id: 'prg-304',
      key: 'PRG-304',
      orgId: 'org-pacific',
      title: 'Multi-store usage metering rollup & SG GST invoice generator',
      assignee: 'T. Van Tinh',
      status: 'in_progress',
      priority: 'high',
      storyPoints: 5,
      durationDays: 3,
      dependencies: ['prg-302'],
      tags: ['billing', 'gst'],
    },
    {
      id: 'prg-305',
      key: 'PRG-305',
      orgId: 'org-pacific',
      title: 'Black Friday chaos drill & 429 webhook replay validation',
      assignee: 'M. Tran',
      status: 'backlog',
      priority: 'medium',
      storyPoints: 5,
      durationDays: 2,
      dependencies: ['prg-304', 'prg-303'],
      tags: ['chaos', 'sla'],
    },
  ],
};

export function buildInitialApiKeys(): ScopedApiKeyRecord[] {
  const k1 = generateScopedApiKey({
    orgId: 'org-acme',
    name: 'Treasury Settlement Worker',
    environment: 'live',
    scopes: ['billing:read', 'webhooks:write', 'audit:read'],
    createdBy: 'claire.vance@acmefintech.co.uk',
    createdAtIso: '2026-11-10T09:12:00.000Z',
    seed: 1001,
  }).record;
  k1.lastUsedAtIso = '2026-11-27T11:32:00.000Z';

  const k2 = generateScopedApiKey({
    orgId: 'org-acme',
    name: 'Staging CI Pipeline',
    environment: 'test',
    scopes: ['issues:read', 'issues:write'],
    createdBy: 'tinh@orbitalflow.dev',
    createdAtIso: '2026-11-18T14:40:00.000Z',
    seed: 1002,
  }).record;
  k2.lastUsedAtIso = '2026-11-27T10:15:00.000Z';

  const k3 = generateScopedApiKey({
    orgId: 'org-nordic',
    name: 'FHIR Telemetry Ingest',
    environment: 'live',
    scopes: ['billing:read', 'webhooks:write', 'issues:read'],
    createdBy: 'erik.lindqvist@nordichealth.se',
    createdAtIso: '2026-11-05T07:05:00.000Z',
    seed: 2001,
  }).record;
  k3.lastUsedAtIso = '2026-11-27T11:28:00.000Z';

  const k4 = generateScopedApiKey({
    orgId: 'org-pacific',
    name: 'POS 700-Store Sync Agent',
    environment: 'live',
    scopes: ['issues:write', 'billing:read', 'webhooks:write'],
    createdBy: 'minh.tran@pacificretail.sg',
    createdAtIso: '2026-11-01T04:20:00.000Z',
    seed: 3001,
  }).record;
  k4.lastUsedAtIso = '2026-11-27T11:39:00.000Z';

  return [k1, k2, k3, k4];
}

export function buildInitialWebhooks(): WebhookDeliveryRecord[] {
  const ts1 = 1795779200;
  const ts2 = 1795779540;
  const ts3 = 1795779820;

  const makeSeedDelivery = (params: {
    id: string;
    org: OrganizationProfile;
    eventType: string;
    payload: Record<string, unknown>;
    scenario: '200_ok' | '500_timeout' | '429_rate_limit';
    ts: number;
  }): WebhookDeliveryRecord => {
    const payloadJson = JSON.stringify(params.payload, null, 2);
    const { header } = signWebhookPayloadSync(params.org.webhookSecret, payloadJson, params.ts);
    const createdAtIso = new Date(params.ts * 1000).toISOString();
    const isOk = params.scenario === '200_ok';
    const is429 = params.scenario === '429_rate_limit';
    const httpStatus = isOk ? 200 : is429 ? 429 : 500;
    const latencyMs = isOk ? 38 : is429 ? 64 : 5018;
    const responseBody = isOk
      ? JSON.stringify({ received: true, idempotent: true, tenant: params.org.slug })
      : is429
        ? JSON.stringify({ error: 'rate_limit_exceeded', retryAfterSec: 4 })
        : JSON.stringify({ error: 'gateway_timeout', message: 'Upstream consumer exceeded 5000ms budget' });

    return {
      id: params.id,
      orgId: params.org.id,
      eventType: params.eventType,
      endpointUrl: params.org.webhookEndpoint,
      payloadJson,
      signingSecret: params.org.webhookSecret,
      scenario: params.scenario,
      status: isOk ? 'delivered' : 'retrying',
      httpStatus,
      signatureHeader: header,
      createdAtIso,
      attempts: [
        {
          attemptNumber: 1,
          timestampIso: createdAtIso,
          httpStatus,
          latencyMs,
          signatureHeader: header,
          responseBody,
          retryAfterSec: is429 ? 4 : undefined,
        },
      ],
      retrySchedule: isOk
        ? []
        : computeBackoffSchedule({
            maxAttempts: 5,
            baseDelayMs: is429 ? 4000 : 1500,
            maxDelayMs: 60_000,
            jitterMode: 'equal',
            startEpochMs: params.ts * 1000,
            seed: params.ts,
          }),
    };
  };

  const [acme, nordic, pacific] = ORGANIZATIONS;
  return [
    makeSeedDelivery({
      id: 'evt_acm_0981',
      org: acme,
      eventType: 'invoice.proration_computed',
      payload: {
        id: 'evt_acm_0981',
        tenant_id: 'org-acme',
        seats_before: 18,
        seats_after: 24,
        net_proration_cents: 16520,
      },
      scenario: '200_ok',
      ts: ts1,
    }),
    makeSeedDelivery({
      id: 'evt_acm_0982',
      org: acme,
      eventType: 'usage.tier_crossed',
      payload: {
        id: 'evt_acm_0982',
        tenant_id: 'org-acme',
        tier: 'tier_3',
        calls_mtd: 1420000,
        rate_usd: 0.0012,
      },
      scenario: '500_timeout',
      ts: ts2,
    }),
    makeSeedDelivery({
      id: 'evt_acm_0983',
      org: acme,
      eventType: 'sprint.critical_path_shifted',
      payload: {
        id: 'evt_acm_0983',
        tenant_id: 'org-acme',
        task_key: 'ACM-104',
        project_duration_days: 14,
      },
      scenario: '429_rate_limit',
      ts: ts3,
    }),
    makeSeedDelivery({
      id: 'evt_nho_4410',
      org: nordic,
      eventType: 'usage.metering_synced',
      payload: {
        id: 'evt_nho_4410',
        tenant_id: 'org-nordic',
        calls_mtd: 2650000,
        region: 'eu-north-1',
      },
      scenario: '500_timeout',
      ts: ts2,
    }),
    makeSeedDelivery({
      id: 'evt_prg_7721',
      org: pacific,
      eventType: 'pos.voucher_batch_settled',
      payload: {
        id: 'evt_prg_7721',
        tenant_id: 'org-pacific',
        stores_synced: 712,
        p99_latency_ms: 41,
      },
      scenario: '429_rate_limit',
      ts: ts3,
    }),
  ];
}

export const INITIAL_AUDIT_SEED: readonly AuditEntryInput[] = [
  {
    id: 'aud_00001',
    timestampIso: '2026-11-27T07:10:00.000Z',
    orgId: 'org-acme',
    orgName: 'Acme Fintech Ltd',
    actor: 'claire.vance@acmefintech.co.uk',
    role: 'Owner',
    action: 'org.rls_policy_verified',
    category: 'governance',
    target: 'tenant_id=org-acme',
    outcome: 'allowed',
    detail: 'Verified PostgreSQL Row-Level Security isolation across 14 tenant tables.',
  },
  {
    id: 'aud_00002',
    timestampIso: '2026-11-27T08:05:00.000Z',
    orgId: 'org-acme',
    orgName: 'Acme Fintech Ltd',
    actor: 'tinh@orbitalflow.dev',
    role: 'Admin',
    action: 'issue.transition',
    category: 'delivery',
    target: 'ACM-102',
    outcome: 'allowed',
    detail: 'Transitioned ACM-102 (Redis idempotency lock) to done; CPM critical path recalculated.',
  },
  {
    id: 'aud_00003',
    timestampIso: '2026-11-27T08:42:00.000Z',
    orgId: 'org-acme',
    orgName: 'Acme Fintech Ltd',
    actor: 'compliance.readonly@acmefintech.co.uk',
    role: 'Viewer',
    action: 'apikey.rotate',
    category: 'security',
    target: 'Treasury Settlement Worker',
    outcome: 'denied',
    detail: 'Role "Viewer" lacks "apikey:rotate". Requires Admin or higher.',
  },
  {
    id: 'aud_00004',
    timestampIso: '2026-11-27T09:15:00.000Z',
    orgId: 'org-nordic',
    orgName: 'Nordic Health Ops',
    actor: 'erik.lindqvist@nordichealth.se',
    role: 'Owner',
    action: 'billing.proration_preview',
    category: 'billing',
    target: 'INV-NHO-2026-089',
    outcome: 'allowed',
    detail: 'Simulated mid-cycle seat upgrade 32 -> 38 seats (18/30 days remaining) with ORBIT20.',
  },
  {
    id: 'aud_00005',
    timestampIso: '2026-11-27T10:28:00.000Z',
    orgId: 'org-pacific',
    orgName: 'Pacific Retail Group',
    actor: 'minh.tran@pacificretail.sg',
    role: 'Admin',
    action: 'webhook.delivery_alert',
    category: 'security',
    target: 'evt_prg_7721',
    outcome: 'allowed',
    detail: 'Endpoint returned HTTP 429; queued 5 exponential backoff retries with equal jitter.',
  },
];
