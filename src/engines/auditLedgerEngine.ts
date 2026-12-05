/**
 * Immutable Hash-Chained Audit Ledger Engine
 * Links every workspace mutation and RBAC denial via SHA-256 (prevHash -> hash),
 * verifies chain integrity against tampering, persists safely to localStorage,
 * and exports RFC 4180 formula-safe UTF-8 BOM CSV & JSON.
 */

import { sha256HexSync } from './cryptoUtil';
import type { RbacRole } from './rbacEngine';

export const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

export type AuditCategory = 'delivery' | 'billing' | 'security' | 'governance';
export type AuditOutcome = 'allowed' | 'denied';

export interface AuditEntryInput {
  id?: string;
  timestampIso?: string;
  orgId: string;
  orgName: string;
  actor: string;
  role: RbacRole;
  action: string;
  category: AuditCategory;
  target: string;
  outcome: AuditOutcome;
  detail: string;
}

export interface AuditLedgerEntry {
  seq: number;
  id: string;
  timestampIso: string;
  orgId: string;
  orgName: string;
  actor: string;
  role: RbacRole;
  action: string;
  category: AuditCategory;
  target: string;
  outcome: AuditOutcome;
  detail: string;
  prevHash: string;
  hash: string;
}

export interface AuditVerificationReport {
  valid: boolean;
  totalEntries: number;
  brokenAtIndex: number | null;
  reason: string;
}

export interface AuditFilterOptions {
  orgId?: string;
  actor?: string;
  role?: RbacRole | 'all';
  category?: AuditCategory | 'all';
  outcome?: AuditOutcome | 'all';
  search?: string;
}

export function canonicalizeAuditBody(entry: Omit<AuditLedgerEntry, 'hash'>): string {
  return JSON.stringify({
    seq: entry.seq,
    id: entry.id,
    timestampIso: entry.timestampIso,
    orgId: entry.orgId,
    orgName: entry.orgName,
    actor: entry.actor,
    role: entry.role,
    action: entry.action,
    category: entry.category,
    target: entry.target,
    outcome: entry.outcome,
    detail: entry.detail,
    prevHash: entry.prevHash,
  });
}

export function computeEntryHash(entry: Omit<AuditLedgerEntry, 'hash'>): string {
  return sha256HexSync(`${entry.prevHash}|${canonicalizeAuditBody(entry)}`);
}

export interface CanonicalBackendAuditEntryInput {
  seq: number;
  id: string;
  timestampUtc: string;
  tenantId: string;
  actor: string;
  role: string;
  action: string;
  category: string;
  target: string;
  outcome: string;
  detail: string;
  prevHash: string;
}

/**
 * Computes exact cross-runtime canonical SHA-256 audit entry digest matching .NET 10
 * AuditHashChainLedger.ComputeEntryHash bit-for-bit.
 */
export function computeCanonicalAuditEntryHash(input: CanonicalBackendAuditEntryInput): string {
  const canonicalBody = JSON.stringify({
    seq: input.seq,
    id: input.id,
    timestampUtc: input.timestampUtc,
    tenantId: input.tenantId,
    actor: input.actor,
    role: input.role,
    action: input.action,
    category: input.category,
    target: input.target,
    outcome: input.outcome,
    detail: input.detail,
    prevHash: input.prevHash,
  });
  return sha256HexSync(`${input.prevHash}|${canonicalBody}`);
}

export function appendAuditEntry(
  chain: readonly AuditLedgerEntry[],
  input: AuditEntryInput
): AuditLedgerEntry[] {
  const prev = chain.length > 0 ? chain[chain.length - 1] : null;
  const seq = prev ? prev.seq + 1 : 1;
  const prevHash = prev ? prev.hash : GENESIS_HASH;
  const timestampIso = input.timestampIso ?? new Date().toISOString();
  const id = input.id ?? `aud_${String(seq).padStart(5, '0')}`;

  const body: Omit<AuditLedgerEntry, 'hash'> = {
    seq,
    id,
    timestampIso,
    orgId: input.orgId,
    orgName: input.orgName,
    actor: input.actor,
    role: input.role,
    action: input.action,
    category: input.category,
    target: input.target,
    outcome: input.outcome,
    detail: input.detail,
    prevHash,
  };

  const hash = computeEntryHash(body);
  return [...chain, { ...body, hash }];
}

export function buildAuditChain(inputs: readonly AuditEntryInput[]): AuditLedgerEntry[] {
  let chain: AuditLedgerEntry[] = [];
  for (const item of inputs) {
    chain = appendAuditEntry(chain, item);
  }
  return chain;
}

export function verifyAuditChain(chain: readonly AuditLedgerEntry[]): AuditVerificationReport {
  if (chain.length === 0) {
    return {
      valid: true,
      totalEntries: 0,
      brokenAtIndex: null,
      reason: 'Empty ledger verified.',
    };
  }

  for (let i = 0; i < chain.length; i++) {
    const entry = chain[i];
    const expectedPrev = i === 0 ? GENESIS_HASH : chain[i - 1].hash;
    if (entry.prevHash !== expectedPrev) {
      return {
        valid: false,
        totalEntries: chain.length,
        brokenAtIndex: i,
        reason: `Broken prevHash link at seq #${entry.seq} (${entry.id}).`,
      };
    }

    const { hash, ...body } = entry;
    const recomputed = computeEntryHash(body);
    if (hash !== recomputed) {
      return {
        valid: false,
        totalEntries: chain.length,
        brokenAtIndex: i,
        reason: `Tampered payload digest mismatch at seq #${entry.seq} (${entry.id}).`,
      };
    }
  }

  return {
    valid: true,
    totalEntries: chain.length,
    brokenAtIndex: null,
    reason: `All ${chain.length} chained entries verified against SHA-256 hashes.`,
  };
}

export function filterAuditEntries(
  chain: readonly AuditLedgerEntry[],
  filters: AuditFilterOptions
): AuditLedgerEntry[] {
  const query = filters.search?.trim().toLowerCase() ?? '';
  const actorQuery = filters.actor?.trim().toLowerCase() ?? '';

  return chain.filter((e) => {
    if (filters.orgId && filters.orgId !== 'all' && e.orgId !== filters.orgId) return false;
    if (filters.role && filters.role !== 'all' && e.role !== filters.role) return false;
    if (filters.category && filters.category !== 'all' && e.category !== filters.category) return false;
    if (filters.outcome && filters.outcome !== 'all' && e.outcome !== filters.outcome) return false;
    if (actorQuery && !e.actor.toLowerCase().includes(actorQuery)) return false;
    if (query) {
      const hay = `${e.id} ${e.action} ${e.target} ${e.detail} ${e.actor} ${e.orgName} ${e.hash}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

/**
 * Neutralizes Excel / LibreOffice CSV formula injection (=, +, -, @, tab, CR)
 * and conforms strictly to RFC 4180 quoting.
 */
export function sanitizeCsvCell(value: string | number): string {
  const raw = String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function exportAuditCsv(entries: readonly AuditLedgerEntry[]): string {
  const headers = [
    'Seq',
    'AuditID',
    'TimestampUTC',
    'OrgID',
    'Organization',
    'Actor',
    'Role',
    'Category',
    'Action',
    'Target',
    'Outcome',
    'Detail',
    'PrevHash',
    'SHA256Hash',
  ];

  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...entries.map((e) =>
      [
        e.seq,
        e.id,
        e.timestampIso,
        e.orgId,
        e.orgName,
        e.actor,
        e.role,
        e.category,
        e.action,
        e.target,
        e.outcome,
        e.detail,
        e.prevHash,
        e.hash,
      ]
        .map(sanitizeCsvCell)
        .join(',')
    ),
  ];

  return `\uFEFF${lines.join('\r\n')}`;
}

export function exportAuditJson(entries: readonly AuditLedgerEntry[]): string {
  const verification = verifyAuditChain(entries);
  return JSON.stringify(
    {
      schema: 'orbitalflow.audit.v1',
      exportedAtIso: new Date().toISOString(),
      integrity: verification,
      entries,
    },
    null,
    2
  );
}

export const AUDIT_STORAGE_KEY = 'orbitalflow_audit_ledger_v1';

function getBrowserStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadAuditLedger(
  fallbackSeed: readonly AuditEntryInput[],
  storageKey = AUDIT_STORAGE_KEY
): AuditLedgerEntry[] {
  try {
    const storage = getBrowserStorage();
    if (storage) {
      const raw = storage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as AuditLedgerEntry[];
        if (Array.isArray(parsed) && parsed.length > 0 && verifyAuditChain(parsed).valid) {
          return parsed;
        }
      }
    }
  } catch {
    // Fallback to deterministic seed
  }
  return buildAuditChain(fallbackSeed);
}

export function saveAuditLedger(
  entries: readonly AuditLedgerEntry[],
  storageKey = AUDIT_STORAGE_KEY
): void {
  try {
    const storage = getBrowserStorage();
    if (storage) {
      storage.setItem(storageKey, JSON.stringify(entries));
    }
  } catch {
    // Ignore storage quota / private mode issues
  }
}
