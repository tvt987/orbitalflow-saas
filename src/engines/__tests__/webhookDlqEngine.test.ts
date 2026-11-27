import { describe, expect, it } from 'vitest';
import {
  buildInitialDlqEvents,
  filterDlqEvents,
  replayAllDlqEvents,
  replayDlqEvent,
  summarizeDlqMetrics,
  verifyDlqEventSignature,
} from '../webhookDlqEngine';

describe('webhookDlqEngine', () => {
  it('seeds realistic Stripe, Slack, and GitHub deliveries spanning 200 OK, 502, 429, and TIMEOUT', () => {
    const events = buildInitialDlqEvents();
    const acme = events.filter((e) => e.orgId === 'org-acme');

    expect(acme.length).toBeGreaterThanOrEqual(5);
    expect(new Set(acme.map((e) => e.provider))).toEqual(new Set(['stripe', 'slack', 'github']));
    expect(acme.some((e) => e.latestOutcome === '200_ok')).toBe(true);
    expect(acme.some((e) => e.latestOutcome === '502_bad_gateway')).toBe(true);
    expect(acme.some((e) => e.latestOutcome === '429_rate_limited')).toBe(true);
    expect(acme.some((e) => e.latestOutcome === 'timeout')).toBe(true);
  });

  it('verifies every seeded webhook event with valid RFC 2104 HMAC-SHA256 signatures', () => {
    const events = buildInitialDlqEvents();
    for (const ev of events) {
      const check = verifyDlqEventSignature(ev);
      expect(check.valid).toBe(true);
      expect(check.reason).toBe('VERIFIED');
      expect(ev.signatureHeader).toMatch(/^t=\d+,v1=[a-f0-9]{64}$/);
    }
  });

  it('detects 1-byte JSON payload tampering via constant-time HMAC-SHA256 verification', () => {
    const ev = buildInitialDlqEvents()[0];
    const tampered = verifyDlqEventSignature(ev, `${ev.payloadJson} `);
    expect(tampered.valid).toBe(false);
    expect(tampered.reason).toBe('SIGNATURE_MISMATCH');
  });

  it('records exponential backoff intervals (0, 1s, 2s, 4s) on multi-attempt DLQ traces', () => {
    const stripe502 = buildInitialDlqEvents().find((e) => e.id === 'dlq_str_9101')!;
    expect(stripe502.attempts).toHaveLength(4);
    expect(stripe502.attempts.map((a) => a.backoffDelayMs)).toEqual([0, 1000, 2000, 4000]);
  });

  it('allows Owner to replay a failed DLQ event with a fresh verified HMAC-SHA256 signature', () => {
    const target = buildInitialDlqEvents().find((e) => e.id === 'dlq_str_9101')!;
    const beforeAttempts = target.attempts.length;

    const result = replayDlqEvent(target, {
      role: 'Owner',
      actorTenantId: 'org-acme',
      nowUnix: 1795790000,
    });

    expect(result.ok).toBe(true);
    expect(result.httpStatus).toBe(200);
    expect(result.event.queueStatus).toBe('replayed');
    expect(result.event.httpStatus).toBe(200);
    expect(result.event.statusLabel).toBe('200 OK');
    expect(result.event.attempts).toHaveLength(beforeAttempts + 1);
    expect(result.newSignatureHeader).not.toBe(target.signatureHeader);
    expect(verifyDlqEventSignature(result.event).valid).toBe(true);
  });

  it('allows Admin to replay a TIMEOUT GitHub DLQ event to 200 OK', () => {
    const target = buildInitialDlqEvents().find((e) => e.id === 'dlq_ghb_9103')!;
    expect(target.httpStatus).toBeNull();
    expect(target.statusLabel).toBe('TIMEOUT');

    const result = replayDlqEvent(target, {
      role: 'Admin',
      actorTenantId: 'org-acme',
      nowUnix: 1795790100,
    });

    expect(result.ok).toBe(true);
    expect(result.event.queueStatus).toBe('replayed');
    expect(result.event.httpStatus).toBe(200);
    expect(result.event.failureReason).toBeNull();
  });

  it('blocks Billing Viewer (Viewer) with HTTP 403 Forbidden without mutating event', () => {
    const target = buildInitialDlqEvents().find((e) => e.id === 'dlq_str_9101')!;
    const result = replayDlqEvent(target, {
      role: 'Viewer',
      actorTenantId: 'org-acme',
      nowUnix: 1795790200,
    });

    expect(result.ok).toBe(false);
    expect(result.httpStatus).toBe(403);
    expect(result.policy.reasonCode).toBe('INSUFFICIENT_ROLE');
    expect(result.event.queueStatus).toBe('dlq');
    expect(result.event.attempts).toHaveLength(target.attempts.length);
  });

  it('blocks Engineer (Member) with HTTP 403 Forbidden because DLQ replay requires Owner/Admin', () => {
    const target = buildInitialDlqEvents().find((e) => e.id === 'dlq_slk_9102')!;
    const result = replayDlqEvent(target, {
      role: 'Member',
      actorTenantId: 'org-acme',
      nowUnix: 1795790300,
    });

    expect(result.ok).toBe(false);
    expect(result.httpStatus).toBe(403);
    expect(result.policy.requiredRoles).toEqual(['Admin', 'Owner']);
  });

  it('blocks cross-tenant DLQ replay even when role is Owner', () => {
    const acmeEvent = buildInitialDlqEvents().find((e) => e.id === 'dlq_str_9101')!;
    const result = replayDlqEvent(acmeEvent, {
      role: 'Owner',
      actorTenantId: 'org-nordic',
      nowUnix: 1795790400,
    });

    expect(result.ok).toBe(false);
    expect(result.httpStatus).toBe(403);
    expect(result.policy.reasonCode).toBe('TENANT_MISMATCH');
  });

  it('replays all DLQ items for the active tenant atomically without touching other tenants', () => {
    const initial = buildInitialDlqEvents();
    const acmeDlqBefore = initial.filter((e) => e.orgId === 'org-acme' && e.queueStatus === 'dlq');
    const nordicDlqBefore = initial.filter((e) => e.orgId === 'org-nordic' && e.queueStatus === 'dlq');

    const batch = replayAllDlqEvents(initial, {
      orgId: 'org-acme',
      role: 'Owner',
      nowUnix: 1795790500,
    });

    expect(batch.ok).toBe(true);
    expect(batch.httpStatus).toBe(200);
    expect(batch.replayedCount).toBe(acmeDlqBefore.length);
    expect(batch.events.filter((e) => e.orgId === 'org-acme' && e.queueStatus === 'dlq')).toHaveLength(0);
    // Other tenants stay untouched
    expect(batch.events.filter((e) => e.orgId === 'org-nordic' && e.queueStatus === 'dlq')).toHaveLength(
      nordicDlqBefore.length
    );
  });

  it('denies batch Replay All DLQ for Viewer and Member roles with HTTP 403', () => {
    const initial = buildInitialDlqEvents();
    const viewerAttempt = replayAllDlqEvents(initial, { orgId: 'org-acme', role: 'Viewer' });
    const engineerAttempt = replayAllDlqEvents(initial, { orgId: 'org-acme', role: 'Member' });

    expect(viewerAttempt.ok).toBe(false);
    expect(viewerAttempt.httpStatus).toBe(403);
    expect(viewerAttempt.replayedCount).toBe(0);
    expect(engineerAttempt.ok).toBe(false);
    expect(engineerAttempt.httpStatus).toBe(403);
  });

  it('summarizes tenant DLQ metrics and filters cleanly by provider, queue status, and search query', () => {
    const initial = buildInitialDlqEvents();
    const metrics = summarizeDlqMetrics(initial, 'org-acme');
    expect(metrics.total).toBe(5);
    expect(metrics.dlqCount).toBe(3);
    expect(metrics.deliveredCount).toBe(2);
    expect(metrics.replayedCount).toBe(0);
    expect(metrics.byProvider).toEqual({ stripe: 2, slack: 1, github: 2 });

    const onlyStripeDlq = filterDlqEvents(initial, {
      orgId: 'org-acme',
      provider: 'stripe',
      queueStatus: 'dlq',
    });
    expect(onlyStripeDlq).toHaveLength(1);
    expect(onlyStripeDlq[0].id).toBe('dlq_str_9101');

    const bySearch = filterDlqEvents(initial, {
      orgId: 'org-acme',
      search: 'deployment_status',
    });
    expect(bySearch).toHaveLength(1);
    expect(bySearch[0].id).toBe('dlq_ghb_9103');
  });
});
