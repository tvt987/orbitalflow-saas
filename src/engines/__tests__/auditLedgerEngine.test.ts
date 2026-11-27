import { describe, expect, it } from 'vitest';
import {
  type AuditEntryInput,
  GENESIS_HASH,
  appendAuditEntry,
  buildAuditChain,
  exportAuditCsv,
  exportAuditJson,
  filterAuditEntries,
  loadAuditLedger,
  sanitizeCsvCell,
  verifyAuditChain,
} from '../auditLedgerEngine';

const sampleInputs: AuditEntryInput[] = [
  {
    id: 'aud_00001',
    timestampIso: '2026-11-27T08:00:00.000Z',
    orgId: 'org-acme',
    orgName: 'Acme Fintech Ltd',
    actor: 'claire@acmefintech.co.uk',
    role: 'Owner',
    action: 'apikey.created',
    category: 'security',
    target: 'orb_live_prod_meter',
    outcome: 'allowed',
    detail: 'Created scoped production key for billing webhook worker.',
  },
  {
    id: 'aud_00002',
    timestampIso: '2026-11-27T08:15:00.000Z',
    orgId: 'org-acme',
    orgName: 'Acme Fintech Ltd',
    actor: 'auditor@acmefintech.co.uk',
    role: 'Viewer',
    action: 'billing.manage',
    category: 'billing',
    target: 'seat_plan_upgrade',
    outcome: 'denied',
    detail: 'Role "Viewer" lacks "billing:manage". Requires Admin or higher.',
  },
  {
    id: 'aud_00003',
    timestampIso: '2026-11-27T09:00:00.000Z',
    orgId: 'org-nordic',
    orgName: 'Nordic Health Ops',
    actor: 'erik@nordichealth.se',
    role: 'Admin',
    action: 'issue.transition',
    category: 'delivery',
    target: 'NHO-204',
    outcome: 'allowed',
    detail: 'Moved NHO-204 from in_progress to in_review.',
  },
];

describe('auditLedgerEngine', () => {
  it('verifies an empty audit chain as valid', () => {
    const report = verifyAuditChain([]);
    expect(report.valid).toBe(true);
    expect(report.totalEntries).toBe(0);
    expect(report.brokenAtIndex).toBeNull();
  });

  it('links the genesis entry to GENESIS_HASH and chains subsequent SHA-256 hashes', () => {
    const chain = buildAuditChain(sampleInputs);
    expect(chain.length).toBe(3);
    expect(chain[0].prevHash).toBe(GENESIS_HASH);
    expect(chain[0].hash).toMatch(/^[a-f0-9]{64}$/);
    expect(chain[1].prevHash).toBe(chain[0].hash);
    expect(chain[2].prevHash).toBe(chain[1].hash);

    const verified = verifyAuditChain(chain);
    expect(verified.valid).toBe(true);
    expect(verified.totalEntries).toBe(3);
    expect(verified.brokenAtIndex).toBeNull();
  });

  it('detects payload tampering at the exact compromised index', () => {
    const chain = buildAuditChain(sampleInputs);
    const tampered = chain.map((e, i) =>
      i === 1 ? { ...e, outcome: 'allowed' as const } : e
    );
    const report = verifyAuditChain(tampered);
    expect(report.valid).toBe(false);
    expect(report.brokenAtIndex).toBe(1);
    expect(report.reason).toContain('Tampered payload digest mismatch');
  });

  it('detects broken prevHash chain link when an entry is removed or reordered', () => {
    const chain = buildAuditChain(sampleInputs);
    const spliced = [chain[0], chain[2]];
    const report = verifyAuditChain(spliced);
    expect(report.valid).toBe(false);
    expect(report.brokenAtIndex).toBe(1);
    expect(report.reason).toContain('Broken prevHash link');
  });

  it('appends new entries immutably without mutating existing chain', () => {
    const chain = buildAuditChain(sampleInputs.slice(0, 1));
    const next = appendAuditEntry(chain, sampleInputs[1]);
    expect(chain.length).toBe(1);
    expect(next.length).toBe(2);
    expect(next[1].seq).toBe(2);
    expect(verifyAuditChain(next).valid).toBe(true);
  });

  it('filters audit entries by orgId, role, category, outcome, actor, and search query', () => {
    const chain = buildAuditChain(sampleInputs);
    expect(filterAuditEntries(chain, { orgId: 'org-nordic' }).length).toBe(1);
    expect(filterAuditEntries(chain, { outcome: 'denied' }).length).toBe(1);
    expect(filterAuditEntries(chain, { role: 'Viewer' })[0].id).toBe('aud_00002');
    expect(filterAuditEntries(chain, { category: 'delivery' })[0].target).toBe('NHO-204');
    expect(filterAuditEntries(chain, { actor: 'claire' }).length).toBe(1);
    expect(filterAuditEntries(chain, { search: 'billing webhook' }).length).toBe(1);
    expect(filterAuditEntries(chain, { search: 'nonexistent-term' }).length).toBe(0);
  });

  it('neutralizes CSV formula injection prefixes (=, +, -, @, tab, CR) and escapes RFC 4180 quotes', () => {
    expect(sanitizeCsvCell('=1+1')).toBe("'=1+1");
    expect(sanitizeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvCell('@SUM(A1:A5)')).toBe("'@SUM(A1:A5)");
    expect(sanitizeCsvCell('hello, "world"')).toBe('"hello, ""world"""');
    expect(sanitizeCsvCell('=HYPERLINK("x","y")')).toBe('"\'=HYPERLINK(""x"",""y"")"');
  });

  it('exports UTF-8 BOM CSV containing chained hashes and neutralized dangerous inputs', () => {
    const chain = buildAuditChain([
      {
        ...sampleInputs[0],
        detail: '=IMPORTXML("https://bad.test","//a"), comma test',
      },
    ]);
    const csv = exportAuditCsv(chain);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('PrevHash,SHA256Hash');
    expect(csv).toContain('"\'=IMPORTXML');
    expect(csv).toContain(chain[0].hash);
  });

  it('exports structured JSON including integrity verification metadata', () => {
    const chain = buildAuditChain(sampleInputs);
    const parsed = JSON.parse(exportAuditJson(chain));
    expect(parsed.schema).toBe('orbitalflow.audit.v1');
    expect(parsed.integrity.valid).toBe(true);
    expect(parsed.entries.length).toBe(3);
  });

  it('loads deterministic fallback seed safely when localStorage is unavailable', () => {
    const loaded = loadAuditLedger(sampleInputs, 'nonexistent_key');
    expect(loaded.length).toBe(3);
    expect(verifyAuditChain(loaded).valid).toBe(true);
  });
});
