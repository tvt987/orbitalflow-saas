/**
 * Webhook Crypto Signer (HMAC-SHA256), Scoped API Key Lifecycle,
 * Delivery Debugger & Exponential Backoff with Jitter Scheduler.
 */

import {
  hmacSha256Hex,
  hmacSha256HexSync,
  randomBase62,
  sha256HexSync,
  timingSafeEqualHex,
} from './cryptoUtil';

export type ApiKeyEnvironment = 'live' | 'test';
export type ApiKeyScope = 'issues:read' | 'issues:write' | 'billing:read' | 'webhooks:write' | 'audit:read';
export type ApiKeyStatus = 'active' | 'rotated' | 'revoked';

export interface ScopedApiKeyRecord {
  id: string;
  orgId: string;
  name: string;
  environment: ApiKeyEnvironment;
  prefix: string;
  keyHash: string;
  scopes: ApiKeyScope[];
  status: ApiKeyStatus;
  createdBy: string;
  createdAtIso: string;
  lastUsedAtIso: string | null;
  revokedAtIso?: string;
}

export interface GeneratedApiKeyResult {
  record: ScopedApiKeyRecord;
  plaintextSecret: string;
}

export type WebhookScenario = '200_ok' | '500_timeout' | '429_rate_limit';
export type JitterMode = 'full' | 'equal' | 'none';

export interface RetryScheduleStep {
  attempt: number;
  baseExponentialMs: number;
  jitteredDelayMs: number;
  cumulativeDelaySec: number;
  scheduledAtIso: string;
}

export interface WebhookVerificationResult {
  valid: boolean;
  reason: 'VERIFIED' | 'MALFORMED_HEADER' | 'TIMESTAMP_OUT_OF_TOLERANCE' | 'SIGNATURE_MISMATCH';
  timestamp: number | null;
  computedSignature: string | null;
}

export interface WebhookAttemptLog {
  attemptNumber: number;
  timestampIso: string;
  httpStatus: number;
  latencyMs: number;
  signatureHeader: string;
  responseBody: string;
  retryAfterSec?: number;
}

export interface WebhookDeliveryRecord {
  id: string;
  orgId: string;
  eventType: string;
  endpointUrl: string;
  payloadJson: string;
  signingSecret: string;
  scenario: WebhookScenario;
  status: 'delivered' | 'retrying' | 'failed';
  httpStatus: number;
  signatureHeader: string;
  createdAtIso: string;
  attempts: WebhookAttemptLog[];
  retrySchedule: RetryScheduleStep[];
}

export async function signWebhookPayload(
  secret: string,
  payloadString: string,
  timestampUnix: number
): Promise<{ header: string; signature: string; signedContent: string }> {
  const signedContent = `${timestampUnix}.${payloadString}`;
  const signature = await hmacSha256Hex(secret, signedContent);
  return {
    header: `t=${timestampUnix},v1=${signature}`,
    signature,
    signedContent,
  };
}

export function signWebhookPayloadSync(
  secret: string,
  payloadString: string,
  timestampUnix: number
): { header: string; signature: string; signedContent: string } {
  const signedContent = `${timestampUnix}.${payloadString}`;
  const signature = hmacSha256HexSync(secret, signedContent);
  return {
    header: `t=${timestampUnix},v1=${signature}`,
    signature,
    signedContent,
  };
}

export function parseOrbitalSignatureHeader(header: string): { timestamp: number; signature: string } | null {
  const parts = header.split(',').map((p) => p.trim());
  let timestamp: number | null = null;
  let signature: string | null = null;

  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key === 't' && /^\d+$/.test(val)) {
      timestamp = parseInt(val, 10);
    } else if (key === 'v1' && /^[a-fA-F0-9]{64}$/.test(val)) {
      signature = val.toLowerCase();
    }
  }

  if (timestamp === null || signature === null) {
    return null;
  }
  return { timestamp, signature };
}

export function verifyWebhookSignature(params: {
  secret: string;
  payloadString: string;
  signatureHeader: string;
  nowUnix: number;
  toleranceSeconds?: number;
}): WebhookVerificationResult {
  const { secret, payloadString, signatureHeader, nowUnix, toleranceSeconds = 300 } = params;
  const parsed = parseOrbitalSignatureHeader(signatureHeader);
  if (!parsed) {
    return {
      valid: false,
      reason: 'MALFORMED_HEADER',
      timestamp: null,
      computedSignature: null,
    };
  }

  if (Math.abs(nowUnix - parsed.timestamp) > toleranceSeconds) {
    return {
      valid: false,
      reason: 'TIMESTAMP_OUT_OF_TOLERANCE',
      timestamp: parsed.timestamp,
      computedSignature: null,
    };
  }

  const { signature: expected } = signWebhookPayloadSync(secret, payloadString, parsed.timestamp);
  if (!timingSafeEqualHex(expected, parsed.signature)) {
    return {
      valid: false,
      reason: 'SIGNATURE_MISMATCH',
      timestamp: parsed.timestamp,
      computedSignature: expected,
    };
  }

  return {
    valid: true,
    reason: 'VERIFIED',
    timestamp: parsed.timestamp,
    computedSignature: expected,
  };
}

export function generateScopedApiKey(params: {
  orgId: string;
  name: string;
  environment: ApiKeyEnvironment;
  scopes: ApiKeyScope[];
  createdBy: string;
  createdAtIso?: string;
  seed?: number;
}): GeneratedApiKeyResult {
  const token = randomBase62(32, params.seed);
  const envPrefix = params.environment === 'live' ? 'orb_live_' : 'orb_test_';
  const plaintextSecret = `${envPrefix}${token}`;
  const prefix = `${plaintextSecret.slice(0, 15)}••••${plaintextSecret.slice(-4)}`;
  const keyHash = sha256HexSync(plaintextSecret);
  const id = `key_${randomBase62(10, params.seed !== undefined ? params.seed + 7 : undefined)}`;

  const record: ScopedApiKeyRecord = {
    id,
    orgId: params.orgId,
    name: params.name.trim() || 'Untitled Integration Key',
    environment: params.environment,
    prefix,
    keyHash,
    scopes: params.scopes.length > 0 ? [...new Set(params.scopes)] : ['issues:read'],
    status: 'active',
    createdBy: params.createdBy,
    createdAtIso: params.createdAtIso ?? new Date().toISOString(),
    lastUsedAtIso: null,
  };

  return { record, plaintextSecret };
}

export function rotateApiKey(
  existing: ScopedApiKeyRecord,
  actor: string,
  nowIso = new Date().toISOString(),
  seed?: number
): { retiredRecord: ScopedApiKeyRecord; replacement: GeneratedApiKeyResult } {
  const retiredRecord: ScopedApiKeyRecord = {
    ...existing,
    status: 'rotated',
    revokedAtIso: nowIso,
  };

  const replacement = generateScopedApiKey({
    orgId: existing.orgId,
    name: `${existing.name} (Rotated)`,
    environment: existing.environment,
    scopes: existing.scopes,
    createdBy: actor,
    createdAtIso: nowIso,
    seed,
  });

  return { retiredRecord, replacement };
}

export function revokeApiKey(
  existing: ScopedApiKeyRecord,
  nowIso = new Date().toISOString()
): ScopedApiKeyRecord {
  return {
    ...existing,
    status: 'revoked',
    revokedAtIso: nowIso,
  };
}

/**
 * Deterministic / seedable Exponential Backoff with Jitter (AWS Architecture standard).
 */
export function computeBackoffSchedule(params: {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterMode?: JitterMode;
  startEpochMs?: number;
  seed?: number;
}): RetryScheduleStep[] {
  const maxAttempts = Math.max(1, Math.min(10, params.maxAttempts ?? 5));
  const baseDelayMs = Math.max(100, params.baseDelayMs ?? 1000);
  const maxDelayMs = Math.max(baseDelayMs, params.maxDelayMs ?? 60_000);
  const jitterMode: JitterMode = params.jitterMode ?? 'equal';
  const startEpochMs = params.startEpochMs ?? Date.UTC(2026, 10, 27, 12, 0, 0);

  let rngState = ((params.seed ?? 4219) | 0) || 1337;
  const nextRand = (): number => {
    rngState ^= rngState << 13;
    rngState ^= rngState >>> 17;
    rngState ^= rngState << 5;
    return (rngState >>> 0) / 0xffffffff;
  };

  const steps: RetryScheduleStep[] = [];
  let cumulativeMs = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const expCap = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt - 1));
    let delayMs = expCap;

    if (jitterMode === 'full') {
      delayMs = Math.max(100, Math.round(nextRand() * expCap));
    } else if (jitterMode === 'equal') {
      const half = expCap / 2;
      delayMs = Math.round(half + nextRand() * half);
    }

    cumulativeMs += delayMs;
    steps.push({
      attempt,
      baseExponentialMs: expCap,
      jitteredDelayMs: delayMs,
      cumulativeDelaySec: Number((cumulativeMs / 1000).toFixed(2)),
      scheduledAtIso: new Date(startEpochMs + cumulativeMs).toISOString(),
    });
  }

  return steps;
}

function scenarioResponseMeta(scenario: WebhookScenario): {
  httpStatus: number;
  latencyMs: number;
  responseBody: string;
  retryAfterSec?: number;
} {
  if (scenario === '200_ok') {
    return {
      httpStatus: 200,
      latencyMs: 42,
      responseBody: JSON.stringify({ received: true, idempotent: true, processedInMs: 11 }),
    };
  }
  if (scenario === '429_rate_limit') {
    return {
      httpStatus: 429,
      latencyMs: 68,
      responseBody: JSON.stringify({ error: 'rate_limit_exceeded', message: 'Burst quota exceeded. Respect Retry-After.' }),
      retryAfterSec: 4,
    };
  }
  return {
    httpStatus: 500,
    latencyMs: 5012,
    responseBody: JSON.stringify({ error: 'upstream_timeout', message: 'Gateway timed out waiting for downstream consumer.' }),
  };
}

export async function simulateWebhookDelivery(params: {
  id: string;
  orgId: string;
  eventType: string;
  endpointUrl: string;
  payloadJson: string;
  signingSecret: string;
  scenario: WebhookScenario;
  timestampUnix: number;
  seed?: number;
}): Promise<WebhookDeliveryRecord> {
  const { header } = await signWebhookPayload(
    params.signingSecret,
    params.payloadJson,
    params.timestampUnix
  );
  const meta = scenarioResponseMeta(params.scenario);
  const createdAtIso = new Date(params.timestampUnix * 1000).toISOString();

  const retrySchedule =
    params.scenario === '200_ok'
      ? []
      : computeBackoffSchedule({
          maxAttempts: 5,
          baseDelayMs: params.scenario === '429_rate_limit' ? 4000 : 1500,
          maxDelayMs: 60_000,
          jitterMode: 'equal',
          startEpochMs: params.timestampUnix * 1000,
          seed: params.seed ?? params.timestampUnix,
        });

  return {
    id: params.id,
    orgId: params.orgId,
    eventType: params.eventType,
    endpointUrl: params.endpointUrl,
    payloadJson: params.payloadJson,
    signingSecret: params.signingSecret,
    scenario: params.scenario,
    status: params.scenario === '200_ok' ? 'delivered' : 'retrying',
    httpStatus: meta.httpStatus,
    signatureHeader: header,
    createdAtIso,
    attempts: [
      {
        attemptNumber: 1,
        timestampIso: createdAtIso,
        httpStatus: meta.httpStatus,
        latencyMs: meta.latencyMs,
        signatureHeader: header,
        responseBody: meta.responseBody,
        retryAfterSec: meta.retryAfterSec,
      },
    ],
    retrySchedule,
  };
}

export async function replayWebhookDelivery(
  record: WebhookDeliveryRecord,
  overrideScenario: WebhookScenario,
  nowUnix: number
): Promise<WebhookDeliveryRecord> {
  const { header } = await signWebhookPayload(
    record.signingSecret,
    record.payloadJson,
    nowUnix
  );
  const meta = scenarioResponseMeta(overrideScenario);
  const attemptNumber = record.attempts.length + 1;
  const timestampIso = new Date(nowUnix * 1000).toISOString();

  const nextAttempt: WebhookAttemptLog = {
    attemptNumber,
    timestampIso,
    httpStatus: meta.httpStatus,
    latencyMs: meta.latencyMs,
    signatureHeader: header,
    responseBody: meta.responseBody,
    retryAfterSec: meta.retryAfterSec,
  };

  const retrySchedule =
    overrideScenario === '200_ok'
      ? []
      : computeBackoffSchedule({
          maxAttempts: 5,
          baseDelayMs: overrideScenario === '429_rate_limit' ? 4000 : 1500,
          maxDelayMs: 60_000,
          jitterMode: 'equal',
          startEpochMs: nowUnix * 1000,
          seed: nowUnix + attemptNumber,
        });

  return {
    ...record,
    scenario: overrideScenario,
    status: overrideScenario === '200_ok' ? 'delivered' : 'retrying',
    httpStatus: meta.httpStatus,
    signatureHeader: header,
    attempts: [...record.attempts, nextAttempt],
    retrySchedule,
  };
}
