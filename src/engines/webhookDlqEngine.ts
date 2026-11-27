/**
 * Webhook Event Inspector & Dead-Letter Queue (DLQ) Replay Engine
 *
 * Manages realistic outgoing Stripe / Slack / GitHub webhook deliveries
 * (200 OK, 502 Bad Gateway, 429 Rate Limited, TIMEOUT) with RFC 2104
 * HMAC-SHA256 signatures, exponential backoff attempt traces, and
 * RBAC-enforced (Owner / Admin only) single & batch DLQ replay.
 */

import { type PolicyEvaluation, type RbacRole, evaluatePolicy } from './rbacEngine';
import {
  type WebhookVerificationResult,
  signWebhookPayloadSync,
  verifyWebhookSignature,
} from './webhookCryptoEngine';

export type WebhookProvider = 'stripe' | 'slack' | 'github';
export type DlqDeliveryOutcome =
  | '200_ok'
  | '502_bad_gateway'
  | '429_rate_limited'
  | 'timeout';
export type DlqQueueStatus = 'delivered' | 'dlq' | 'replayed';

export interface DlqAttemptTrace {
  attempt: number;
  timestampIso: string;
  outcome: DlqDeliveryOutcome;
  httpStatus: number | null;
  statusLabel: string;
  latencyMs: number;
  backoffDelayMs: number;
  signatureHeader: string;
  responseSnippet: string;
}

export interface WebhookDlqEvent {
  id: string;
  orgId: string;
  provider: WebhookProvider;
  eventType: string;
  endpointUrl: string;
  signingSecret: string;
  payloadJson: string;
  queueStatus: DlqQueueStatus;
  latestOutcome: DlqDeliveryOutcome;
  httpStatus: number | null;
  statusLabel: string;
  signatureHeader: string;
  signatureTimestampUnix: number;
  signatureVerified: boolean;
  createdAtIso: string;
  lastAttemptAtIso: string;
  maxRetries: number;
  attempts: DlqAttemptTrace[];
  failureReason: string | null;
}

export interface DlqReplaySingleResult {
  ok: boolean;
  httpStatus: 200 | 403;
  policy: PolicyEvaluation;
  event: WebhookDlqEvent;
  newSignatureHeader: string | null;
}

export interface DlqReplayBatchResult {
  ok: boolean;
  httpStatus: 200 | 403;
  policy: PolicyEvaluation;
  replayedIds: string[];
  replayedCount: number;
  events: WebhookDlqEvent[];
}

export interface DlqSummaryMetrics {
  total: number;
  deliveredCount: number;
  dlqCount: number;
  replayedCount: number;
  failedRatePercent: number;
  avgLatencyMs: number;
  byProvider: Record<WebhookProvider, number>;
}

export interface DlqFilterOptions {
  orgId: string;
  provider?: 'all' | WebhookProvider;
  queueStatus?: 'all' | DlqQueueStatus;
  outcome?: 'all' | DlqDeliveryOutcome;
  search?: string;
}

const OUTCOME_META: Record<
  DlqDeliveryOutcome,
  { httpStatus: number | null; statusLabel: string; latencyMs: number; responseSnippet: string }
> = {
  '200_ok': {
    httpStatus: 200,
    statusLabel: '200 OK',
    latencyMs: 39,
    responseSnippet: '{"received":true,"idempotent":true,"ack":"ok"}',
  },
  '502_bad_gateway': {
    httpStatus: 502,
    statusLabel: '502 Bad Gateway',
    latencyMs: 1184,
    responseSnippet: '{"error":"bad_gateway","upstream":"nginx-ingress-eu2","retryable":true}',
  },
  '429_rate_limited': {
    httpStatus: 429,
    statusLabel: '429 Rate Limited',
    latencyMs: 74,
    responseSnippet: '{"error":"rate_limited","retry_after_sec":16,"bucket":"webhooks-burst"}',
  },
  timeout: {
    httpStatus: null,
    statusLabel: 'TIMEOUT',
    latencyMs: 5000,
    responseSnippet: 'ETIMEDOUT: Upstream socket did not respond within 5000ms SLA deadline',
  },
};

function makeBackoffTrace(params: {
  secret: string;
  payloadJson: string;
  startUnix: number;
  outcomes: readonly DlqDeliveryOutcome[];
}): { attempts: DlqAttemptTrace[]; latestSig: string; latestTs: number } {
  const attempts: DlqAttemptTrace[] = [];
  let cursorMs = params.startUnix * 1000;
  let latestSig = '';
  let latestTs = params.startUnix;

  for (let i = 0; i < params.outcomes.length; i++) {
    const attemptNum = i + 1;
    const backoffDelayMs = i === 0 ? 0 : 1000 * Math.pow(2, i - 1); // 0, 1s, 2s, 4s, 8s
    cursorMs += backoffDelayMs;
    const tsUnix = Math.floor(cursorMs / 1000);
    const outcome = params.outcomes[i];
    const meta = OUTCOME_META[outcome];
    const signed = signWebhookPayloadSync(params.secret, params.payloadJson, tsUnix);
    latestSig = signed.header;
    latestTs = tsUnix;

    attempts.push({
      attempt: attemptNum,
      timestampIso: new Date(cursorMs).toISOString(),
      outcome,
      httpStatus: meta.httpStatus,
      statusLabel: meta.statusLabel,
      latencyMs: meta.latencyMs + i * 11,
      backoffDelayMs,
      signatureHeader: signed.header,
      responseSnippet: meta.responseSnippet,
    });
  }

  return { attempts, latestSig, latestTs };
}

function buildSeedEvent(params: {
  id: string;
  orgId: string;
  provider: WebhookProvider;
  eventType: string;
  endpointUrl: string;
  signingSecret: string;
  payload: Record<string, unknown>;
  startUnix: number;
  outcomes: readonly DlqDeliveryOutcome[];
  failureReason: string | null;
}): WebhookDlqEvent {
  const payloadJson = JSON.stringify(params.payload, null, 2);
  const { attempts, latestSig, latestTs } = makeBackoffTrace({
    secret: params.signingSecret,
    payloadJson,
    startUnix: params.startUnix,
    outcomes: params.outcomes,
  });

  const last = attempts[attempts.length - 1];
  const isDelivered = last.outcome === '200_ok';

  return {
    id: params.id,
    orgId: params.orgId,
    provider: params.provider,
    eventType: params.eventType,
    endpointUrl: params.endpointUrl,
    signingSecret: params.signingSecret,
    payloadJson,
    queueStatus: isDelivered ? 'delivered' : 'dlq',
    latestOutcome: last.outcome,
    httpStatus: last.httpStatus,
    statusLabel: last.statusLabel,
    signatureHeader: latestSig,
    signatureTimestampUnix: latestTs,
    signatureVerified: true,
    createdAtIso: attempts[0].timestampIso,
    lastAttemptAtIso: last.timestampIso,
    maxRetries: 4,
    attempts,
    failureReason: isDelivered ? null : params.failureReason,
  };
}

export function buildInitialDlqEvents(): WebhookDlqEvent[] {
  const acmeSecret = 'whsec_acme_live_9f8a7c6b5d4e3f2a1b0c9d8e7f6a5b4c';
  const nordicSecret = 'whsec_nordic_live_4c3b2a1908f7e6d5c4b3a29182736455';
  const pacificSecret = 'whsec_pacific_live_778899aabbccddeeff00112233445566';

  return [
    buildSeedEvent({
      id: 'dlq_str_9101',
      orgId: 'org-acme',
      provider: 'stripe',
      eventType: 'invoice.payment_failed',
      endpointUrl: 'https://hooks.acmefintech.co.uk/v2/stripe-billing',
      signingSecret: acmeSecret,
      startUnix: 1795780100,
      outcomes: ['502_bad_gateway', '502_bad_gateway', '502_bad_gateway', '502_bad_gateway'],
      failureReason: 'Exhausted 4 retries: upstream nginx ingress returned HTTP 502 Bad Gateway.',
      payload: {
        id: 'evt_stripe_9101',
        provider: 'stripe',
        tenant_id: 'org-acme',
        type: 'invoice.payment_failed',
        data: {
          invoice_number: 'INV-ACM-2026-114',
          amount_due_cents: 381370,
          currency: 'usd',
          attempt_count: 4,
        },
      },
    }),
    buildSeedEvent({
      id: 'dlq_slk_9102',
      orgId: 'org-acme',
      provider: 'slack',
      eventType: 'incident.sla_breach_alert',
      endpointUrl: 'https://hooks.slack.com/services/T04ACM/B09OPS/orbital-sla',
      signingSecret: acmeSecret,
      startUnix: 1795780420,
      outcomes: ['429_rate_limited', '429_rate_limited', '429_rate_limited'],
      failureReason: 'Slack workspace burst limit triggered HTTP 429 Rate Limited across 3 backoff windows.',
      payload: {
        id: 'evt_slack_9102',
        provider: 'slack',
        tenant_id: 'org-acme',
        channel: '#sre-critical-alerts',
        severity: 'P1',
        summary: 'API p99 latency crossed 42ms threshold in eu-west-2',
      },
    }),
    buildSeedEvent({
      id: 'dlq_ghb_9103',
      orgId: 'org-acme',
      provider: 'github',
      eventType: 'deployment_status.production',
      endpointUrl: 'https://api.github.com/repos/acme-fintech/ledger-core/dispatches',
      signingSecret: acmeSecret,
      startUnix: 1795780800,
      outcomes: ['timeout', 'timeout', 'timeout'],
      failureReason: 'Connection timed out after 5,000ms SLA budget across 3 exponential backoff attempts.',
      payload: {
        id: 'evt_github_9103',
        provider: 'github',
        tenant_id: 'org-acme',
        repository: 'acme-fintech/ledger-core',
        commit_sha: '9f4a21c8e7b3',
        environment: 'production-eu-west-2',
        state: 'success',
      },
    }),
    buildSeedEvent({
      id: 'dlq_str_9104',
      orgId: 'org-acme',
      provider: 'stripe',
      eventType: 'customer.subscription.prorated',
      endpointUrl: 'https://hooks.acmefintech.co.uk/v2/stripe-billing',
      signingSecret: acmeSecret,
      startUnix: 1795781100,
      outcomes: ['200_ok'],
      failureReason: null,
      payload: {
        id: 'evt_stripe_9104',
        provider: 'stripe',
        tenant_id: 'org-acme',
        seats_before: 18,
        seats_after: 24,
        net_proration_cents: 16520,
      },
    }),
    buildSeedEvent({
      id: 'dlq_ghb_9105',
      orgId: 'org-acme',
      provider: 'github',
      eventType: 'workflow_run.completed',
      endpointUrl: 'https://hooks.acmefintech.co.uk/v2/github-ci',
      signingSecret: acmeSecret,
      startUnix: 1795781450,
      outcomes: ['429_rate_limited', '200_ok'],
      failureReason: null,
      payload: {
        id: 'evt_github_9105',
        provider: 'github',
        tenant_id: 'org-acme',
        workflow: 'dotnet-10-integration-gate',
        conclusion: 'success',
        duration_sec: 44,
      },
    }),
    buildSeedEvent({
      id: 'dlq_str_9201',
      orgId: 'org-nordic',
      provider: 'stripe',
      eventType: 'invoice.finalized',
      endpointUrl: 'https://ingress.nordichealth.se/webhooks/stripe',
      signingSecret: nordicSecret,
      startUnix: 1795780200,
      outcomes: ['502_bad_gateway', '502_bad_gateway', '502_bad_gateway'],
      failureReason: 'Stockholm FHIR proxy returned HTTP 502 Bad Gateway during maintenance window.',
      payload: {
        id: 'evt_stripe_9201',
        provider: 'stripe',
        tenant_id: 'org-nordic',
        invoice_number: 'INV-NHO-2026-089',
        eu_vat_percent: 25,
      },
    }),
    buildSeedEvent({
      id: 'dlq_slk_9202',
      orgId: 'org-nordic',
      provider: 'slack',
      eventType: 'audit.ledger_verified',
      endpointUrl: 'https://hooks.slack.com/services/T09NHO/B01SEC/compliance',
      signingSecret: nordicSecret,
      startUnix: 1795780900,
      outcomes: ['200_ok'],
      failureReason: null,
      payload: {
        id: 'evt_slack_9202',
        provider: 'slack',
        tenant_id: 'org-nordic',
        sha256_chain_valid: true,
        entries_checked: 142,
      },
    }),
    buildSeedEvent({
      id: 'dlq_ghb_9301',
      orgId: 'org-pacific',
      provider: 'github',
      eventType: 'release.published',
      endpointUrl: 'https://erp.pacificretail.sg/api/webhooks/github-deploy',
      signingSecret: pacificSecret,
      startUnix: 1795780600,
      outcomes: ['timeout', 'timeout', 'timeout'],
      failureReason: 'Singapore POS cluster ingress timed out (5,000ms) during flash-sale peak.',
      payload: {
        id: 'evt_github_9301',
        provider: 'github',
        tenant_id: 'org-pacific',
        tag: 'v3.0.0-pos-sync',
        stores_targeted: 712,
      },
    }),
    buildSeedEvent({
      id: 'dlq_slk_9302',
      orgId: 'org-pacific',
      provider: 'slack',
      eventType: 'pos.voucher_guard_alert',
      endpointUrl: 'https://hooks.slack.com/services/T11PRG/B04POS/alerts',
      signingSecret: pacificSecret,
      startUnix: 1795781000,
      outcomes: ['429_rate_limited', '429_rate_limited', '429_rate_limited'],
      failureReason: 'Slack incoming webhook rate limited (429) during 5,000 RPS spike drill.',
      payload: {
        id: 'evt_slack_9302',
        provider: 'slack',
        tenant_id: 'org-pacific',
        blocked_double_spends: 19,
        redis_lock_p99_ms: 4.2,
      },
    }),
  ];
}

export function verifyDlqEventSignature(
  event: WebhookDlqEvent,
  overridePayloadJson?: string
): WebhookVerificationResult {
  return verifyWebhookSignature({
    secret: event.signingSecret,
    payloadString: overridePayloadJson ?? event.payloadJson,
    signatureHeader: event.signatureHeader,
    nowUnix: event.signatureTimestampUnix + 5,
    toleranceSeconds: 300,
  });
}

export function replayDlqEvent(
  event: WebhookDlqEvent,
  params: {
    role: RbacRole;
    actorTenantId: string;
    nowUnix?: number;
  }
): DlqReplaySingleResult {
  const policy = evaluatePolicy({
    role: params.role,
    capability: 'webhook:dlq_replay',
    actorTenantId: params.actorTenantId,
    resourceTenantId: event.orgId,
  });

  if (!policy.allowed) {
    return {
      ok: false,
      httpStatus: 403,
      policy,
      event,
      newSignatureHeader: null,
    };
  }

  const nowUnix = params.nowUnix ?? Math.floor(Date.now() / 1000);
  const signed = signWebhookPayloadSync(event.signingSecret, event.payloadJson, nowUnix);
  const timestampIso = new Date(nowUnix * 1000).toISOString();
  const nextAttemptNumber = event.attempts.length + 1;

  const replayAttempt: DlqAttemptTrace = {
    attempt: nextAttemptNumber,
    timestampIso,
    outcome: '200_ok',
    httpStatus: 200,
    statusLabel: '200 OK',
    latencyMs: 36,
    backoffDelayMs: 0,
    signatureHeader: signed.header,
    responseSnippet: JSON.stringify({
      received: true,
      replayed: true,
      attempt: nextAttemptNumber,
      verified_hmac: true,
    }),
  };

  const updated: WebhookDlqEvent = {
    ...event,
    queueStatus: 'replayed',
    latestOutcome: '200_ok',
    httpStatus: 200,
    statusLabel: '200 OK',
    signatureHeader: signed.header,
    signatureTimestampUnix: nowUnix,
    signatureVerified: true,
    lastAttemptAtIso: timestampIso,
    failureReason: null,
    attempts: [...event.attempts, replayAttempt],
  };

  return {
    ok: true,
    httpStatus: 200,
    policy,
    event: updated,
    newSignatureHeader: signed.header,
  };
}

export function replayAllDlqEvents(
  events: readonly WebhookDlqEvent[],
  params: {
    orgId: string;
    role: RbacRole;
    nowUnix?: number;
  }
): DlqReplayBatchResult {
  const policy = evaluatePolicy({
    role: params.role,
    capability: 'webhook:dlq_replay',
    actorTenantId: params.orgId,
    resourceTenantId: params.orgId,
  });

  if (!policy.allowed) {
    return {
      ok: false,
      httpStatus: 403,
      policy,
      replayedIds: [],
      replayedCount: 0,
      events: [...events],
    };
  }

  const baseUnix = params.nowUnix ?? Math.floor(Date.now() / 1000);
  const replayedIds: string[] = [];
  let offset = 0;

  const updatedEvents = events.map((ev) => {
    if (ev.orgId !== params.orgId || ev.queueStatus !== 'dlq') {
      return ev;
    }
    const res = replayDlqEvent(ev, {
      role: params.role,
      actorTenantId: params.orgId,
      nowUnix: baseUnix + offset,
    });
    offset += 1;
    if (res.ok) {
      replayedIds.push(ev.id);
      return res.event;
    }
    return ev;
  });

  return {
    ok: true,
    httpStatus: 200,
    policy,
    replayedIds,
    replayedCount: replayedIds.length,
    events: updatedEvents,
  };
}

export function summarizeDlqMetrics(
  events: readonly WebhookDlqEvent[],
  orgId: string
): DlqSummaryMetrics {
  const scoped = events.filter((e) => e.orgId === orgId);
  const byProvider: Record<WebhookProvider, number> = {
    stripe: 0,
    slack: 0,
    github: 0,
  };
  let deliveredCount = 0;
  let dlqCount = 0;
  let replayedCount = 0;
  let latencySum = 0;

  for (const ev of scoped) {
    byProvider[ev.provider] += 1;
    if (ev.queueStatus === 'dlq') dlqCount += 1;
    else if (ev.queueStatus === 'replayed') replayedCount += 1;
    else deliveredCount += 1;
    const latest = ev.attempts[ev.attempts.length - 1];
    latencySum += latest ? latest.latencyMs : 0;
  }

  const total = scoped.length;
  return {
    total,
    deliveredCount,
    dlqCount,
    replayedCount,
    failedRatePercent: total > 0 ? Math.round((dlqCount / total) * 1000) / 10 : 0,
    avgLatencyMs: total > 0 ? Math.round(latencySum / total) : 0,
    byProvider,
  };
}

export function filterDlqEvents(
  events: readonly WebhookDlqEvent[],
  filters: DlqFilterOptions
): WebhookDlqEvent[] {
  const q = (filters.search ?? '').trim().toLowerCase();
  return events.filter((ev) => {
    if (ev.orgId !== filters.orgId) return false;
    if (filters.provider && filters.provider !== 'all' && ev.provider !== filters.provider) {
      return false;
    }
    if (
      filters.queueStatus &&
      filters.queueStatus !== 'all' &&
      ev.queueStatus !== filters.queueStatus
    ) {
      return false;
    }
    if (filters.outcome && filters.outcome !== 'all' && ev.latestOutcome !== filters.outcome) {
      return false;
    }
    if (q) {
      const hay = `${ev.id} ${ev.provider} ${ev.eventType} ${ev.statusLabel} ${ev.endpointUrl} ${ev.payloadJson}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
