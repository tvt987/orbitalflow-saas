import { describe, expect, it } from 'vitest';
import { hmacSha256Hex, hmacSha256HexSync, sha256Hex, sha256HexSync } from '../cryptoUtil';
import {
  computeBackoffSchedule,
  generateScopedApiKey,
  parseOrbitalSignatureHeader,
  replayWebhookDelivery,
  revokeApiKey,
  rotateApiKey,
  signWebhookPayload,
  signWebhookPayloadSync,
  simulateWebhookDelivery,
  verifyWebhookSignature,
} from '../webhookCryptoEngine';

describe('webhookCryptoEngine & cryptoUtil', () => {
  it('matches official NIST FIPS 180-4 SHA-256 test vector in both sync and async Web Crypto', async () => {
    const expected = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    expect(sha256HexSync('abc')).toBe(expected);
    expect(await sha256Hex('abc')).toBe(expected);
  });

  it('matches official RFC 4231 HMAC-SHA256 Test Case 2 (Jefe) in sync and async', async () => {
    const expected = '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843';
    const sync = hmacSha256HexSync('Jefe', 'what do ya want for nothing?');
    const asyncSig = await hmacSha256Hex('Jefe', 'what do ya want for nothing?');
    expect(sync).toBe(expected);
    expect(asyncSig).toBe(expected);
  });

  it('signs webhook payloads identically across Web Crypto async and sync paths', async () => {
    const payload = JSON.stringify({ event: 'invoice.paid', amountCents: 112050 });
    const secret = 'whsec_orbital_test_secret_987';
    const ts = 1795780000;

    const asyncSigned = await signWebhookPayload(secret, payload, ts);
    const syncSigned = signWebhookPayloadSync(secret, payload, ts);

    expect(asyncSigned.header).toBe(syncSigned.header);
    expect(asyncSigned.header).toMatch(/^t=1795780000,v1=[a-f0-9]{64}$/);
  });

  it('verifies authentic webhook signatures within replay tolerance window', async () => {
    const payload = '{"id":"evt_1","type":"usage.threshold"}';
    const secret = 'whsec_prod_acme_123';
    const ts = 1795780000;
    const { header } = await signWebhookPayload(secret, payload, ts);

    const verified = verifyWebhookSignature({
      secret,
      payloadString: payload,
      signatureHeader: header,
      nowUnix: ts + 120,
      toleranceSeconds: 300,
    });
    expect(verified.valid).toBe(true);
    expect(verified.reason).toBe('VERIFIED');
    expect(verified.timestamp).toBe(ts);
  });

  it('rejects tampered webhook payloads and mismatched signing secrets', async () => {
    const secret = 'whsec_prod_acme_123';
    const ts = 1795780000;
    const { header } = await signWebhookPayload(secret, '{"amount":100}', ts);

    const tamperedPayload = verifyWebhookSignature({
      secret,
      payloadString: '{"amount":999}',
      signatureHeader: header,
      nowUnix: ts + 5,
    });
    expect(tamperedPayload.valid).toBe(false);
    expect(tamperedPayload.reason).toBe('SIGNATURE_MISMATCH');

    const wrongSecret = verifyWebhookSignature({
      secret: 'whsec_wrong',
      payloadString: '{"amount":100}',
      signatureHeader: header,
      nowUnix: ts + 5,
    });
    expect(wrongSecret.valid).toBe(false);
    expect(wrongSecret.reason).toBe('SIGNATURE_MISMATCH');
  });

  it('rejects expired timestamps outside replay protection tolerance', async () => {
    const secret = 'whsec_prod_acme_123';
    const ts = 1795780000;
    const { header } = await signWebhookPayload(secret, '{}', ts);

    const stale = verifyWebhookSignature({
      secret,
      payloadString: '{}',
      signatureHeader: header,
      nowUnix: ts + 600,
      toleranceSeconds: 300,
    });
    expect(stale.valid).toBe(false);
    expect(stale.reason).toBe('TIMESTAMP_OUT_OF_TOLERANCE');
  });

  it('rejects malformed X-Orbital-Signature headers', () => {
    expect(parseOrbitalSignatureHeader('invalid-header')).toBeNull();
    const res = verifyWebhookSignature({
      secret: 'whsec_1',
      payloadString: '{}',
      signatureHeader: 't=notanumber,v1=short',
      nowUnix: 1795780000,
    });
    expect(res.valid).toBe(false);
    expect(res.reason).toBe('MALFORMED_HEADER');
  });

  it('generates scoped live and test API keys with SHA-256 fingerprint', () => {
    const live = generateScopedApiKey({
      orgId: 'org-acme',
      name: 'Production Metering Worker',
      environment: 'live',
      scopes: ['billing:read', 'webhooks:write'],
      createdBy: 'tinh@orbitalflow.dev',
      seed: 101,
    });
    expect(live.plaintextSecret.startsWith('orb_live_')).toBe(true);
    expect(live.plaintextSecret.length).toBe('orb_live_'.length + 32);
    expect(live.record.keyHash).toBe(sha256HexSync(live.plaintextSecret));
    expect(live.record.prefix).toContain('••••');
    expect(live.record.status).toBe('active');

    const testKey = generateScopedApiKey({
      orgId: 'org-acme',
      name: 'CI Sandbox',
      environment: 'test',
      scopes: ['issues:read'],
      createdBy: 'ci@acme.io',
      seed: 202,
    });
    expect(testKey.plaintextSecret.startsWith('orb_test_')).toBe(true);
  });

  it('rotates an active API key retiring the old record and preserving scopes', () => {
    const original = generateScopedApiKey({
      orgId: 'org-nordic',
      name: 'HL7 Bridge',
      environment: 'live',
      scopes: ['issues:read', 'audit:read'],
      createdBy: 'owner@nordic.health',
      seed: 303,
    });
    const { retiredRecord, replacement } = rotateApiKey(
      original.record,
      'admin@nordic.health',
      '2026-11-27T12:00:00.000Z',
      404
    );

    expect(retiredRecord.status).toBe('rotated');
    expect(retiredRecord.revokedAtIso).toBe('2026-11-27T12:00:00.000Z');
    expect(replacement.record.status).toBe('active');
    expect(replacement.record.scopes).toEqual(original.record.scopes);
    expect(replacement.record.keyHash).not.toBe(original.record.keyHash);
  });

  it('revokes an API key cleanly with timestamp', () => {
    const key = generateScopedApiKey({
      orgId: 'org-pacific',
      name: 'POS Sync',
      environment: 'live',
      scopes: ['billing:read'],
      createdBy: 'ops@pacific.retail',
      seed: 505,
    });
    const revoked = revokeApiKey(key.record, '2026-11-27T15:00:00.000Z');
    expect(revoked.status).toBe('revoked');
    expect(revoked.revokedAtIso).toBe('2026-11-27T15:00:00.000Z');
  });

  it('computes bounded exponential backoff schedules for none, equal, and full jitter', () => {
    const noJitter = computeBackoffSchedule({
      maxAttempts: 5,
      baseDelayMs: 1000,
      maxDelayMs: 10_000,
      jitterMode: 'none',
    });
    expect(noJitter.map((s) => s.jitteredDelayMs)).toEqual([1000, 2000, 4000, 8000, 10000]);

    const equalJitter = computeBackoffSchedule({
      maxAttempts: 5,
      baseDelayMs: 1000,
      maxDelayMs: 30_000,
      jitterMode: 'equal',
      seed: 777,
    });
    for (const step of equalJitter) {
      expect(step.jitteredDelayMs).toBeGreaterThanOrEqual(step.baseExponentialMs / 2);
      expect(step.jitteredDelayMs).toBeLessThanOrEqual(step.baseExponentialMs);
    }

    const fullJitter = computeBackoffSchedule({
      maxAttempts: 4,
      baseDelayMs: 1000,
      maxDelayMs: 16_000,
      jitterMode: 'full',
      seed: 888,
    });
    for (const step of fullJitter) {
      expect(step.jitteredDelayMs).toBeGreaterThanOrEqual(100);
      expect(step.jitteredDelayMs).toBeLessThanOrEqual(step.baseExponentialMs);
    }
  });

  it('simulates 200 OK, 500 Timeout, and 429 Rate Limit deliveries with retry schedules', async () => {
    const ok = await simulateWebhookDelivery({
      id: 'wh_1',
      orgId: 'org-acme',
      eventType: 'invoice.finalized',
      endpointUrl: 'https://api.acme.example/webhooks',
      payloadJson: '{"ok":true}',
      signingSecret: 'whsec_test',
      scenario: '200_ok',
      timestampUnix: 1795780000,
    });
    expect(ok.status).toBe('delivered');
    expect(ok.httpStatus).toBe(200);
    expect(ok.retrySchedule).toEqual([]);

    const rateLimited = await simulateWebhookDelivery({
      id: 'wh_2',
      orgId: 'org-acme',
      eventType: 'usage.spike',
      endpointUrl: 'https://api.acme.example/webhooks',
      payloadJson: '{"calls":900000}',
      signingSecret: 'whsec_test',
      scenario: '429_rate_limit',
      timestampUnix: 1795780000,
    });
    expect(rateLimited.status).toBe('retrying');
    expect(rateLimited.httpStatus).toBe(429);
    expect(rateLimited.attempts[0].retryAfterSec).toBe(4);
    expect(rateLimited.retrySchedule.length).toBe(5);
  });

  it('replays a failed webhook delivery with fresh HMAC signature and updates status to delivered', async () => {
    const failed = await simulateWebhookDelivery({
      id: 'wh_3',
      orgId: 'org-acme',
      eventType: 'sprint.sla_breach',
      endpointUrl: 'https://hooks.acme.example/events',
      payloadJson: '{"sprint":"S-24"}',
      signingSecret: 'whsec_acme_prod',
      scenario: '500_timeout',
      timestampUnix: 1795780000,
    });
    expect(failed.status).toBe('retrying');
    expect(failed.attempts.length).toBe(1);

    const replayed = await replayWebhookDelivery(failed, '200_ok', 1795780090);
    expect(replayed.status).toBe('delivered');
    expect(replayed.httpStatus).toBe(200);
    expect(replayed.attempts.length).toBe(2);
    expect(replayed.retrySchedule).toEqual([]);
    expect(replayed.signatureHeader).not.toBe(failed.signatureHeader);
    expect(replayed.signatureHeader.startsWith('t=1795780090,v1=')).toBe(true);
  });
});
