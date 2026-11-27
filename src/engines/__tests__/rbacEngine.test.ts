import { describe, expect, it } from 'vitest';
import {
  CAPABILITY_CATALOG,
  ROLE_HIERARCHY,
  canPerform,
  countRoleCapabilities,
  diffRoleCapabilities,
  evaluatePolicy,
  formatHttp403GuardMessage,
  getAllowedRolesForCapability,
  getMinimumRoleForCapability,
  getRoleDisplayLabel,
  getRoleRank,
  resolveRoleAlias,
} from '../rbacEngine';

describe('rbacEngine', () => {
  it('orders roles from Viewer (lowest) to Owner (highest)', () => {
    expect(ROLE_HIERARCHY).toEqual(['Viewer', 'Member', 'Admin', 'Owner']);
    expect(getRoleRank('Viewer')).toBeLessThan(getRoleRank('Member'));
    expect(getRoleRank('Member')).toBeLessThan(getRoleRank('Admin'));
    expect(getRoleRank('Admin')).toBeLessThan(getRoleRank('Owner'));
  });

  it('grants Owner every capability in the catalog', () => {
    for (const item of CAPABILITY_CATALOG) {
      expect(canPerform('Owner', item.capability)).toBe(true);
    }
    const counts = countRoleCapabilities('Owner');
    expect(counts.total).toBe(CAPABILITY_CATALOG.length);
  });

  it('grants Admin operational and billing capabilities except org:settings', () => {
    expect(canPerform('Admin', 'billing:manage')).toBe(true);
    expect(canPerform('Admin', 'apikey:rotate')).toBe(true);
    expect(canPerform('Admin', 'webhook:replay')).toBe(true);
    expect(canPerform('Admin', 'audit:export')).toBe(true);
    expect(canPerform('Admin', 'org:settings')).toBe(false);
  });

  it('grants Member issue editing and webhook replay but blocks billing & key rotation', () => {
    expect(canPerform('Member', 'issue:write')).toBe(true);
    expect(canPerform('Member', 'webhook:replay')).toBe(true);
    expect(canPerform('Member', 'invoice:export')).toBe(true);
    expect(canPerform('Member', 'issue:delete')).toBe(false);
    expect(canPerform('Member', 'billing:manage')).toBe(false);
    expect(canPerform('Member', 'apikey:create')).toBe(false);
    expect(canPerform('Member', 'apikey:rotate')).toBe(false);
    expect(canPerform('Member', 'audit:export')).toBe(false);
  });

  it('restricts Viewer strictly to non-mutating read capabilities', () => {
    const counts = countRoleCapabilities('Viewer');
    expect(counts.mutating).toBe(0);
    expect(counts.readOnly).toBe(5);
    expect(canPerform('Viewer', 'issue:read')).toBe(true);
    expect(canPerform('Viewer', 'billing:read')).toBe(true);
    expect(canPerform('Viewer', 'audit:read')).toBe(true);
    expect(canPerform('Viewer', 'issue:write')).toBe(false);
    expect(canPerform('Viewer', 'billing:manage')).toBe(false);
    expect(canPerform('Viewer', 'webhook:replay')).toBe(false);
    expect(canPerform('Viewer', 'audit:export')).toBe(false);
  });

  it('denies cross-tenant access even for Owner role', () => {
    const res = evaluatePolicy({
      role: 'Owner',
      capability: 'billing:manage',
      actorTenantId: 'org-acme',
      resourceTenantId: 'org-nordic',
    });
    expect(res.allowed).toBe(false);
    expect(res.reasonCode).toBe('TENANT_MISMATCH');
    expect(res.message).toContain('Cross-tenant access denied');
  });

  it('returns INSUFFICIENT_ROLE and minimum required role when Viewer attempts mutation', () => {
    const res = evaluatePolicy({
      role: 'Viewer',
      capability: 'apikey:rotate',
      actorTenantId: 'org-acme',
      resourceTenantId: 'org-acme',
    });
    expect(res.allowed).toBe(false);
    expect(res.reasonCode).toBe('INSUFFICIENT_ROLE');
    expect(res.requiredRoles).toEqual(['Admin', 'Owner']);
    expect(res.message).toContain('Admin');
  });

  it('authorizes same-tenant allowed capability cleanly', () => {
    const res = evaluatePolicy({
      role: 'Member',
      capability: 'issue:write',
      actorTenantId: 'org-pacific',
      resourceTenantId: 'org-pacific',
    });
    expect(res.allowed).toBe(true);
    expect(res.reasonCode).toBe('ALLOWED');
  });

  it('computes minimum role and allowed roles per capability accurately', () => {
    expect(getMinimumRoleForCapability('issue:read')).toBe('Viewer');
    expect(getMinimumRoleForCapability('issue:write')).toBe('Member');
    expect(getMinimumRoleForCapability('billing:manage')).toBe('Admin');
    expect(getMinimumRoleForCapability('org:settings')).toBe('Owner');
    expect(getAllowedRolesForCapability('webhook:replay')).toEqual(['Member', 'Admin', 'Owner']);
  });

  it('diffs capability gains and losses between roles symmetrically', () => {
    const downgrade = diffRoleCapabilities('Owner', 'Viewer');
    const upgrade = diffRoleCapabilities('Viewer', 'Owner');
    expect(downgrade.gained).toEqual([]);
    expect(downgrade.lost.length).toBeGreaterThanOrEqual(12);
    expect(upgrade.gained).toEqual(downgrade.lost);
    expect(upgrade.lost).toEqual([]);
  });

  it('diffing identical roles yields empty gained and lost lists', () => {
    expect(diffRoleCapabilities('Admin', 'Admin')).toEqual({ gained: [], lost: [] });
  });

  it('counts mutating vs readOnly capabilities consistently for Member and Admin', () => {
    const memberCounts = countRoleCapabilities('Member');
    const adminCounts = countRoleCapabilities('Admin');
    expect(memberCounts.mutating).toBe(2);
    expect(adminCounts.mutating).toBeGreaterThan(memberCounts.mutating);
  });

  it('restricts webhook:dlq_replay strictly to Owner and Admin roles', () => {
    expect(canPerform('Owner', 'webhook:dlq_replay')).toBe(true);
    expect(canPerform('Admin', 'webhook:dlq_replay')).toBe(true);
    expect(canPerform('Member', 'webhook:dlq_replay')).toBe(false);
    expect(canPerform('Viewer', 'webhook:dlq_replay')).toBe(false);
    expect(getAllowedRolesForCapability('webhook:dlq_replay')).toEqual(['Admin', 'Owner']);
  });

  it('maps enterprise role display labels and resolves Engineer / Billing Viewer aliases', () => {
    expect(getRoleDisplayLabel('Owner')).toBe('Owner');
    expect(getRoleDisplayLabel('Admin')).toBe('Admin');
    expect(getRoleDisplayLabel('Member')).toBe('Engineer');
    expect(getRoleDisplayLabel('Viewer')).toBe('Billing Viewer');

    expect(resolveRoleAlias('Engineer')).toBe('Member');
    expect(resolveRoleAlias('Billing Viewer')).toBe('Viewer');
    expect(resolveRoleAlias('billing_viewer')).toBe('Viewer');
    expect(resolveRoleAlias('Owner')).toBe('Owner');
    expect(resolveRoleAlias('Admin')).toBe('Admin');
    expect(resolveRoleAlias('superadmin')).toBeNull();
  });

  it('formats realistic HTTP 403 Forbidden RBAC Policy Guard banner messages', () => {
    const denied = evaluatePolicy({
      role: 'Viewer',
      capability: 'issue:write',
      actorTenantId: 'org-acme',
      resourceTenantId: 'org-acme',
    });
    const banner = formatHttp403GuardMessage(denied, 'ACM-104');
    expect(banner).toContain('HTTP 403 Forbidden');
    expect(banner).toContain('RBAC Policy Guard');
    expect(banner).toContain('Billing Viewer');
    expect(banner).toContain('ACM-104');
  });
});
